/**
 * Selection gestures: node drag-move (`gesture: move`, 4 px threshold), the
 * box selection gesture, pane-click clear, Ctrl/Shift semantics (PLAN 16.3,
 * 16.4). STUB in P2-T9, filled by P2-T10, which owns this file.
 *
 * Until then the dispatcher (`canvas/gestures.ts`) applies a plain click
 * selection on nodes and clears the selection on a pane click.
 */
import { NO_POINTER_HANDLERS, type PointerHandlers } from '../gestureTypes'

export const selectGestures: PointerHandlers = NO_POINTER_HANDLERS
