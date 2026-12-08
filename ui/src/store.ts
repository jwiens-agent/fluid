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
import type { Layout } from './model/connectors'
import {
  commit,
  emptyHistory,
  endCoalesce as endHistoryCoalesce,
  redo as redoHistory,
  undo as undoHistory,
  type History,
} from './model/history'
import {
  NOTICE_LAYOUT_REFUSED,
  layoutNotice,
  setConnectorLayout as setConnectorLayoutOp,
  type LayoutChange,
} from './model/layout'
import {
  addObject as addObjectOp,
  deleteObjects,
  rename as renameOp,
  setColor as setColorOp,
  updateParameters as updateParametersOp,
  updateParametersMany as updateParametersManyOp,
  type ParameterPatch,
} from './model/ops'
import { click as pipeToolClick, escape as pipeToolEscape, type PipeDraft } from './model/pipeTool'
import {
  dragSegment as dragSegmentOp,
  moveSelected,
  type MoveSelectedResult,
  type SegmentRef,
} from './model/routing'
import type {
  CalculationResult,
  Color,
  Component,
  ComponentType,
  GridPoint,
  SystemDescription,
} from './model/schema'
import { SCHEMA_VERSION } from './model/schema'
import {
  addSegments,
  addToSelection,
  keepSegments,
  pruneSelection,
  removeFromSelection,
  selectedObjectIds as selectedObjectIdsOf,
  shiftRemoveSegment,
} from './model/selection'

export type { GridPoint, LayoutChange, ParameterPatch, PipeDraft, SegmentRef }

export type CalcState = { state: 'idle' | 'running' | 'error'; message?: string }

export type Tool =
  | { kind: 'select' }
  | { kind: 'place'; object: ComponentType | 'junction' }
  | { kind: 'pipe'; draft: PipeDraft | null }

export type Gesture =
  | { kind: 'move'; delta: GridPoint }
  | { kind: 'box'; from: { x: number; y: number }; to: { x: number; y: number }; additive: boolean }

/** Shown when a placement or paste would leave the ±1,000,000 drawing area (R-VALID). */
export const NOTICE_NO_ROOM = 'Not enough room here: the drawing area ends at ±1,000,000.'

/** Shown once when a move (drag or arrow key) would leave the drawing area (R-VALID, PLAN 25.6). */
export const NOTICE_MOVE_REFUSED = 'That move would leave the drawing area.'

export const EMPTY_DOC: SystemDescription = {
  version: SCHEMA_VERSION,
  components: [],
  nodes: [],
  pipes: [],
  rooms: [],
  duct_nodes: [],
  ducts: [],
}

export interface EditorStore {
  /** v2: the drawing. JSON view, autosave, files and Calculate all use it as is. */
  doc: SystemDescription
  history: History
  /** +1 on undo, redo, loadDocument, resetDocument, clearDrawing (Inspector drafts re-sync). */
  revision: number
  /** Ids of components, junctions and pipes; unique; insertion order. */
  selection: string[]
  /** Selected pipe segments (PLAN 25.1); unique by (pipeId, index). Set by segment clicks only. */
  segments: SegmentRef[]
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
  addObject: (object: ComponentType | 'junction', at: GridPoint, layout?: Layout) => string
  /** Deletes `selectedObjectIds`: the whole pipe of a selected segment goes too. */
  deleteSelection: () => void
  setConnectorLayout: (ids: string[], change: LayoutChange) => void
  updateParametersMany: (ids: string[], patch: ParameterPatch, coalesceKey?: string) => void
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
  /** Plain click on a node: `selection = [id]` (or `[]`), `segments = []`. */
  select: (id: string | null) => void
  /** Plain click on a segment: `selection = []`, `segments = [ref]`. */
  selectSegment: (ref: SegmentRef) => void
  /** Ctrl/Cmd click on a segment. */
  addSegment: (ref: SegmentRef) => void
  /** Shift click on a segment; also removes `ref.pipeId` from `selection`. */
  removeSegment: (ref: SegmentRef) => void
  selectAdd: (ids: string[]) => void
  selectRemove: (id: string) => void
  /** Replaces both lists; `segments` default `[]`. */
  setSelection: (ids: string[], segments?: SegmentRef[]) => void
  setTool: (tool: Tool) => void
  setGesture: (g: Gesture | null) => void
  setPointer: (p: GridPoint | null) => void
  showNotice: (text: string | null) => void
  setFieldValidity: (fieldKey: string, message: string | null) => void
  setCalcState: (calc: CalcState) => void
  setResult: (result: CalculationResult | null) => void
}

type Patch = Partial<EditorStore>

/** Refs that point at a segment of a pipe that exists in `doc`, without duplicates. */
function validSegments(segments: readonly SegmentRef[], doc: SystemDescription): SegmentRef[] {
  const ok = segments.filter((r) => {
    const pipe = doc.pipes.find((p) => p.id === r.pipeId)
    return pipe !== undefined && r.index >= 0 && r.index < pipe.route.length - 1
  })
  return addSegments([], ok)
}

/** A pipe draft is only valid for the document it was drawn on: drop it when the document is replaced. */
function dropDraft(t: Tool): Tool {
  return t.kind === 'pipe' && t.draft !== null ? { kind: 'pipe', draft: null } : t
}

/**
 * The state change for a document edit `s.doc → next`: one history entry
 * (coalesced by `key`), `result = null`, vanished ids pruned from the
 * selection, segment refs kept only on unchanged routes (25.5) unless the
 * caller passes already remapped `segments`. `{}` when `next` is the same
 * reference (a no-op).
 */
function applyDoc(
  s: EditorStore,
  next: SystemDescription,
  key?: string,
  selection?: string[],
  segments?: SegmentRef[],
): Patch {
  if (next === s.doc) return {}
  return {
    doc: next,
    history: commit(s.history, s.doc, next, key),
    result: null,
    selection: pruneSelection(selection ?? s.selection, next),
    segments: segments ?? keepSegments(s.segments, s.doc, next),
  }
}

/** The state after the document was replaced wholesale (undo, redo, load, reset). */
function replaced(s: EditorStore, doc: SystemDescription, history: History): Patch {
  return {
    doc,
    history,
    revision: s.revision + 1,
    selection: pruneSelection(s.selection, doc),
    segments: keepSegments(s.segments, s.doc, doc),
    gesture: null,
    tool: dropDraft(s.tool),
    result: null,
  }
}

export const useFluidStore = create<EditorStore>((set, get) => ({
  doc: EMPTY_DOC,
  history: emptyHistory(),
  revision: 0,
  selection: [],
  segments: [],
  tool: { kind: 'select' },
  gesture: null,
  pointer: null,
  clipboard: null,
  notice: null,
  result: null,
  calc: { state: 'idle' },
  invalidFields: {},

  addObject: (object, at, layout) => {
    const added = addObjectOp(get().doc, object, at, layout)
    if (added === null) {
      set({ notice: NOTICE_NO_ROOM })
      return ''
    }
    set((s) => applyDoc(s, added.doc, undefined, [added.id]))
    return added.id
  },

  deleteSelection: () =>
    set((s) => applyDoc(s, deleteObjects(s.doc, selectedObjectIdsOf(s.selection, s.segments)))),

  setConnectorLayout: (ids, change) =>
    set((s) => {
      const r = setConnectorLayoutOp(s.doc, ids, change)
      if (r.refused) return { notice: NOTICE_LAYOUT_REFUSED }
      const notice = layoutNotice(r.removed)
      return { ...applyDoc(s, r.doc), ...(notice !== null ? { notice } : {}) }
    }),

  updateParametersMany: (ids, patch, coalesceKey) =>
    set((s) => applyDoc(s, updateParametersManyOp(s.doc, ids, patch), coalesceKey)),

  updateParameters: (id, patch, coalesceKey) =>
    set((s) => applyDoc(s, updateParametersOp(s.doc, id, patch), coalesceKey)),

  rename: (id, name, coalesceKey) => set((s) => applyDoc(s, renameOp(s.doc, id, name), coalesceKey)),

  setColor: (ids, color) => set((s) => applyDoc(s, setColorOp(s.doc, ids, color as Color | null))),

  moveSelection: (delta) =>
    set((s) => {
      const r = moveSelected(s.doc, s.selection, s.segments, delta)
      if (r.refused) return { notice: NOTICE_MOVE_REFUSED }
      return applyDoc(s, r.doc, undefined, undefined, r.segments)
    }),

  dragSegment: (ref, offset) => set((s) => applyDoc(s, dragSegmentOp(s.doc, ref, offset))),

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
      invalidFields: {},
    })),

  clearDrawing: () =>
    set((s) => {
      const empty = s.doc.components.length + s.doc.nodes.length + s.doc.pipes.length === 0
      const doc = empty ? s.doc : { ...EMPTY_DOC }
      return {
        ...replaced(s, doc, empty ? s.history : commit(s.history, s.doc, doc)),
        selection: [],
        segments: [],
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
      segments: [],
      invalidFields: {},
    })),

  copy: () =>
    set((s) => {
      const c = copyComponents(s.doc, s.selection)
      return c === null ? {} : { clipboard: c }
    }),

  select: (id) => set({ selection: id === null ? [] : [id], segments: [] }),

  selectSegment: (ref) => set((s) => ({ selection: [], segments: validSegments([ref], s.doc) })),

  addSegment: (ref) => set((s) => ({ segments: validSegments(addSegments(s.segments, [ref]), s.doc) })),

  removeSegment: (ref) => set((s) => shiftRemoveSegment(s.selection, s.segments, ref)),

  selectAdd: (ids) => set((s) => ({ selection: addToSelection(s.selection, ids) })),
  selectRemove: (id) => set((s) => ({ selection: removeFromSelection(s.selection, id) })),
  setSelection: (ids, segments = []) =>
    set((s) => ({ selection: addToSelection([], ids), segments: validSegments(segments, s.doc) })),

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

let objectIds: { selection: string[]; segments: SegmentRef[]; out: string[] } | null = null

/** `selection` plus the pipes of selected segments (25.1). Memoized: safe as a selector. */
export function selectedObjectIds(s: Pick<EditorStore, 'selection' | 'segments'>): string[] {
  if (objectIds && objectIds.selection === s.selection && objectIds.segments === s.segments) return objectIds.out
  const out = selectedObjectIdsOf(s.selection, s.segments)
  objectIds = { selection: s.selection, segments: s.segments, out }
  return out
}

let shown: {
  doc: SystemDescription
  selection: string[]
  segments: SegmentRef[]
  gesture: Gesture
  out: MoveSelectedResult
} | null = null

/** The previewed move of the running `move` gesture, always from the original document (25.4); null otherwise. */
function shownMove(s: EditorStore): MoveSelectedResult | null {
  const g = s.gesture
  if (g === null || g.kind !== 'move') return null
  if (
    shown &&
    shown.doc === s.doc &&
    shown.selection === s.selection &&
    shown.segments === s.segments &&
    shown.gesture === g
  )
    return shown.out
  const out = moveSelected(s.doc, s.selection, s.segments, g.delta)
  shown = { doc: s.doc, selection: s.selection, segments: s.segments, gesture: g, out }
  return out
}

/**
 * The document with the running gesture applied, for rendering only. A move
 * is always `moveSelected` from the original document, never incremental. A
 * refused preview shows the unchanged document. Memoized for selectors.
 */
export function selectShownDoc(s: EditorStore): SystemDescription {
  return shownMove(s)?.doc ?? s.doc
}

/** The segment refs as remapped by the previewed move, so the halo follows the dragged segment. */
export function selectShownSegments(s: EditorStore): SegmentRef[] {
  return shownMove(s)?.segments ?? s.segments
}
