/**
 * Tiny registry that lets the Palette (a sibling of the Canvas in the app
 * shell, so outside React Flow's provider) ask the Canvas for the snapped
 * centre of the visible viewport, in flow coordinates.
 */
import type { Position } from '../model/schemaV1'
import { snapPosition } from '../model/serialize'

type CenterFn = () => Position

let centerFn: CenterFn | null = null

export function registerViewportCenter(fn: CenterFn | null): void {
  centerFn = fn
}

/** Centre of the viewport (flow coordinates), or the origin if no canvas is mounted. */
export function viewportCenter(): Position {
  return centerFn ? centerFn() : { x: 0, y: 0 }
}

/**
 * Where a newly added object goes: `centre` snapped to the grid, nudged by
 * one cell diagonally while another object already sits exactly there so a
 * second click never hides the first node.
 */
export function freePosition(centre: Position, taken: readonly Position[]): Position {
  let p = snapPosition(centre)
  while (taken.some((t) => t.x === p.x && t.y === p.y)) p = { x: p.x + 20, y: p.y + 20 }
  return p
}
