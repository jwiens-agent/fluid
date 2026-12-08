/**
 * Selection gestures (PLAN 16.3, 16.4): node drag-move (`gesture: move`,
 * 4 px threshold), the box selection gesture, pane-click clear and the
 * Ctrl/Cmd/Shift rules. Filled by P2-T10.
 *
 * The running gesture lives in the store (`gesture`), so the canvas renders
 * the live move and the box from it; the document changes once, on release,
 * as one undo step. Esc clears `gesture`, which cancels the drag: this module
 * then ignores the rest of the pointer stream.
 */
import { boxSelect } from '../../model/selection'
import { selectViewDoc, useFluidStore } from '../../store'
import { CLICK_SLOP_PX } from '../gestures'
import type { CanvasPointer, PointerHandlers } from '../gestureTypes'

interface Press {
  kind: 'node' | 'pane'
  /** The node under the pointer (kind node). */
  id: string
  x: number
  y: number
  exact: { x: number; y: number }
  additive: boolean
  /** A node press that may start a drag. */
  draggable: boolean
  /** Plain press on an already selected node: a click without drag narrows the selection to it. */
  narrowOnClick: boolean
  /** The gesture has been published to the store. */
  started: boolean
  cancelled: boolean
}

let press: Press | null = null

const isAdd = (p: CanvasPointer) => p.ctrlKey || p.metaKey

/** Round, turning -0 into 0. */
const r = (v: number) => Math.round(v) + 0

export const selectGestures: PointerHandlers = {
  pointerDown(hit, p) {
    press = null
    if (p.button !== 0 || hit.kind === 'segment') return false
    const s = useFluidStore.getState()
    const base = { x: p.clientX, y: p.clientY, exact: p.exact, additive: isAdd(p), started: false, cancelled: false }
    if (hit.kind === 'pane') {
      press = { ...base, kind: 'pane', id: '', draggable: true, narrowOnClick: false }
      return true
    }
    const wasSelected = s.selection.includes(hit.id)
    if (p.shiftKey) {
      s.selectRemove(hit.id) // keeps `segments` (25.2)
      press = { ...base, kind: 'node', id: hit.id, draggable: false, narrowOnClick: false }
      return true
    }
    if (isAdd(p)) {
      s.selectAdd([hit.id]) // keeps `segments` (25.2)
    } else if (!wasSelected) {
      s.setSelection([hit.id])
    }
    press = {
      ...base,
      kind: 'node',
      id: hit.id,
      draggable: true,
      narrowOnClick: !isAdd(p) && wasSelected && s.selection.length + s.segments.length > 1,
    }
    return true
  },

  pointerMove(p) {
    if (press === null || press.cancelled || !press.draggable) return
    const s = useFluidStore.getState()
    if (press.started && s.gesture === null) {
      press.cancelled = true // Esc (or an undo) ended the gesture
      return
    }
    if (!press.started && Math.hypot(p.clientX - press.x, p.clientY - press.y) < CLICK_SLOP_PX) return
    press.started = true
    if (press.kind === 'node') {
      s.setGesture({
        kind: 'move',
        delta: { x: r(p.exact.x - press.exact.x), y: r(p.exact.y - press.exact.y) },
      })
    } else {
      s.setGesture({ kind: 'box', from: press.exact, to: p.exact, additive: press.additive })
    }
  },

  pointerUp(p) {
    // A release far from the press with no move event in between still counts as a drag.
    if (press !== null && !press.started) selectGestures.pointerMove(p)
    const cur = press
    press = null
    if (cur === null || cur.cancelled) return
    const s = useFluidStore.getState()
    const g = s.gesture
    if (cur.started && g === null) return // cancelled
    if (g?.kind === 'move') {
      s.setGesture(null)
      s.moveSelection(g.delta)
    } else if (g?.kind === 'box') {
      s.setGesture(null)
      const ids = boxSelect(selectViewDoc(useFluidStore.getState()), s.selection, g.from, p.exact, g.additive)
      // Additive box selection keeps `segments`; a plain one replaces everything (25.2).
      s.setSelection(ids, g.additive ? s.segments : [])
    } else if (cur.kind === 'pane') {
      s.setSelection([]) // a click on empty canvas
    } else if (cur.narrowOnClick) {
      s.setSelection([cur.id])
    }
  },
}
