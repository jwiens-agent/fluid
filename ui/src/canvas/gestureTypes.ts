/**
 * Types shared by the canvas event dispatcher (`gestures.ts`) and the
 * wave-5 handler modules (PLAN 17, E20). The dispatcher is built once, here;
 * each later task fills the body of its own module and does not edit the
 * dispatcher or the store.
 */
import type { GridPoint } from '../model/schema'

/** What is under the pointer. */
export type Hit =
  | { kind: 'node'; id: string }
  | { kind: 'segment'; pipeId: string; index: number }
  | { kind: 'pane' }

/** A pointer event translated to grid units. */
export interface CanvasPointer {
  button: number
  clientX: number
  clientY: number
  /** Nearest grid point (integers). */
  grid: GridPoint
  /** Unrounded grid position (box selection). */
  exact: { x: number; y: number }
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/**
 * Pointer handlers of one feature. `pointerDown` returns true when the
 * feature took the event, so the dispatcher stops (and later move/up events
 * go to that feature). A stub returns false and does nothing.
 */
export interface PointerHandlers {
  pointerDown: (hit: Hit, p: CanvasPointer) => boolean
  pointerMove: (p: CanvasPointer) => void
  pointerUp: (p: CanvasPointer) => void
}

/** A typed no-op set of pointer handlers, for stubs. */
export const NO_POINTER_HANDLERS: PointerHandlers = {
  pointerDown: () => false,
  pointerMove: () => {},
  pointerUp: () => {},
}

/**
 * Keyboard handler: called for every window `keydown` whose target is not an
 * editable element. Returns true when it handled (and consumed) the key.
 */
export type KeyHandler = (ev: KeyboardEvent) => boolean
