/**
 * Pipe drawing interaction (PLAN 16.6): pane, node and port clicks call
 * `pipeClick(grid)`. Esc is routed to the store's `pipeEscape()` by the
 * keyboard handler (P2-T10, PLAN 16.12); `pipeEscape` is exported here as
 * the one function that handler can call.
 *
 * A click is a press and release that moved less than `CLICK_SLOP_PX`. The
 * click lands on the grid point under the pointer at release; the model
 * (`pipeTool.ts`) classifies it, refuses what it must (the store shows the
 * notice and keeps the draft, R-VALID) and commits the pipe.
 */
import { useFluidStore } from '../../store'
import type { CanvasPointer, PointerHandlers } from '../gestureTypes'

/** A click that moved less than this many px counts as a click (PLAN 16.3). Equals `CLICK_SLOP_PX` in gestures.ts. */
const SLOP_PX = 4

let down: { x: number; y: number } | null = null

/** Esc for the pipe tool: finish with an open end, discard, or turn the tool off. */
export function pipeEscape(): void {
  useFluidStore.getState().pipeEscape()
}

export const pipeGestures: PointerHandlers = {
  pointerDown: (_hit, p: CanvasPointer) => {
    if (useFluidStore.getState().tool.kind !== 'pipe') return false
    down = { x: p.clientX, y: p.clientY }
    return true
  },
  pointerMove: () => {},
  pointerUp: (p: CanvasPointer) => {
    const start = down
    down = null
    if (start === null || useFluidStore.getState().tool.kind !== 'pipe') return
    if (Math.hypot(p.clientX - start.x, p.clientY - start.y) >= SLOP_PX) return
    useFluidStore.getState().pipeClick(p.grid)
  },
}
