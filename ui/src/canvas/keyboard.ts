/**
 * Keyboard shortcuts (PLAN 16.12): undo/redo, copy/cut/paste, Delete, arrow
 * nudging, Esc. Filled by P2-T10.
 *
 * The dispatcher registers one `keydown` listener on `window`, skips events
 * whose target is an editable element, and calls this handler. A handler
 * returns true when it consumed the key.
 *
 * Nudging is exactly `moveSelection(±1)` on integer grid coordinates. React
 * Flow's own keyboard moving is off, so there is no snapping chain that could
 * move a junction two steps or not at all (PLAN 16.16, SPEC R4).
 */
import { usePrefs } from '../prefs/prefs'
import { useFluidStore } from '../store'
import { deleteSelectionGuarded } from './deleteGuard'
import type { KeyHandler } from './gestureTypes'
import { viewportCentreGrid } from './viewport'

/** True when the key event came from inside the canvas container. */
function inCanvas(ev: KeyboardEvent): boolean {
  return ev.target instanceof Element && ev.target.closest('.canvas') !== null
}

const ARROWS: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

function consume(ev: KeyboardEvent): true {
  ev.preventDefault()
  return true
}

/** Esc, in order: cancel a gesture, else the pipe tool, else a placement, else clear the selection (objects and segments). */
function escape(): void {
  const s = useFluidStore.getState()
  if (s.gesture !== null) s.setGesture(null)
  else if (s.tool.kind === 'pipe') s.pipeEscape()
  else if (s.tool.kind === 'place') s.setTool({ kind: 'select' })
  else if (s.selection.length > 0 || s.segments.length > 0) s.setSelection([])
}

export const handleKeyDown: KeyHandler = (ev) => {
  const s = useFluidStore.getState()

  // Esc cancels a live gesture whatever modifiers are held (a Ctrl/Cmd-press drag is still live).
  if (ev.key === 'Escape' && s.gesture !== null) {
    s.setGesture(null)
    return consume(ev)
  }

  if (ev.ctrlKey || ev.metaKey) {
    if (ev.altKey) return false
    switch (ev.key.toLowerCase()) {
      case 'z':
        if (ev.shiftKey) s.redo()
        else s.undo()
        return consume(ev)
      case 'y':
        s.redo()
        return consume(ev)
      case 'c':
        s.copy()
        return consume(ev)
      case 'x':
        s.cut()
        return consume(ev)
      case 'v':
        s.paste(s.pointer ?? viewportCentreGrid())
        return consume(ev)
      default:
        return false
    }
  }
  if (ev.altKey) return false

  if (ev.key === 'Escape') {
    escape()
    return consume(ev)
  }

  if (!inCanvas(ev)) return false

  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    deleteSelectionGuarded()
    return consume(ev)
  }

  const dir = ARROWS[ev.key]
  if (dir && (s.selection.length > 0 || s.segments.length > 0)) {
    const step = ev.shiftKey ? usePrefs.getState().nudgeStep : 1
    s.moveSelection({ x: dir.x * step, y: dir.y * step })
    return consume(ev)
  }
  return false
}
