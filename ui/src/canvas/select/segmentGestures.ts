/**
 * Pipe segment selection and dragging (`gesture: segment`, PLAN 16.3, 16.5).
 *
 *  - pointerdown on a segment hit path: a plain press selects only that pipe
 *    and highlights that segment (`select(pipeId, segment)`) and starts a
 *    possible drag. Ctrl/Cmd adds the pipe, Shift removes it (selection only,
 *    no drag).
 *  - pointermove: the perpendicular offset (grid units, rounded) goes to
 *    `gesture: {kind: 'segment'}`; the canvas renders `dragSegment` from the
 *    original document, so the preview is never incremental. An offset the
 *    model refuses (R-VALID) previews as the unchanged route.
 *  - pointerup: one `dragSegment` call, so one undo step. An offset of 0 is a
 *    plain click. A refused offset changes nothing and shows a notice.
 *
 * Delete removes the whole pipe through `deleteSelection` (the pipe is the
 * selection). Nothing here ever writes `a`/`b`, so a drag never connects.
 */
import type { GridPoint } from '../../model/schema'
import { type SegmentRef } from '../../model/routing'
import { clickSelection } from '../../model/selection'
import { useFluidStore } from '../../store'
import type { CanvasPointer, Hit, PointerHandlers } from '../gestureTypes'

export const NOTICE_SEGMENT_REFUSED = 'That move would leave the drawing area.'

interface Drag {
  ref: SegmentRef
  horizontal: boolean
  /** Unrounded grid position of the press. */
  start: { x: number; y: number }
  /** Constant coordinate of the pressed segment and its extent along the other axis. */
  coord: number
  lo: number
  hi: number
  /** The document at press; a different one means an undo/redo/load replaced it. */
  doc: unknown
  /** True once this drag has published a `segment` gesture. */
  published: boolean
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

/** The offset the pointer implies: perpendicular to the segment, rounded to the grid. */
function offsetOf(d: Drag, p: CanvasPointer): number {
  const raw = d.horizontal ? p.exact.y - d.start.y : p.exact.x - d.start.x
  return Math.round(raw) + 0
}

export const segmentGestures: PointerHandlers = {
  pointerDown(hit: Hit, p: CanvasPointer): boolean {
    drag = null
    if (hit.kind !== 'segment') return false
    const s = useFluidStore.getState()
    const ref: SegmentRef = { pipeId: hit.pipeId, index: hit.index }
    if (p.ctrlKey || p.metaKey || p.shiftKey) {
      s.setSelection(clickSelection(s.selection, hit.pipeId, p))
      return true
    }
    const pipe = s.doc.pipes.find((q) => q.id === hit.pipeId)
    const a = pipe?.route[hit.index]
    const b = pipe?.route[hit.index + 1]
    s.select(hit.pipeId, ref)
    if (!pipe || !a || !b) return true
    const horizontal = a.y === b.y
    drag = {
      ref,
      horizontal,
      start: p.exact,
      coord: horizontal ? a.y : a.x,
      lo: horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y),
      hi: horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y),
      doc: s.doc,
      published: false,
    }
    return true
  },

  pointerMove(p: CanvasPointer): void {
    if (!drag) return
    const s = useFluidStore.getState()
    if (isCancelled(drag, s)) {
      drag = null // Esc or an undo ended the gesture: never publish again
      return
    }
    const offset = offsetOf(drag, p)
    const g = s.gesture
    if (offset === 0) {
      if (g !== null) s.setGesture(null)
      drag.published = false
      return
    }
    if (g && g.kind === 'segment' && g.offset === offset) return
    s.setGesture({ kind: 'segment', ref: drag.ref, offset })
    drag.published = true
  },

  pointerUp(p: CanvasPointer): void {
    const d = drag
    drag = null
    if (!d) return
    const s = useFluidStore.getState()
    if (isCancelled(d, s)) return // cancelled: commit nothing, no notice
    const offset = offsetOf(d, p)
    s.setGesture(null)
    if (offset === 0) return
    const before = s.doc
    s.dragSegment(d.ref, offset)
    const after = useFluidStore.getState()
    if (after.doc === before) {
      s.showNotice(NOTICE_SEGMENT_REFUSED)
      return
    }
    const pipe = after.doc.pipes.find((q) => q.id === d.ref.pipeId)
    if (!pipe) return
    const idx = movedSegmentIndex(pipe.route, d.horizontal, d.coord + offset, d.lo, d.hi)
    after.select(d.ref.pipeId, idx >= 0 ? { pipeId: d.ref.pipeId, index: idx } : undefined)
  },
}
