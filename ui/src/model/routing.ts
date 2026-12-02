/**
 * Pure routing for moving objects and dragging segments (PLAN 16.4 end-follow
 * rule E12, 16.5 segment dragging; `docs/SCHEMA.md` 1.7 G1 to G3). Everything
 * is in integer grid units. Never mutates its input; returns a new document
 * (or the same one when nothing changes). Every route written is normalized
 * (G2), orthogonal (G1) and attached at its connected ends (G3). No React, no DOM.
 */
import { parseDrawing } from './checkDrawing'
import { defaultRoute, normalizeRoute } from './geometry'
import type { GridPoint, Pipe, SystemDescription } from './schema'

/**
 * R-VALID gate: return `next` only when it survives a save and re-open
 * (`parseDrawing`); otherwise refuse the whole edit by returning `doc` itself.
 * Never clamps or partially applies.
 */
function gated(doc: SystemDescription, next: SystemDescription): SystemDescription {
  return parseDrawing(JSON.parse(JSON.stringify(next))).ok ? next : doc
}

/** A segment of a pipe's route: segment `index` runs from point `index` to `index + 1`. */
export interface SegmentRef {
  pipeId: string
  index: number
}

type EndState = 'moving' | 'fixed' | 'open'

function add(p: GridPoint, dx: number, dy: number): GridPoint {
  return { x: p.x + dx + 0, y: p.y + dy + 0 }
}

/**
 * End follow for the first end of `route` (p0 moves by d). A single segment
 * becomes `defaultRoute`; otherwise p0 moves and p1 slides sideways so the
 * first segment stays horizontal or vertical. The result is normalized.
 */
function endFollow(route: readonly GridPoint[], dx: number, dy: number): GridPoint[] {
  const p0 = route[0]
  const p1 = route[1]
  if (route.length === 2) return normalizeRoute(defaultRoute(add(p0, dx, dy), p1))
  const horizontal = p0.y === p1.y
  const p1n = horizontal ? { x: p1.x + 0, y: p1.y + dy } : { x: p1.x + dx, y: p1.y + 0 }
  const out = [add(p0, dx, dy), p1n, ...route.slice(2).map((p) => ({ x: p.x + 0, y: p.y + 0 }))]
  return normalizeRoute(out)
}

function movePipe(pipe: Pipe, a: EndState, b: EndState, selected: boolean, dx: number, dy: number): Pipe {
  const anyMoving = a === 'moving' || b === 'moving'
  if (a !== 'fixed' && b !== 'fixed') {
    if (!anyMoving && !selected) return pipe
    return { ...pipe, route: normalizeRoute(pipe.route.map((p) => add(p, dx, dy))) }
  }
  if (!anyMoving) return pipe
  let route = pipe.route
  if (a === 'moving') route = endFollow(route, dx, dy)
  if (b === 'moving') route = endFollow([...route].reverse(), dx, dy).reverse()
  return { ...pipe, route }
}

/**
 * Move the selected components and junctions by `delta` and re-route pipes
 * (16.4). `selection` holds ids of components, junctions and pipes. A pipe
 * with no fixed end that is selected or has a moving end translates; a pipe
 * with a moving and a fixed end follows (E12); other pipes are unchanged.
 * An edit that would leave the drawing area (or otherwise fail `parseDrawing`)
 * is refused whole, with no clamping, and returns `doc` unchanged (same reference).
 */
export function moveObjects(
  doc: SystemDescription,
  selection: readonly string[],
  delta: GridPoint,
): SystemDescription {
  const dx = delta.x
  const dy = delta.y
  if (dx === 0 && dy === 0) return doc
  const sel = new Set(selection)
  const moved = (id: string): boolean => sel.has(id)
  const components = doc.components.map((c) =>
    moved(c.id) ? { ...c, position: add(c.position, dx, dy) } : c,
  )
  const nodes = doc.nodes.map((n) => (moved(n.id) ? { ...n, position: add(n.position, dx, dy) } : n))
  const state = (end: Pipe['a']): EndState => (!end ? 'open' : moved(end.id) ? 'moving' : 'fixed')
  const pipes = doc.pipes.map((p) => movePipe(p, state(p.a), state(p.b), sel.has(p.id), dx, dy))
  return gated(doc, { ...doc, components, nodes, pipes })
}

/**
 * Drag one segment perpendicular to itself by `offset` grid units (16.5).
 * Both its points shift. At an end segment whose end is attached, the original
 * end point is kept and a jog is inserted; an open end just moves. The pipe's
 * `a` and `b` never change. An offset of 0, an unknown pipe or a bad index
 * returns the document unchanged. An edit that would leave the drawing area
 * (or otherwise fail `parseDrawing`) is refused and returns `doc` unchanged.
 */
export function dragSegment(doc: SystemDescription, ref: SegmentRef, offset: number): SystemDescription {
  const t = Math.round(offset)
  const pipe = doc.pipes.find((p) => p.id === ref.pipeId)
  if (!pipe || t === 0) return doc
  const route = pipe.route
  const k = ref.index
  if (!Number.isInteger(k) || k < 0 || k + 1 >= route.length) return doc
  const horizontal = route[k].y === route[k + 1].y
  const dx = horizontal ? 0 : t
  const dy = horizontal ? t : 0
  const last = route.length - 1
  const out: GridPoint[] = []
  for (let i = 0; i < route.length; i++) {
    const p = route[i]
    if (i === k || i === k + 1) {
      const attached = i === 0 ? !!pipe.a : i === last ? !!pipe.b : false
      if (attached) out.push({ x: p.x + 0, y: p.y + 0 })
      if (i === k + 1 && attached) {
        // jog at the b end: shifted point comes before the kept end point
        out.splice(out.length - 1, 0, add(p, dx, dy))
      } else {
        out.push(add(p, dx, dy))
      }
    } else {
      out.push({ x: p.x + 0, y: p.y + 0 })
    }
  }
  const pipes = doc.pipes.map((p) => (p === pipe ? { ...p, route: normalizeRoute(out) } : p))
  return gated(doc, { ...doc, pipes })
}
