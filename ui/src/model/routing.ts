/**
 * Pure routing for moving objects and dragging segments (PLAN 16.4, 16.5 segment
 * dragging, 70.3.3 which ends move; `docs/SCHEMA.md` 1.7 G1 to G3). Everything
 * is in integer grid units. Never mutates its input; returns a new document
 * (or the same one when nothing changes). Every route written is normalized
 * (G2), orthogonal (G1) and attached at its connected ends (G3). No React, no DOM.
 */
import { reopens, settle } from './lens'
import { defaultRoute, normalizeRoute } from './geometry'
import type { GridPoint, Pipe, SystemDescription } from './schema'

/**
 * R-VALID gate: return `next` only when it survives a save and re-open
 * (`parseDrawing`); otherwise refuse the whole edit by returning `doc` itself.
 * Never clamps or partially applies.
 */
function gated(doc: SystemDescription, next: SystemDescription): SystemDescription {
  const settled = settle(next)
  return reopens(settled) ? settled : doc
}

/**
 * The state of a pipe end during a move (70.3.3). The selected component
 * always moves (R30.2). The subject here is the pipe end: it stays at the old
 * connector spot ('fixed') unless the pipe is itself selected, when the whole
 * route travels (see `movePipe`), whatever the ends are attached to. A
 * junction moves with its pipes (R30.3). Which ends are connected afterwards
 * is derived from geometry by `settle`.
 */
function endState(doc: SystemDescription, sel: ReadonlySet<string>) {
  const isComponent = new Set(doc.components.map((c) => c.id))
  return (end: Pipe['a'], pipeId: string): EndState => {
    if (!end) return 'open'
    if (!sel.has(end.id)) return 'fixed'
    if (isComponent.has(end.id) && !sel.has(pipeId)) return 'fixed'
    return 'moving'
  }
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

/**
 * Follow both final anchors at once (R27.2, 70.3.3): the first end moves by `da`,
 * the last by `db`, and the next point of each slides sideways. Nothing is
 * normalized against a position that is about to change, and the route is
 * normalized once at the end, so the result does not depend on which end is `a`.
 */
function splitFollow(route: readonly GridPoint[], da: GridPoint, db: GridPoint): GridPoint[] {
  const n = route.length
  const first = route[0]
  const last = route[n - 1]
  if (n === 2) return normalizeRoute(defaultRoute(add(first, da.x, da.y), add(last, db.x, db.y)))
  const out = route.map((p) => ({ x: p.x + 0, y: p.y + 0 }))
  const aHorizontal = first.y === route[1].y
  const bHorizontal = last.y === route[n - 2].y
  out[0] = add(first, da.x, da.y)
  out[n - 1] = add(last, db.x, db.y)
  if (aHorizontal) out[1].y += da.y
  else out[1].x += da.x
  if (bHorizontal) out[n - 2].y += db.y
  else out[n - 2].x += db.x
  return normalizeRoute(out)
}

function movePipe(
  pipe: Pipe,
  a: EndState,
  b: EndState,
  selected: boolean,
  dx: number,
  dy: number,
  db: GridPoint = { x: dx, y: dy },
): Pipe {
  const anyMoving = a === 'moving' || b === 'moving'
  // A selected pipe travels whole, whatever its ends are attached to (70.3.3).
  // An unselected pipe whose two ends move by different deltas follows both anchors (R27.2, 70.3.3).
  const split = !selected && a === 'moving' && b === 'moving' && (dx !== db.x || dy !== db.y)
  if (!split && (selected || (a !== 'fixed' && b !== 'fixed'))) {
    if (!anyMoving && !selected) return pipe
    const t = a === 'moving' || selected ? { x: dx, y: dy } : db
    return { ...pipe, route: normalizeRoute(pipe.route.map((p) => add(p, t.x, t.y))) }
  }
  if (!anyMoving) return pipe
  if (split) {
    const route = splitFollow(pipe.route, { x: dx, y: dy }, db)
    // Both anchors coincide: normalize fell back to the fixed detour. Orient it by
    // the end ids so the result does not depend on which end is stored as `a`.
    const first = route[0]
    const last = route[route.length - 1]
    const collapsed = first.x === last.x && first.y === last.y
    if (collapsed && pipe.a && pipe.b && pipe.a.id > pipe.b.id) return { ...pipe, route: [...route].reverse() }
    return { ...pipe, route }
  }
  let route = pipe.route
  if (a === 'moving') route = endFollow(route, dx, dy)
  if (b === 'moving') route = endFollow([...route].reverse(), db.x, db.y).reverse()
  return { ...pipe, route }
}

/**
 * Move the selected components and junctions by `delta` and re-route pipes
 * (16.4). `selection` holds ids of components, junctions and pipes. A junction
 * carries its pipes (R30.3). A selected component always moves, but its pipe
 * ends stay at the old connector spot (R30.2, see `endState`). A selected pipe
 * translates its whole route, whatever its ends are attached to (70.3.3); an
 * unselected pipe whose end moves (a junction) follows at that end and keeps
 * a fixed other end; other pipes are unchanged. Connections are then
 * derived from geometry by `settle` (R30).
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
  const state = endState(doc, sel)
  const pipes = doc.pipes.map((p) => movePipe(p, state(p.a, p.id), state(p.b, p.id), sel.has(p.id), dx, dy))
  const changed =
    components.some((c, i) => c !== doc.components[i]) ||
    nodes.some((n, i) => n !== doc.nodes[i]) ||
    pipes.some((p, i) => p !== doc.pipes[i])
  if (!changed) return doc
  return gated(doc, { ...doc, components, nodes, pipes })
}

/**
 * Drag one segment perpendicular to itself by `offset` grid units (16.5).
 * Both its points shift. At an end segment whose end is on a junction, the junction
 * moves with it (R27, 70.5.1; the other pipes follow). At an end segment on a
 * component connector, the original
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
  // R27: an end segment whose end is on a junction carries the junction (70.5.1)
  const nodeIds = new Set(doc.nodes.map((n) => n.id))
  if ((k === 0 && pipe.a && nodeIds.has(pipe.a.id)) || (k === last - 1 && pipe.b && nodeIds.has(pipe.b.id))) {
    const r = moveSelected(doc, [], [ref], { x: dx, y: dy })
    return r.refused ? doc : r.doc
  }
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

/** The result of `moveSelected`: the new document, the remapped segment refs and whether the move was refused. */
export interface MoveSelectedResult {
  doc: SystemDescription
  segments: SegmentRef[]
  refused: boolean
}

function sameRoute(a: readonly GridPoint[], b: readonly GridPoint[]): boolean {
  return a === b || (a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y))
}

/** The part of `d` that moves a segment sideways: `(0, dy)` if it is horizontal, `(dx, 0)` if vertical (25.3). */
function across(horizontal: boolean, dx: number, dy: number): GridPoint {
  return horizontal ? { x: 0, y: dy + 0 } : { x: dx + 0, y: 0 }
}

/** Result of the level pass for one pipe: its new route and the ref remap for its selected segments. */
function levelPass(
  pipe: Pipe,
  ks: readonly number[],
  ea: EndState,
  eb: EndState,
  dx: number,
  dy: number,
  da: GridPoint = { x: dx, y: dy },
  db: GridPoint = { x: dx, y: dy },
): { route: GridPoint[]; refs: { from: number; index: number }[] } {
  const p = pipe.route
  const n = p.length - 1
  const sel = new Set(ks)
  const horiz = (k: number): boolean => p[k].y === p[k + 1].y
  const s: GridPoint[] = []
  for (let k = 0; k < n; k++) {
    const e0 = k === 0 && ea === 'moving' ? across(horiz(k), da.x, da.y) : null
    const e1 = k === n - 1 && eb === 'moving' ? across(horiz(k), db.x, db.y) : null
    s.push(sel.has(k) ? across(horiz(k), dx, dy) : (e0 ?? e1 ?? { x: 0, y: 0 }))
  }
  const sum = (a: GridPoint, b: GridPoint): GridPoint => ({ x: a.x + b.x + 0, y: a.y + b.y + 0 })
  // q*: shifted points before normalizing (a shifted copy stands in for a kept fixed end)
  const star: GridPoint[] = []
  for (let i = 0; i <= n; i++) {
    if (i === 0) star.push(ea === 'moving' ? add(p[0], da.x, da.y) : sum(p[0], s[0]))
    else if (i === n) star.push(eb === 'moving' ? add(p[n], db.x, db.y) : sum(p[n], s[n - 1]))
    else star.push(sum(sum(p[i], s[i - 1]), s[i]))
  }
  const out: GridPoint[] = []
  if (ea === 'fixed') {
    out.push({ x: p[0].x + 0, y: p[0].y + 0 })
    if (s[0].x !== 0 || s[0].y !== 0) out.push(star[0])
  } else out.push(star[0])
  for (let i = 1; i < n; i++) out.push(star[i])
  if (eb === 'fixed') {
    if (s[n - 1].x !== 0 || s[n - 1].y !== 0) out.push(star[n])
    out.push({ x: p[n].x + 0, y: p[n].y + 0 })
  } else out.push(star[n])
  const route = normalizeRoute(out)
  const refs: { from: number; index: number }[] = []
  for (const k of ks) {
    const h = horiz(k)
    const a = star[k]
    const b = star[k + 1]
    const lo = h ? Math.min(a.x, b.x) : Math.min(a.y, b.y)
    const hi = h ? Math.max(a.x, b.x) : Math.max(a.y, b.y)
    if (lo === hi) continue
    const idx = movedSegmentIndexIn(route, h, h ? a.y : a.x, lo, hi)
    if (idx >= 0) refs.push({ from: k, index: idx })
  }
  return { route, refs }
}

/**
 * First segment of `route` with the given orientation on line `coord` that
 * overlaps [lo, hi] by more than a point; -1 when none (same rule as
 * `movedSegmentIndex` in the canvas, kept here so the model has no canvas import).
 */
function movedSegmentIndexIn(route: readonly GridPoint[], horizontal: boolean, coord: number, lo: number, hi: number): number {
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i]
    const b = route[i + 1]
    if ((a.y === b.y) !== horizontal) continue
    if (horizontal ? a.y !== coord : a.x !== coord) continue
    const s = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y)
    const e = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y)
    if (Math.min(e, hi) - Math.max(s, lo) > 0) return i
  }
  return -1
}

/**
 * The combined move rule (PLAN 25.4). Moves the components and junctions in
 * `ids` by `d`, translates or re-routes pipes (rules 1 to 3) and shifts each
 * selected segment sideways by its across part of `d` (25.3), each segment at
 * most once. A refused move (`parseDrawing` fails, R-VALID) returns the input
 * `doc` and `segments` with `refused: true`. A move that changes nothing returns
 * the same `doc` and `segments`, not refused. Refs on unknown pipes or bad
 * indexes are ignored and dropped from a successful result. Remaps refs per 25.5.
 */
export function moveSelected(
  doc: SystemDescription,
  ids: readonly string[],
  segments: readonly SegmentRef[],
  d: GridPoint,
): MoveSelectedResult {
  const dx = d.x
  const dy = d.y
  const input = segments as SegmentRef[] // returned as is on refusal and no-ops
  if (dx === 0 && dy === 0) return { doc, segments: input, refused: false }
  const sel = new Set(ids)
  const moved = (id: string): boolean => sel.has(id)
  const byPipe = new Map<string, number[]>()
  for (const ref of segments) {
    const pipe = doc.pipes.find((q) => q.id === ref.pipeId)
    if (!pipe || !Number.isInteger(ref.index) || ref.index < 0 || ref.index + 1 >= pipe.route.length) continue
    const list = byPipe.get(ref.pipeId) ?? []
    if (!list.includes(ref.index)) list.push(ref.index)
    byPipe.set(ref.pipeId, list)
  }
  const components = doc.components.map((c) => (moved(c.id) ? { ...c, position: add(c.position, dx, dy) } : c))
  // R27 (70.5.1): a moved first or last segment whose end is on a junction carries the junction by
  // the sideways part of the move. A junction that is itself selected moves by `d` as usual.
  const nodeIds = new Set(doc.nodes.map((n) => n.id))
  const carried = new Map<string, GridPoint>()
  for (const [pipeId, ks] of byPipe) {
    const pipe = doc.pipes.find((q) => q.id === pipeId)
    if (!pipe || sel.has(pipeId)) continue
    const lastSeg = pipe.route.length - 2
    for (const k of ks) {
      const part = across(pipe.route[k].y === pipe.route[k + 1].y, dx, dy)
      for (const [on, end] of [
        [k === 0, pipe.a],
        [k === lastSeg, pipe.b],
      ] as const) {
        if (!on || !end || !nodeIds.has(end.id) || sel.has(end.id)) continue
        const was = carried.get(end.id) ?? { x: 0, y: 0 }
        // each axis of the gesture applies at most once per junction (never summed)
        carried.set(end.id, { x: part.x !== 0 ? part.x : was.x, y: part.y !== 0 ? part.y : was.y })
      }
    }
  }
  for (const [id, c] of [...carried]) if (c.x === 0 && c.y === 0) carried.delete(id)
  const deltaOf = (end: Pipe['a']): GridPoint => (end && carried.get(end.id)) || { x: dx, y: dy }
  const nodes = doc.nodes.map((n) => {
    const c = carried.get(n.id)
    if (c) return { ...n, position: add(n.position, c.x, c.y) }
    return moved(n.id) ? { ...n, position: add(n.position, dx, dy) } : n
  })
  const state = endState(doc, new Set([...sel, ...carried.keys()]))
  const remapped = new Map<string, SegmentRef>() // original (pipeId, index) -> remapped ref; absent = dropped
  const rkey = (pipeId: string, index: number): string => `${pipeId}\u0000${index}`
  let changed = components.some((c, i) => c !== doc.components[i]) || nodes.some((n, i) => n !== doc.nodes[i])
  const pipes = doc.pipes.map((pipe) => {
    const a = state(pipe.a, pipe.id)
    const b = state(pipe.b, pipe.id)
    const ks = byPipe.get(pipe.id) ?? []
    const noFixed = a !== 'fixed' && b !== 'fixed'
    let next: Pipe
    const own = sel.has(pipe.id)
    const da = own ? { x: dx, y: dy } : deltaOf(pipe.a)
    const db = own ? { x: dx, y: dy } : deltaOf(pipe.b)
    const carries = (pipe.a && carried.has(pipe.a.id)) || (pipe.b && carried.has(pipe.b.id))
    if (sel.has(pipe.id) || (noFixed && (a === 'moving' || b === 'moving') && !(carries && ks.length > 0))) {
      next = movePipe(pipe, a, b, sel.has(pipe.id), da.x, da.y, db) // (1)
      for (const k of ks) remapped.set(rkey(pipe.id, k), { pipeId: pipe.id, index: k })
    } else if (ks.length === 0) {
      next = movePipe(pipe, a, b, sel.has(pipe.id), da.x, da.y, db) // (2)
    } else {
      const r = levelPass(pipe, ks, a, b, dx, dy, da, db) // (3)
      next = { ...pipe, route: r.route }
      for (const m of r.refs) remapped.set(rkey(pipe.id, m.from), { pipeId: pipe.id, index: m.index })
    }
    if (next !== pipe && sameRoute(next.route, pipe.route)) return pipe
    if (next !== pipe) changed = true
    return next
  })
  if (!changed) return { doc, segments: input, refused: false }
  const out = settle({ ...doc, components, nodes, pipes })
  if (!reopens(out)) return { doc, segments: input, refused: true }
  // emit in selection insertion order (25.1): unique, dropping collapsed or invalid refs
  const seen = new Set<string>()
  const refs: SegmentRef[] = []
  for (const ref of segments) {
    const r = remapped.get(rkey(ref.pipeId, ref.index))
    if (!r) continue
    const route = pipes.find((q) => q.id === r.pipeId)?.route
    const key = rkey(r.pipeId, r.index)
    if (!route || r.index + 1 >= route.length || seen.has(key)) continue
    seen.add(key)
    refs.push(r)
  }
  return { doc: out, segments: refs, refused: false }
}
