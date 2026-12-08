/**
 * The canvas event dispatcher (PLAN 16.1, 16.11, 16.12, E10, E20). Built once
 * in P2-T9; wave-5 tasks fill the handler modules it routes to and do not
 * edit this file.
 *
 *  - Pointer events from the pane, the nodes and the pipe segment hit paths
 *    arrive at one container and are translated to grid units.
 *  - Routing is by the active tool: `select` → `selectGestures` (pane, node)
 *    or `segmentGestures` (segment); `place` → `placeTool`; `pipe` →
 *    `pipeGestures`. A handler that returns true from `pointerDown` owns the
 *    following move/up events.
 *  - When the select tool's handlers are the T9 stubs (return false) the
 *    dispatcher applies plain click selection: click on a node or pipe
 *    segment (Ctrl/Cmd adds, Shift removes), click on empty canvas (moved
 *    less than 4 px) clears.
 *  - `window` keydown goes to `keyboard.handleKeyDown`, except while the
 *    focus is in an editable element.
 */
import type { GridPoint } from '../model/schema'
import { useFluidStore } from '../store'
import type { CanvasPointer, Hit, KeyHandler, PointerHandlers } from './gestureTypes'
import { handleKeyDown } from './keyboard'
import { pipeGestures } from './pipe/pipeGestures'
import { placeTool } from './place/placeTool'
import { segmentGestures } from './select/segmentGestures'
import { selectGestures } from './select/selectGestures'
import { roundGrid } from './viewport'

export type { CanvasPointer, Hit }

/** A click that moved less than this many px counts as a click, not a drag (PLAN 16.3). */
export const CLICK_SLOP_PX = 4

/** What is under `target`: a node, a pipe segment hit path, or the empty pane. */
export function hitFromTarget(target: EventTarget | null): Hit {
  const el = target instanceof Element ? target : null
  const seg = el?.closest<SVGElement>('[data-segment][data-pipe-id]')
  if (seg) {
    return { kind: 'segment', pipeId: seg.dataset.pipeId as string, index: Number(seg.dataset.segment) }
  }
  const node = el?.closest<HTMLElement>('[data-node-id]')
  if (node) return { kind: 'node', id: node.dataset.nodeId as string }
  return { kind: 'pane' }
}

/**
 * Component-box priority: a press that lands on a pipe segment hit path but
 * inside a component's box (a pipe passing through it) belongs to the
 * component. Component boxes only (`.component-node`); junctions, open-end
 * grips and pipes outside boxes are untouched. The topmost box wins.
 */
function componentBoxAt(clientX: number, clientY: number): string | null {
  const boxes = document.querySelectorAll<HTMLElement>('.component-node[data-node-id]')
  for (let i = boxes.length - 1; i >= 0; i--) {
    const r = boxes[i].getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
      return boxes[i].dataset.nodeId as string
    }
  }
  return null
}

/** True for `input`, `textarea`, `select` and `[contenteditable]` (and anything inside one), and for anything inside a modal dialog (`[aria-modal="true"]`, the Preferences dialog), so canvas shortcuts never act while a modal is open. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return target.closest('input, textarea, select, [aria-modal="true"], [contenteditable]:not([contenteditable="false"])') !== null
}

/** The handlers of the active tool for a hit. */
function handlersFor(hit: Hit): PointerHandlers {
  const tool = useFluidStore.getState().tool
  if (tool.kind === 'place') return placeTool
  if (tool.kind === 'pipe') return pipeGestures
  return hit.kind === 'segment' ? segmentGestures : selectGestures
}

/** Default select-tool behaviour, used while the handler modules are stubs. */
function defaultClick(hit: Hit, p: CanvasPointer): void {
  const s = useFluidStore.getState()
  const add = p.ctrlKey || p.metaKey
  if (hit.kind === 'node') {
    // Ctrl/Cmd and Shift leave selected segments alone (25.2); a plain click selects only the node.
    if (p.shiftKey) s.selectRemove(hit.id)
    else if (add) s.selectAdd([hit.id])
    else s.select(hit.id)
  } else if (hit.kind === 'segment') {
    const ref = { pipeId: hit.pipeId, index: hit.index }
    if (p.shiftKey) s.removeSegment(ref)
    else if (add) s.addSegment(ref)
    else s.selectSegment(ref)
  } else {
    s.setSelection([])
  }
}

export interface Dispatcher {
  pointerDown: (ev: PointerEventLike) => void
  pointerMove: (ev: PointerEventLike) => void
  pointerUp: (ev: PointerEventLike) => void
  pointerLeave: () => void
}

/** The parts of a (React) pointer event the dispatcher reads. */
export interface PointerEventLike {
  button: number
  clientX: number
  clientY: number
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
  target: EventTarget | null
  pointerId?: number
}

/**
 * Create the dispatcher. `toExactGrid` converts client px to fractional grid
 * units (the Canvas passes `rf.screenToFlowPosition / 20`).
 */
export function createDispatcher(toExactGrid: (clientX: number, clientY: number) => GridPoint): Dispatcher {
  let active: PointerHandlers | null = null
  let pending: { hit: Hit; x: number; y: number } | null = null

  const translate = (ev: PointerEventLike): CanvasPointer => {
    const exact = toExactGrid(ev.clientX, ev.clientY)
    return {
      button: ev.button ?? 0,
      clientX: ev.clientX,
      clientY: ev.clientY,
      grid: roundGrid(exact),
      exact,
      ctrlKey: ev.ctrlKey,
      metaKey: ev.metaKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
    }
  }

  return {
    pointerDown(ev) {
      const p = translate(ev)
      useFluidStore.getState().setPointer(p.grid)
      // Middle button pans (React Flow); other buttons do nothing.
      if (p.button !== 0) return
      let hit = hitFromTarget(ev.target)
      if (hit.kind === 'segment' && useFluidStore.getState().tool.kind === 'select') {
        const id = componentBoxAt(ev.clientX, ev.clientY)
        if (id !== null) hit = { kind: 'node', id }
      }
      const handlers = handlersFor(hit)
      if (handlers.pointerDown(hit, p)) {
        active = handlers
        pending = null
        return
      }
      active = null
      if (useFluidStore.getState().tool.kind !== 'select') return
      if (hit.kind === 'pane') pending = { hit, x: p.clientX, y: p.clientY }
      else defaultClick(hit, p)
    },

    pointerMove(ev) {
      const p = translate(ev)
      useFluidStore.getState().setPointer(p.grid)
      active?.pointerMove(p)
    },

    pointerUp(ev) {
      const p = translate(ev)
      if (active) {
        active.pointerUp(p)
        active = null
      } else if (pending && p.button === 0) {
        const moved = Math.hypot(p.clientX - pending.x, p.clientY - pending.y)
        if (moved < CLICK_SLOP_PX) defaultClick(pending.hit, p)
      }
      pending = null
    },

    pointerLeave() {
      useFluidStore.getState().setPointer(null)
    },
  }
}

/**
 * Install the one `keydown` listener on `window` (PLAN 16.12). Events whose
 * target is an editable element are ignored, so text fields keep native
 * undo, copy and paste. Returns the cleanup function.
 */
export function installKeyboard(handler: KeyHandler = handleKeyDown): () => void {
  const onKeyDown = (ev: KeyboardEvent) => {
    if (isEditableTarget(ev.target)) return
    handler(ev)
  }
  window.addEventListener('keydown', onKeyDown)
  return () => window.removeEventListener('keydown', onKeyDown)
}
