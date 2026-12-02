/**
 * Keyboard shortcuts (PLAN 16.12): undo/redo, copy/cut/paste, Delete, arrow
 * nudging, Esc. STUB in P2-T9, filled by P2-T10, which owns this file.
 *
 * The dispatcher registers one `keydown` listener on `window`, skips events
 * whose target is an editable element, and calls this handler. A handler
 * returns true when it consumed the key.
 */
import type { KeyHandler } from './gestureTypes'

export const handleKeyDown: KeyHandler = () => false
