/**
 * Pure grid geometry for the v2 document (PLAN sections 13 E2/E3/E13, 14.5, 16;
 * `docs/SCHEMA.md` 1.7). Everything here is in integer grid units; pixels
 * exist only at the rendering edge. No React, no DOM.
 */
import { portSpot } from './connectors'
import type { Component, GridPoint, PipeEnd, PortName, SystemDescription } from './schema'

/** A rectangle in grid units: `x`,`y` is the top-left corner. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** A route segment between two consecutive route points. */
export interface Segment {
  /** Index of the segment's first point in the route; the segment is `i → i+1`. */
  index: number
  from: GridPoint
  to: GridPoint
  horizontal: boolean
}

/** Where a grid point sits on a route. `index` is a point index (bend/end) or a segment index (interior). */
export type RouteLocation =
  | { kind: 'end'; index: number }
  | { kind: 'bend'; index: number }
  | { kind: 'interior'; index: number }

/** One proper crossing of two segments. The vertical segment is the one drawn with a gap (E13). */
export interface Crossing {
  point: GridPoint
  vertical: { pipeId: string; segment: number }
  horizontal: { pipeId: string; segment: number }
}

/** Component box size in grid cells (E2). */
export const COMPONENT_W = 4
export const COMPONENT_H = 2

/** `+ 0` turns -0 into 0, so a stored coordinate is never `-0`. */
function nz(v: number): number {
  return v + 0
}

function pt(x: number, y: number): GridPoint {
  return { x: nz(x), y: nz(y) }
}

function same(p: GridPoint, q: GridPoint): boolean {
  return p.x === q.x && p.y === q.y
}

/** The 4x2-cell box of a component; its `position` is the centre. */
export function componentBox(c: Pick<Component, 'position'>): Rect {
  return { x: c.position.x - 2, y: c.position.y - 1, w: COMPONENT_W, h: COMPONENT_H }
}

/**
 * Port anchor: the grid point of a component's port, from the spot table in
 * `connectors.ts` (PLAN 24.2). Without `connectors`: `in` = (x-2, y), `out` = (x+2, y).
 */
export function portAnchor(c: Pick<Component, 'position' | 'connectors'>, port: PortName): GridPoint {
  return portSpot(c, port).point
}

/**
 * Anchor of a pipe end: a component port, or a junction's position.
 * Returns null when the id is unknown, or a component end has no port.
 */
export function anchorOf(
  doc: Pick<SystemDescription, 'components' | 'nodes'>,
  end: PipeEnd,
): GridPoint | null {
  const comp = doc.components.find((c) => c.id === end.id)
  if (comp) return end.port ? portAnchor(comp, end.port) : null
  const node = doc.nodes.find((n) => n.id === end.id)
  return node ? pt(node.position.x, node.position.y) : null
}

/** True when `p` is inside `r`, edges included. Works with fractional `p` (box selection). */
export function pointInRect(r: Rect, p: GridPoint): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
}

/**
 * Normalize a route (G2). Keeps both end points and repeatedly removes repeated
 * points and the middle point of any two consecutive segments that are both
 * horizontal or both vertical. (0,0)→(1,0)→(3,0) becomes (0,0)→(3,0);
 * (0,0)→(3,0)→(1,0) becomes (0,0)→(1,0). May return a single point when both
 * ends coincide; callers then use `defaultRoute`. Returns new objects.
 */
export function normalize(route: readonly GridPoint[]): GridPoint[] {
  let pts = route.map((p) => pt(p.x, p.y))
  let changed = true
  while (changed) {
    changed = false
    const out: GridPoint[] = []
    for (const p of pts) {
      if (out.length > 0 && same(out[out.length - 1], p)) {
        changed = true
        continue
      }
      out.push(p)
    }
    pts = out
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      const c = pts[i + 1]
      if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) {
        pts.splice(i, 1)
        changed = true
        break
      }
    }
  }
  return pts
}

/**
 * The default orthogonal route between two grid points (PLAN 14.5 rule 5).
 * Shared x or y: straight. Otherwise a Z with the vertical leg at
 * m = floor((p.x + q.x) / 2). Equal points: the fixed 1x1 detour (keeps G1).
 */
export function defaultRoute(p: GridPoint, q: GridPoint): GridPoint[] {
  if (p.x === q.x && p.y === q.y) {
    return [pt(p.x, p.y), pt(p.x + 1, p.y), pt(p.x + 1, p.y + 1), pt(p.x, p.y + 1), pt(p.x, p.y)]
  }
  if (p.x === q.x || p.y === q.y) return [pt(p.x, p.y), pt(q.x, q.y)]
  const m = Math.floor((p.x + q.x) / 2)
  return normalize([p, pt(m, p.y), pt(m, q.y), q])
}

/** Normalize, falling back to the `defaultRoute` detour when one point is left. */
export function normalizeRoute(route: readonly GridPoint[]): GridPoint[] {
  const n = normalize(route)
  return n.length === 1 ? defaultRoute(n[0], n[0]) : n
}

/** The segments of a route, in order. */
export function segments(route: readonly GridPoint[]): Segment[] {
  const out: Segment[] = []
  for (let i = 0; i + 1 < route.length; i++) {
    const from = route[i]
    const to = route[i + 1]
    out.push({ index: i, from, to, horizontal: from.y === to.y })
  }
  return out
}

/**
 * Classify a grid point against a route: `end` (first or last point),
 * `bend` (an interior route point), `interior` (strictly inside a segment,
 * `index` is the segment index) or null.
 */
export function locateOnRoute(route: readonly GridPoint[], g: GridPoint): RouteLocation | null {
  for (let i = 0; i < route.length; i++) {
    if (same(route[i], g)) {
      return i === 0 || i === route.length - 1 ? { kind: 'end', index: i } : { kind: 'bend', index: i }
    }
  }
  for (const s of segments(route)) {
    if (s.horizontal) {
      if (g.y === s.from.y && g.x > Math.min(s.from.x, s.to.x) && g.x < Math.max(s.from.x, s.to.x)) {
        return { kind: 'interior', index: s.index }
      }
    } else if (g.x === s.from.x && g.y > Math.min(s.from.y, s.to.y) && g.y < Math.max(s.from.y, s.to.y)) {
      return { kind: 'interior', index: s.index }
    }
  }
  return null
}

/**
 * Every proper crossing between a horizontal and a vertical segment, across
 * all pipes and within one pipe (a self-crossing). Proper means the point is
 * strictly inside both segments. T-touches, bends, shared end points and
 * collinear overlaps are not crossings, and neither is a point where a junction
 * sits. Ordered by pipe order, then segment order of the vertical segment.
 */
export function crossings(
  doc: Pick<SystemDescription, 'nodes' | 'pipes'>,
): Crossing[] {
  const hs: { pipeId: string; s: Segment }[] = []
  const vs: { pipeId: string; s: Segment }[] = []
  for (const pipe of doc.pipes) {
    for (const s of segments(pipe.route)) {
      if (s.from.x === s.to.x && s.from.y === s.to.y) continue
      if (s.from.y !== s.to.y && s.from.x !== s.to.x) continue
      ;(s.horizontal ? hs : vs).push({ pipeId: pipe.id, s })
    }
  }
  const out: Crossing[] = []
  for (const v of vs) {
    const x = v.s.from.x
    const y0 = Math.min(v.s.from.y, v.s.to.y)
    const y1 = Math.max(v.s.from.y, v.s.to.y)
    for (const h of hs) {
      const y = h.s.from.y
      const x0 = Math.min(h.s.from.x, h.s.to.x)
      const x1 = Math.max(h.s.from.x, h.s.to.x)
      if (x <= x0 || x >= x1 || y <= y0 || y >= y1) continue
      if (doc.nodes.some((n) => n.position.x === x && n.position.y === y)) continue
      out.push({
        point: pt(x, y),
        vertical: { pipeId: v.pipeId, segment: v.s.index },
        horizontal: { pipeId: h.pipeId, segment: h.s.index },
      })
    }
  }
  return out
}
