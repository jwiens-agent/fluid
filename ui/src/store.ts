/**
 * The editor store (PLAN section 16.2, decisions E9, E10, E20; task P2-T9).
 *
 * The v2 document is the single source of truth. Every document action is a
 * thin wrapper around a pure function in `model/`: it computes the next
 * document, records ONE history entry, clears `result`, drops vanished ids
 * from the selection, and does nothing at all (no history entry) when the
 * model function refused or changed nothing (same reference, or `null`).
 *
 * Later tasks consume this store and do not edit it (E20). Selection, tool,
 * gesture, pointer, clipboard, notice, calculation and field-validity actions
 * are not undo steps. No calculation and no DOM here.
 */
import { create } from 'zustand'
import { copyComponents, cutComponents, pasteComponents } from './model/clipboard'
import {
  commit,
  emptyHistory,
  endCoalesce as endHistoryCoalesce,
  redo as redoHistory,
  undo as undoHistory,
  type History,
} from './model/history'
import {
  addObject as addObjectOp,
  deleteObjects,
  rename as renameOp,
  setColor as setColorOp,
  updateParameters as updateParametersOp,
  type ParameterPatch,
} from './model/ops'
import { click as pipeToolClick, escape as pipeToolEscape, type PipeDraft } from './model/pipeTool'
import { dragSegment as dragSegmentOp, moveObjects, type SegmentRef } from './model/routing'
import type {
  CalculationResult,
  Color,
  Component,
  ComponentType,
  GridPoint,
  SystemDescription,
} from './model/schema'
import { SCHEMA_VERSION } from './model/schema'
import { addToSelection, pruneSelection, removeFromSelection } from './model/selection'

export type { GridPoint, ParameterPatch, PipeDraft, SegmentRef }

export type CalcState = { state: 'idle' | 'running' | 'error'; message?: string }

export type Tool =
  | { kind: 'select' }
  | { kind: 'place'; object: ComponentType | 'junction' }
  | { kind: 'pipe'; draft: PipeDraft | null }

export type Gesture =
  | { kind: 'move'; delta: GridPoint }
  | { kind: 'segment'; ref: SegmentRef; offset: number }
  | { kind: 'box'; from: { x: number; y: number }; to: { x: number; y: number }; additive: boolean }

/** Shown when a placement or paste would leave the ±1,000,000 drawing area (R-VALID). */
export const NOTICE_NO_ROOM = 'Not enough room here: the drawing area ends at ±1,000,000.'

export const EMPTY_DOC: SystemDescription = {
  version: SCHEMA_VERSION,
  components: [],
  nodes: [],
  pipes: [],
}

export interface EditorStore {
  /** v2: the drawing. JSON view, autosave, files and Calculate all use it as is. */
  doc: SystemDescription
  history: History
  /** +1 on undo, redo, loadDocument, resetDocument, clearDrawing (Inspector drafts re-sync). */
  revision: number
  /** Ids of components, junctions and pipes; unique; insertion order. */
  selection: string[]
  /** Highlighted segment of a selected pipe. */
  activeSegment: SegmentRef | null
  tool: Tool
  gesture: Gesture | null
  /** Last pointer grid point over the canvas; null when outside. */
  pointer: GridPoint | null
  clipboard: Component[] | null
  /** Transient canvas message (refusals); the UI clears it after 4 s. */
  notice: string | null
  result: CalculationResult | null
  calc: CalcState
  /** fieldKey → message, from the Inspector. */
  invalidFields: Record<string, string>

  // Document actions: one undo step each.
  addObject: (object: ComponentType | 'junction', at: GridPoint) => string
  deleteSelection: () => void
  updateParameters: (id: string, patch: ParameterPatch, coalesceKey?: string) => void
  rename: (id: string, name: string, coalesceKey?: string) => void
  setColor: (ids: string[], color: string | null) => void
  moveSelection: (delta: GridPoint) => void
  dragSegment: (ref: SegmentRef, offset: number) => void
  pipeClick: (at: GridPoint) => void
  pipeEscape: () => void
  cut: () => void
  paste: (at: GridPoint) => void
  loadDocument: (doc: SystemDescription) => void
  clearDrawing: () => void
  undo: () => void
  redo: () => void
  endCoalesce: () => void

  // Not undo steps.
  resetDocument: (doc: SystemDescription) => void
  copy: () => void
  select: (id: string | null, segment?: SegmentRef) => void
  selectAdd: (ids: string[]) => void
  selectRemove: (id: string) => void
  setSelection: (ids: string[]) => void
  setTool: (tool: Tool) => void
  setGesture: (g: Gesture | null) => void
  setPointer: (p: GridPoint | null) => void
  showNotice: (text: string | null) => void
  setFieldValidity: (fieldKey: string, message: string | null) => void
  setCalcState: (calc: CalcState) => void
  setResult: (result: CalculationResult | null) => void
}

type Patch = Partial<EditorStore>

/** A segment ref that still points at a segment of a selected pipe. */
function liveSegment(
  segment: SegmentRef | null,
  doc: SystemDescription,
  selection: readonly string[],
): SegmentRef | null {
  if (!segment || !selection.includes(segment.pipeId)) return null
  const pipe = doc.pipes.find((p) => p.id === segment.pipeId)
  return pipe && segment.index >= 0 && segment.index < pipe.route.length - 1 ? segment : null
}

/** A pipe draft is only valid for the document it was drawn on: drop it when the document is replaced. */
function dropDraft(t: Tool): Tool {
  return t.kind === 'pipe' && t.draft !== null ? { kind: 'pipe', draft: null } : t
}

/**
 * The state change for a document edit `s.doc → next`: one history entry
 * (coalesced by `key`), `result = null`, vanished ids pruned from the
 * selection. `{}` when `next` is the same reference (a no-op).
 */
function applyDoc(s: EditorStore, next: SystemDescription, key?: string, selection?: string[]): Patch {
  if (next === s.doc) return {}
  const sel = pruneSelection(selection ?? s.selection, next)
  return {
    doc: next,
    history: commit(s.history, s.doc, next, key),
    result: null,
    selection: sel,
    activeSegment: liveSegment(s.activeSegment, next, sel),
  }
}

/** The state after the document was replaced wholesale (undo, redo, load, reset). */
function replaced(s: EditorStore, doc: SystemDescription, history: History): Patch {
  const selection = pruneSelection(s.selection, doc)
  return {
    doc,
    history,
    revision: s.revision + 1,
    selection,
    activeSegment: liveSegment(s.activeSegment, doc, selection),
    gesture: null,
    tool: dropDraft(s.tool),
    result: null,
  }
}

/**
 * The routing functions return a fresh document even when nothing moved (an
 * empty selection, a zero delta). Hand back the original reference then, so
 * the action is a no-op with no history entry.
 */
function unlessSame(doc: SystemDescription, next: SystemDescription): SystemDescription {
  return next === doc || JSON.stringify(next) === JSON.stringify(doc) ? doc : next
}

const withSelection = (s: EditorStore, selection: string[]): Patch => ({
  selection,
  activeSegment: liveSegment(s.activeSegment, s.doc, selection),
})

export const useFluidStore = create<EditorStore>((set, get) => ({
  doc: EMPTY_DOC,
  history: emptyHistory(),
  revision: 0,
  selection: [],
  activeSegment: null,
  tool: { kind: 'select' },
  gesture: null,
  pointer: null,
  clipboard: null,
  notice: null,
  result: null,
  calc: { state: 'idle' },
  invalidFields: {},

  addObject: (object, at) => {
    const added = addObjectOp(get().doc, object, at)
    if (added === null) {
      set({ notice: NOTICE_NO_ROOM })
      return ''
    }
    set((s) => applyDoc(s, added.doc, undefined, [added.id]))
    return added.id
  },

  deleteSelection: () => set((s) => applyDoc(s, deleteObjects(s.doc, s.selection))),

  updateParameters: (id, patch, coalesceKey) =>
    set((s) => applyDoc(s, updateParametersOp(s.doc, id, patch), coalesceKey)),

  rename: (id, name, coalesceKey) => set((s) => applyDoc(s, renameOp(s.doc, id, name), coalesceKey)),

  setColor: (ids, color) => set((s) => applyDoc(s, setColorOp(s.doc, ids, color as Color | null))),

  moveSelection: (delta) => set((s) => applyDoc(s, unlessSame(s.doc, moveObjects(s.doc, s.selection, delta)))),

  dragSegment: (ref, offset) =>
    set((s) => applyDoc(s, unlessSame(s.doc, dragSegmentOp(s.doc, ref, offset)))),

  pipeClick: (at) =>
    set((s) => {
      if (s.tool.kind !== 'pipe') return {}
      const r = pipeToolClick(s.doc, s.tool.draft, at)
      return {
        ...(r.doc ? applyDoc(s, r.doc) : {}),
        tool: { kind: 'pipe', draft: r.draft },
        ...(r.notice !== undefined ? { notice: r.notice } : {}),
      }
    }),

  pipeEscape: () =>
    set((s) => {
      if (s.tool.kind !== 'pipe') return {}
      const r = pipeToolEscape(s.doc, s.tool.draft)
      return {
        ...(r.doc ? applyDoc(s, r.doc) : {}),
        tool: r.tool === 'select' ? { kind: 'select' } : { kind: 'pipe', draft: r.draft },
        ...(r.notice !== undefined ? { notice: r.notice } : {}),
      }
    }),

  cut: () =>
    set((s) => {
      const r = cutComponents(s.doc, s.selection)
      return r === null ? {} : { ...applyDoc(s, r.doc), clipboard: r.clipboard }
    }),

  paste: (at) =>
    set((s) => {
      if (s.clipboard === null) return {}
      const r = pasteComponents(s.doc, s.clipboard, at)
      return r === null ? { notice: NOTICE_NO_ROOM } : applyDoc(s, r.doc, undefined, r.ids)
    }),

  loadDocument: (doc) =>
    set((s) => ({
      ...replaced(s, doc, commit(s.history, s.doc, doc)),
      selection: [],
      activeSegment: null,
      invalidFields: {},
    })),

  clearDrawing: () =>
    set((s) => {
      const empty = s.doc.components.length + s.doc.nodes.length + s.doc.pipes.length === 0
      const doc = empty ? s.doc : { ...EMPTY_DOC }
      return {
        ...replaced(s, doc, empty ? s.history : commit(s.history, s.doc, doc)),
        selection: [],
        activeSegment: null,
        invalidFields: {},
      }
    }),

  undo: () =>
    set((s) => {
      const step = undoHistory(s.history, s.doc)
      return step === null ? {} : replaced(s, step.doc, step.history)
    }),

  redo: () =>
    set((s) => {
      const step = redoHistory(s.history, s.doc)
      return step === null ? {} : replaced(s, step.doc, step.history)
    }),

  endCoalesce: () => set((s) => ({ history: endHistoryCoalesce(s.history) })),

  resetDocument: (doc) =>
    set((s) => ({
      ...replaced(s, doc, emptyHistory()),
      selection: [],
      activeSegment: null,
      invalidFields: {},
    })),

  copy: () =>
    set((s) => {
      const c = copyComponents(s.doc, s.selection)
      return c === null ? {} : { clipboard: c }
    }),

  select: (id, segment) =>
    set((s) => {
      const selection = id === null ? [] : [id]
      return { selection, activeSegment: segment ? liveSegment(segment, s.doc, selection) : null }
    }),

  selectAdd: (ids) => set((s) => withSelection(s, addToSelection(s.selection, ids))),
  selectRemove: (id) => set((s) => withSelection(s, removeFromSelection(s.selection, id))),
  setSelection: (ids) => set((s) => withSelection(s, addToSelection([], ids))),

  setTool: (t) => set({ tool: t }),
  setGesture: (g) => set({ gesture: g }),
  setPointer: (p) => set((s) => (s.pointer?.x === p?.x && s.pointer?.y === p?.y ? {} : { pointer: p })),
  showNotice: (text) => set({ notice: text }),

  setFieldValidity: (fieldKey, message) =>
    set((s) => {
      const next = { ...s.invalidFields }
      if (message === null) delete next[fieldKey]
      else next[fieldKey] = message
      return { invalidFields: next }
    }),

  setCalcState: (calc) => set({ calc }),
  setResult: (result) => set({ result }),
}))

let shown: { doc: SystemDescription; selection: string[]; gesture: Gesture; out: SystemDescription } | null =
  null

/**
 * The document with the running gesture applied, for rendering only. A move
 * is always `moveObjects` from the original document, never incremental. The
 * result is memoized so a selector using it does not re-render needlessly.
 */
export function selectShownDoc(s: EditorStore): SystemDescription {
  const g = s.gesture
  if (g === null || (g.kind !== 'move' && g.kind !== 'segment')) return s.doc
  if (shown && shown.doc === s.doc && shown.selection === s.selection && shown.gesture === g) return shown.out
  const out =
    g.kind === 'move' ? moveObjects(s.doc, s.selection, g.delta) : dragSegmentOp(s.doc, g.ref, g.offset)
  shown = { doc: s.doc, selection: s.selection, gesture: g, out }
  return out
}
