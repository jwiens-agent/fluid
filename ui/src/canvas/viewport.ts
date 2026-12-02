/**
 * Tiny registry that lets the Palette (a sibling of the Canvas in the app
 * shell, so outside React Flow's provider) ask the Canvas for the centre of
 * the visible viewport, in integer grid units (PLAN 16.2, 16.10).
 */
import { GRID } from '../model/defaults'
import type { GridPoint } from '../model/schema'

type CentreFn = () => GridPoint

let centreFn: CentreFn | null = null

export function registerViewportCentre(fn: CentreFn | null): void {
  centreFn = fn
}

/** Round to the nearest grid point; `+ 0` turns -0 into 0. */
export function roundGrid(p: GridPoint): GridPoint {
  return { x: Math.round(p.x) + 0, y: Math.round(p.y) + 0 }
}

/** Centre of the visible canvas as a grid point, or (0, 0) if no canvas is mounted. */
export function viewportCentreGrid(): GridPoint {
  return centreFn ? roundGrid(centreFn()) : { x: 0, y: 0 }
}

/**
 * Where a newly added object goes: `centre`, moved one cell diagonally while
 * another object already sits exactly there, so a second click never hides
 * the first one.
 */
export function freeGridPoint(centre: GridPoint, taken: readonly GridPoint[]): GridPoint {
  let p = roundGrid(centre)
  while (taken.some((t) => t.x === p.x && t.y === p.y)) p = { x: p.x + 1, y: p.y + 1 }
  return p
}

/** Flow px (React Flow's coordinate space) → fractional grid units. */
export const pxToGrid = (px: number): number => px / GRID
