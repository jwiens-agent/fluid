/**
 * Pipe segment selection and dragging (PLAN 16.3, 25.2, P3-T6).
 *
 *  - pointerdown on a segment hit path:
 *      plain    → `selectSegment(ref)` (selection = [], segments = [ref]) and a
 *                 possible drag;
 *      Ctrl/Cmd → `addSegment(ref)` and a possible drag of the whole selection;
 *      Shift    → `removeSegment(ref)` (also drops the pipe from `selection`),
 *                 no drag.
 *  - pointermove: once the pointer has moved 4 px (or a whole grid step), the
 *    rounded delta from the press goes to `gesture: {kind: 'move', delta}`.
 *    The canvas previews `moveSelected` from the original document, so the
 *    preview is never incremental. The `segment` gesture kind no longer
 *    exists: a segment drag is a move of a selection that holds that segment.
 *  - pointerup: one `moveSelection(delta)`, so one undo step. The store
 *    remaps `segments`; a refused move (R-VALID) shows the notice once and
 *    leaves the document unchanged. A press without a drag is a plain click.
 *
 * A gesture cleared by Esc or undo is cancelled: nothing is committed and no
 * notice is shown. Delete removes the whole pipe through `deleteSelection`
 * (`selectedObjectIds`). Nothing here ever writes `a`/`b`, so a drag never
 * connects.
 *
 * 25.2 in full (P3-T7): a plain press on an already selected segment does not
 * narrow the selection at press time; a drag moves the whole (mixed)
 * selection, and a release without a drag selects only that segment.
 */
import type { GridPoint } from '../../model/schema'
import { type SegmentRef } from '../../model/routing'
import { sameSegment } from '../../model/selection'
import { useFluidStore } from '../../store'
import type { CanvasPointer, Hit, PointerHandlers } from '../gestureTypes'

/** A press that moved less than this many px (and less than half a grid step) is a click (PLAN 16.3). */
const SLOP_PX = 4

interface Drag {
  /** Unrounded grid position of the press, and its client position. */
  start: { x: number; y: number }
  clientX: number
  clientY: number
  /** The document at press; a different one means an undo/redo/load replaced it. */
  doc: unknown
  /** True once this drag has published a `move` gesture. */
  published: boolean
  /** Plain press on an already selected segment of a larger selection: a click narrows to it. */
  narrow: boolean
  ref: SegmentRef
}

/**
 * A published gesture that is now null was cancelled (Esc, undo); a changed
 * document means undo/redo/load replaced the route the press refers to.
 */
function isCancelled(d: Drag, s: ReturnType<typeof useFluidStore.getState>): boolean {
  return (d.published && s.gesture === null) || s.doc !== d.doc
}

let drag: Drag | null = null

/**
 * Index of the segment of `route` that is the dragged one after the drag: the
 * same orientation, on the line `coord`, overlapping [lo, hi] by more than a
 * point. Merging of collinear runs can only widen it. -1 when it vanished
 * (a zero-length segment was removed).
 */
export function movedSegmentIndex(
  route: readonly GridPoint[],
  horizontal: boolean,
  coord: number,
  lo: number,
  hi: number,
): number {
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i]
    const b = route[i + 1]
    if ((a.y === b.y) !== horizontal) continue
    if (horizontal ? a.y !== coord : a.x !== coord) continue
    const s = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y)
    const e = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y)
    if (Math.min(e, hi) - Math.max(s, lo) > 0) return i
  }
  return -1
}

/** The grid delta the pointer implies from the press point, rounded (-0 becomes 0). */
function deltaOf(d: Drag, p: CanvasPointer): GridPoint {
  return { x: Math.round(p.exact.x - d.start.x) + 0, y: Math.round(p.exact.y - d.start.y) + 0 }
}

export const segmentGestures: PointerHandlers = {
  pointerDown(hit: Hit, p: CanvasPointer): boolean {
    drag = null
    if (hit.kind !== 'segment') return false
    const s = useFluidStore.getState()
    const ref: SegmentRef = { pipeId: hit.pipeId, index: hit.index }
    if (p.shiftKey) {
      s.removeSegment(ref)
      return true
    }
    const wasSelected = s.segments.some((x) => sameSegment(x, ref))
    const add = p.ctrlKey || p.metaKey
    if (add) s.addSegment(ref)
    else if (!wasSelected) s.selectSegment(ref)
    // A plain press on a selected segment keeps the selection; a release without drag narrows it.
    const narrow = !add && wasSelected && s.selection.length + s.segments.length > 1
    drag = { start: p.exact, clientX: p.clientX, clientY: p.clientY, doc: s.doc, published: false, narrow, ref }
    return true
  },

  pointerMove(p: CanvasPointer): void {
    if (!drag) return
    const s = useFluidStore.getState()
    if (isCancelled(drag, s)) {
      drag = null // Esc or an undo ended the gesture: never publish again
      return
    }
    const delta = deltaOf(drag, p)
    if (!drag.published) {
      const moved = Math.hypot(p.clientX - drag.clientX, p.clientY - drag.clientY)
      if (moved < SLOP_PX && delta.x === 0 && delta.y === 0) return
    }
    const g = s.gesture
    if (!(g && g.kind === 'move' && g.delta.x === delta.x && g.delta.y === delta.y)) {
      s.setGesture({ kind: 'move', delta })
    }
    drag.published = true
  },

  pointerUp(p: CanvasPointer): void {
    // A release far from the press with no move event in between still counts as a drag.
    if (drag && !drag.published) segmentGestures.pointerMove(p)
    const d = drag
    drag = null
    if (!d) return
    const s = useFluidStore.getState()
    if (isCancelled(d, s)) return // cancelled: commit nothing, no notice
    if (!d.published) {
      if (d.narrow) s.selectSegment(d.ref) // a click on a selected object selects only it
      return
    }
    const delta = deltaOf(d, p)
    s.setGesture(null)
    s.moveSelection(delta)
  },
}
