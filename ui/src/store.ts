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
import type { KindId } from './model/kinds'
import { copyComponents, cutComponents, pasteComponents, type ClipObject } from './model/clipboard'
import { withLens } from './model/lens'
import { connectByGeometry } from './model/connect'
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
  setConnectorLayout as setConnectorLayoutOp,
  type LayoutChange,
} from './model/layout'
import {
  addObject as addObjectOp,
  changeType as changeTypeOp,
  deleteInView,
  placeCoil as placeCoilOp,
  rename as renameOp,
  setColor as setColorOp,
  updateParameters as updateParametersOp,
  updateParametersMany as updateParametersManyOp,
  setAirSideField as setAirSideFieldOp,
  setCoilType as setCoilTypeOp,
  setRoomAirflow as setRoomAirflowOp,
  setRoomAirflowMode as setRoomAirflowModeOp,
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
  AirflowMode,
  CalculationResult,
  CoilType,
  Color,
  ComponentType,
  GridPoint,
  SystemDescription,
} from './model/schema'
import { SCHEMA_VERSION } from './model/schema'
import { applyViewDoc, unplacedCoils, viewDoc, type View, type ViewDoc } from './model/views'
import {
  addSegments,
  addToSelection,
  keepSegments,
  pruneSelection,
  removeFromSelection,
  selectedObjectIds as selectedObjectIdsOf,
  shiftRemoveSegment,
} from './model/selection'

export type { GridPoint, LayoutChange, ParameterPatch, PipeDraft, SegmentRef, View }

export type CalcState = { state: 'idle' | 'running' | 'error'; message?: string }

export type Tool =
  | { kind: 'select' }
  /** `coilId`: an existing coil dragged from the "Coils (n)" tab (70.1.4); absent: a new object. */
  | { kind: 'place'; object: ComponentType | 'junction' | 'room'; coilId?: string }
  | { kind: 'pipe'; draft: PipeDraft | null }

export type Gesture =
  | { kind: 'move'; delta: GridPoint }
  | { kind: 'box'; from: { x: number; y: number }; to: { x: number; y: number }; additive: boolean }

/** Shown when a placement or paste would leave the ±1,000,000 drawing area (R-VALID). */
export const NOTICE_NO_ROOM = 'Not enough room here: the drawing area ends at ±1,000,000.'

/** Shown once when a move (drag or arrow key) would leave the drawing area (R-VALID, PLAN 25.6). */
export const NOTICE_MOVE_REFUSED = 'That move would leave the drawing area.'

/** Shown when a paste left out objects that do not belong in the shown view (R29.4, PLAN 70.5.3). */
export function noticePasteSkipped(count: number, view: View): string {
  const name = view === 'water' ? 'Water' : 'Airside'
  return count === 1
    ? `1 copied object doesn't belong in the ${name} view and was not pasted.`
    : `${count} copied objects don't belong in the ${name} view and were not pasted.`
}

export interface ViewportState {
  x: number
  y: number
  zoom: number
}

/** What a view remembers while the other one is shown (R20.1). Never in the history, autosave or files. */
export interface ViewStash {
  selection: string[]
  segments: SegmentRef[]
}

const EMPTY_STASH = (): Record<View, ViewStash> => ({
  water: { selection: [], segments: [] },
  airside: { selection: [], segments: [] },
})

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
  clipboard: ClipObject[] | null
  /** The view the clipboard was copied in: its junctions and pipes belong in that view only (70.5.3). */
  clipboardView: View | null
  /** The shown view (R20.1). Not in the history, the autosave or files. */
  view: View
  /** Pan and zoom of each view. */
  viewports: Record<View, ViewportState>
  /** Selection and segments of the view that is not shown. */
  stash: Record<View, ViewStash>
  /** Transient canvas message (refusals); the UI clears it after 4 s. */
  notice: string | null
  result: CalculationResult | null
  calc: CalcState
  /** fieldKey → message, from the Inspector. */
  invalidFields: Record<string, string>

  // Document actions: one undo step each.
  addObject: (object: ComponentType | 'junction' | 'room', at: GridPoint, layout?: Layout) => string
  /**
   * Places a coil of the shown view's "Coils (n)" tab, centred on `at` (70.1.4), and selects it.
   * False when nothing was placed: not an unplaced coil here, or outside the drawing area (with a notice).
   */
  placeCoil: (id: string, at: GridPoint, layout?: Layout) => boolean
  /**
   * Deletes `selectedObjectIds`: the whole pipe of a selected segment goes too, and a selected coil goes
   * from both views, whether it is on the canvas or in the "Coils (n)" tab.
   */
  deleteSelection: () => void
  setConnectorLayout: (ids: string[], change: LayoutChange) => void
  updateParametersMany: (ids: string[], patch: ParameterPatch, coalesceKey?: string) => void
  updateParameters: (id: string, patch: ParameterPatch, coalesceKey?: string) => void
  /** V2.1-T11: set or remove one Air side coil field (`['nominal', key]` or `[key]`). One undo step. */
  setAirSideField: (ids: string[], path: readonly [string] | readonly ['nominal', string], value: number | undefined) => void
  /** V2.1-T11: change the airflow mode of rooms (67.5). One undo step; none when no room changes. */
  setRoomAirflowMode: (ids: string[], mode: AirflowMode) => void
  /** V2.1-T11: set or clear Airflow of rooms in User airflow mode. One undo step. */
  setRoomAirflow: (ids: string[], cfm: number | undefined) => void
  /** V2.1.1-T10: change component kind, giving new ids; one undo step. */
  changeType: (ids: string[], type: KindId) => void
  /** V2.1-T11: change Coil type (Air side / Direct load); ducts on a Direct load coil open. */
  setCoilType: (ids: string[], type: CoilType) => void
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
  /** Switch view: stash this view's selection, restore the other's, cancel tool state. No history entry. */
  setView: (view: View) => void
  setViewport: (view: View, vp: ViewportState) => void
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

/**
 * The lens (PLAN 60.1). The model functions take a view document typed as a
 * full one: they only read `components`, `nodes` and `pipes` and spread the
 * rest. `withLens` makes their R-VALID gate and id allocation see the whole
 * document.
 */
type Edit = (d: SystemDescription) => SystemDescription

function lensed<T>(s: Pick<EditorStore, 'doc' | 'view'>, fn: (d: SystemDescription) => T): T {
  return withLens(s.doc, s.view, () => fn(viewDoc(s.doc, s.view) as unknown as SystemDescription))
}

/** Run a document operation on the shown view and write the result back; `s.doc` itself when nothing changed. */
function editView(s: Pick<EditorStore, 'doc' | 'view'>, op: Edit): SystemDescription {
  const v = viewDoc(s.doc, s.view) as unknown as SystemDescription
  const out = withLens(s.doc, s.view, () => op(v))
  return out === v ? s.doc : applyViewDoc(s.doc, s.view, out as unknown as ViewDoc)
}

/**
 * `editView` for an edit of the objects `ids`, which may include coils that are not placed in the shown
 * view (selected in its "Coils (n)" tab). The view document does not hold those, so the same operation
 * runs for them on the full document, where an edit never changes a coil's placement (R25.4).
 */
function editObjects(
  s: Pick<EditorStore, 'doc' | 'view'>,
  ids: readonly string[],
  op: (d: SystemDescription, ids: string[]) => SystemDescription,
): SystemDescription {
  const waiting = new Set(unplacedCoils(s.doc, s.view).map((c) => c.id))
  const loose = ids.filter((id) => waiting.has(id))
  const next = editView(s, (d) => op(d, ids.filter((id) => !waiting.has(id))))
  return loose.length === 0 ? next : op(next, loose)
}

/** `selection` without the ids that `view` neither shows nor lists in its "Coils (n)" tab. */
function prune(selection: readonly string[], doc: SystemDescription, view: View): string[] {
  return pruneSelection(selection, viewDoc(doc, view) as unknown as SystemDescription, unplacedCoils(doc, view))
}

const shownPipes = (doc: SystemDescription, view: View) => viewDoc(doc, view).pipes

/** Refs that point at a segment of a pipe (or duct) of the shown view in `doc`, without duplicates. */
function validSegments(segments: readonly SegmentRef[], doc: SystemDescription, view: View): SegmentRef[] {
  const pipes = shownPipes(doc, view)
  const ok = segments.filter((r) => {
    const pipe = pipes.find((p) => p.id === r.pipeId)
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
  next = connectByGeometry(next) // the single commit path runs the geometric pass (70.3.2, L89)
  if (next === s.doc) return {}
  return {
    doc: next,
    history: commit(s.history, s.doc, next, key),
    result: null,
    selection: prune(selection ?? s.selection, next, s.view),
    segments:
      segments ??
      keepSegments(
        s.segments,
        viewDoc(s.doc, s.view) as unknown as SystemDescription,
        viewDoc(next, s.view) as unknown as SystemDescription,
      ),
  }
}

/** The state after the document was replaced wholesale (undo, redo, load, reset). */
function replaced(s: EditorStore, doc: SystemDescription, history: History): Patch {
  return {
    doc,
    history,
    revision: s.revision + 1,
    selection: prune(s.selection, doc, s.view),
    segments: keepSegments(
      s.segments,
      viewDoc(s.doc, s.view) as unknown as SystemDescription,
      viewDoc(doc, s.view) as unknown as SystemDescription,
    ),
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
  clipboardView: null,
  view: 'water',
  viewports: { water: { x: 0, y: 0, zoom: 1 }, airside: { x: 0, y: 0, zoom: 1 } },
  stash: EMPTY_STASH(),
  notice: null,
  result: null,
  calc: { state: 'idle' },
  invalidFields: {},

  addObject: (object, at, layout) => {
    const added = lensed(get(), (d) => addObjectOp(d, object, at, layout))
    if (added === null) {
      set({ notice: NOTICE_NO_ROOM })
      return ''
    }
    set((s) => applyDoc(s, applyViewDoc(s.doc, s.view, added.doc as unknown as ViewDoc), undefined, [added.id]))
    return added.id
  },

  placeCoil: (id, at, layout) => {
    const s = get()
    const next = placeCoilOp(s.doc, s.view, id, at, layout)
    if (next === null) {
      set({ notice: NOTICE_NO_ROOM })
      return false
    }
    if (next === s.doc) return false
    set(applyDoc(s, next, undefined, [id], []))
    return true
  },

  deleteSelection: () =>
    set((s) => applyDoc(s, deleteInView(s.doc, s.view, selectedObjectIdsOf(s.selection, s.segments)))),

  setConnectorLayout: (ids, change) =>
    set((s) => {
      const r = lensed(s, (d) => setConnectorLayoutOp(d, ids, change))
      if (r.refused) return { notice: NOTICE_LAYOUT_REFUSED }
      return applyDoc(s, applyViewDoc(s.doc, s.view, r.doc as unknown as ViewDoc))
    }),

  updateParametersMany: (ids, patch, coalesceKey) =>
    set((s) => applyDoc(s, editObjects(s, ids, (d, some) => updateParametersManyOp(d, some, patch)), coalesceKey)),

  setAirSideField: (ids, path, value) =>
    set((s) => applyDoc(s, editObjects(s, ids, (d, some) => setAirSideFieldOp(d, some, path, value)))),

  setRoomAirflowMode: (ids, mode) => set((s) => applyDoc(s, editView(s, (d) => setRoomAirflowModeOp(d, ids, mode)))),

  setRoomAirflow: (ids, cfm) => set((s) => applyDoc(s, editView(s, (d) => setRoomAirflowOp(d, ids, cfm)))),

  changeType: (ids, type) => set((s) => {
    const changed = changeTypeOp(s.doc, s.view, ids, type)
    return applyDoc(s, changed.doc, undefined, changed.ids)
  }),

  // Ducts live in the full document, so the type change works on it, not on the shown view.
  setCoilType: (ids, type) => set((s) => applyDoc(s, setCoilTypeOp(s.doc, ids, type))),

  updateParameters: (id, patch, coalesceKey) =>
    set((s) => applyDoc(s, editObjects(s, [id], (d, [one]) => (one === undefined ? d : updateParametersOp(d, one, patch))), coalesceKey)),

  rename: (id, name, coalesceKey) =>
    set((s) =>
      applyDoc(s, editObjects(s, [id], (d, [one]) => (one === undefined ? d : renameOp(d, one, name))), coalesceKey),
    ),

  setColor: (ids, color) => set((s) => applyDoc(s, editObjects(s, ids, (d, some) => setColorOp(d, some, color as Color | null)))),

  moveSelection: (delta) =>
    set((s) => {
      const r = lensed(s, (d) => moveSelected(d, s.selection, s.segments, delta))
      if (r.refused) return { notice: NOTICE_MOVE_REFUSED }
      return applyDoc(s, applyViewDoc(s.doc, s.view, r.doc as unknown as ViewDoc), undefined, undefined, r.segments)
    }),

  dragSegment: (ref, offset) => set((s) => applyDoc(s, editView(s, (d) => dragSegmentOp(d, ref, offset)))),

  pipeClick: (at) =>
    set((s) => {
      if (s.tool.kind !== 'pipe') return {}
      const draft = s.tool.draft
      const r = lensed(s, (d) => pipeToolClick(d, draft, at))
      return {
        ...(r.doc ? applyDoc(s, applyViewDoc(s.doc, s.view, r.doc as unknown as ViewDoc)) : {}),
        tool: { kind: 'pipe', draft: r.draft },
        ...(r.notice !== undefined ? { notice: r.notice } : {}),
      }
    }),

  pipeEscape: () =>
    set((s) => {
      if (s.tool.kind !== 'pipe') return {}
      const draft = s.tool.draft
      const r = lensed(s, (d) => pipeToolEscape(d, draft))
      return {
        ...(r.doc ? applyDoc(s, applyViewDoc(s.doc, s.view, r.doc as unknown as ViewDoc)) : {}),
        tool: r.tool === 'select' ? { kind: 'select' } : { kind: 'pipe', draft: r.draft },
        ...(r.notice !== undefined ? { notice: r.notice } : {}),
      }
    }),

  cut: () =>
    set((s) => {
      const r = lensed(s, (d) => cutComponents(d, selectedObjectIdsOf(s.selection, s.segments)))
      return r === null
        ? {}
        : {
            ...applyDoc(s, applyViewDoc(s.doc, s.view, r.doc as unknown as ViewDoc)),
            clipboard: r.clipboard,
            clipboardView: s.view,
          }
    }),

  paste: (at) =>
    set((s) => {
      if (s.clipboard === null) return {}
      const { clipboard, clipboardView } = s
      const r = lensed(s, (d) => pasteComponents(d, clipboard, at, clipboardView ?? 'water', s.view))
      if (r === null) return { notice: NOTICE_NO_ROOM }
      return {
        ...(r.ids.length > 0
          ? applyDoc(s, applyViewDoc(s.doc, s.view, r.doc as unknown as ViewDoc), undefined, r.ids, [])
          : {}),
        ...(r.skipped > 0 ? { notice: noticePasteSkipped(r.skipped, s.view) } : {}),
      }
    }),

  loadDocument: (doc) =>
    set((s) => ({
      ...replaced(s, doc, commit(s.history, s.doc, doc)),
      selection: [],
      stash: EMPTY_STASH(),
      invalidFields: {},
    })),

  clearDrawing: () =>
    set((s) => {
      const empty = docSize(s.doc) === 0
      const doc = empty ? s.doc : { ...EMPTY_DOC }
      return {
        ...replaced(s, doc, empty ? s.history : commit(s.history, s.doc, doc)),
        selection: [],
        segments: [],
        stash: EMPTY_STASH(),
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
      stash: EMPTY_STASH(),
      invalidFields: {},
    })),

  copy: () =>
    set((s) => {
      const c = lensed(s, (d) => copyComponents(d, selectedObjectIdsOf(s.selection, s.segments)))
      return c === null ? {} : { clipboard: c, clipboardView: s.view }
    }),

  select: (id) => set({ selection: id === null ? [] : [id], segments: [] }),

  selectSegment: (ref) => set((s) => ({ selection: [], segments: validSegments([ref], s.doc, s.view) })),

  addSegment: (ref) =>
    set((s) => ({ segments: validSegments(addSegments(s.segments, [ref]), s.doc, s.view) })),

  removeSegment: (ref) => set((s) => shiftRemoveSegment(s.selection, s.segments, ref)),

  selectAdd: (ids) => set((s) => ({ selection: addToSelection(s.selection, ids) })),
  selectRemove: (id) => set((s) => ({ selection: removeFromSelection(s.selection, id) })),
  setSelection: (ids, segments = []) =>
    set((s) => ({ selection: addToSelection([], ids), segments: validSegments(segments, s.doc, s.view) })),

  setView: (view) =>
    set((s) => {
      if (view === s.view) return {}
      const next = s.stash[view]
      return {
        view,
        stash: { ...s.stash, [s.view]: { selection: s.selection, segments: s.segments } },
        selection: prune(next.selection, s.doc, view),
        segments: validSegments(next.segments, s.doc, view),
        tool: { kind: 'select' },
        gesture: null,
      }
    }),
  setViewport: (view, vp) =>
    set((s) => {
      const cur = s.viewports[view]
      if (cur.x === vp.x && cur.y === vp.y && cur.zoom === vp.zoom) return {}
      return { viewports: { ...s.viewports, [view]: { x: vp.x, y: vp.y, zoom: vp.zoom } } }
    }),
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

/** Objects counted by the clear-drawing check: all six arrays. */
function docSize(d: SystemDescription): number {
  return (
    d.components.length +
    d.nodes.length +
    d.pipes.length +
    (d.rooms?.length ?? 0) +
    (d.duct_nodes?.length ?? 0) +
    (d.ducts?.length ?? 0)
  )
}

/** The shown view of the document (PLAN 60.1). Memoized per (doc, view): safe as a selector. */
export function selectViewDoc(s: Pick<EditorStore, 'doc' | 'view'>): ViewDoc {
  return viewDoc(s.doc, s.view)
}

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
  view: View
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
    shown.view === s.view &&
    shown.selection === s.selection &&
    shown.segments === s.segments &&
    shown.gesture === g
  )
    return shown.out
  const out = lensed(s, (d) => moveSelected(d, s.selection, s.segments, g.delta))
  shown = { doc: s.doc, view: s.view, selection: s.selection, segments: s.segments, gesture: g, out }
  return out
}

/**
 * The shown view with the running gesture applied, for rendering only. A move
 * is always `moveSelected` from the original document, never incremental. A
 * refused preview shows the unchanged document. Memoized for selectors.
 */
export function selectShownDoc(s: EditorStore): ViewDoc {
  return (shownMove(s)?.doc as unknown as ViewDoc | undefined) ?? viewDoc(s.doc, s.view)
}

/** The segment refs as remapped by the previewed move, so the halo follows the dragged segment. */
export function selectShownSegments(s: EditorStore): SegmentRef[] {
  return shownMove(s)?.segments ?? s.segments
}
