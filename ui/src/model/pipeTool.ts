/**
 * The pipe tool (PLAN 16.6 and 16.7, SPEC R5). Pure: it works on grid points
 * and a v2 document, and returns the new draft and, when a click or Esc
 * finishes a pipe, the new document. No React, no store, no DOM.
 *
 * Every committed route is normalized (G2), starts and ends on the anchors of
 * its connected ends (G3), and the whole document change is one commit: the
 * drawn pipe, any new junctions and any split pipes come back together.
 */
import { targetCountAt } from './connect'
import { idKind, reopens, takenIds } from './lens'
import { componentBox, locateOnRoute, normalize, pointInRect, portAnchor } from './geometry'
import type { RouteLocation } from './geometry'
import { nextId } from './ids'
import type { GridPoint, Pipe, PipeEnd, PortName, SystemDescription } from './schema'
import type { View, ViewDoc } from './views'

/** What a grid point is, for the purposes of the pipe tool (PLAN 16.6). */
export type Target =
  | { kind: 'port'; point: GridPoint; id: string; port: PortName }
  | { kind: 'junction'; point: GridPoint; id: string }
  | { kind: 'pipe'; point: GridPoint; pipeId: string; location: RouteLocation }
  | { kind: 'empty'; point: GridPoint }
  /** Two or more connectors or junctions on one point: the end is committed open (rule B, L90). */
  | { kind: 'stacked'; point: GridPoint }

/** A point the tool refuses, with the sentence to show. */
export interface Refused {
  kind: 'refused'
  notice: string
}

/** A pipe being drawn. `points[0]` is the start point; each further point is a committed bend. */
export interface PipeDraft {
  start: Target
  points: GridPoint[]
}

/** The result of a click or Esc. `tool: 'select'` asks the store to switch tools. */
export interface PipeToolResult {
  draft: PipeDraft | null
  doc?: SystemDescription
  notice?: string
  tool?: 'select'
}

export const NOTICE_BODY = 'Click a connector, a junction, a pipe or empty grid'
export const NOTICE_SELF = 'A pipe cannot connect an object to itself'
export const NOTICE_LAST_POINT = 'The pipe already ends here. Click somewhere else'
export const NOTICE_DOUBLE_BACK = 'A pipe cannot double back along itself'
export const NOTICE_DIRECT_LOAD = 'A Direct load coil has no air connectors'
export const NOTICE_OUT_OF_RANGE = 'This pipe would go outside the drawing area'

/** Schema limit for a grid coordinate (SCHEMA 1.7). */
const LIMIT = 1_000_000
const inRange = (g: GridPoint): boolean =>
  Number.isInteger(g.x) && Number.isInteger(g.y) && Math.abs(g.x) <= LIMIT && Math.abs(g.y) <= LIMIT

const same = (p: GridPoint, q: GridPoint): boolean => p.x === q.x && p.y === q.y
const pt = (p: GridPoint): GridPoint => ({ x: p.x + 0, y: p.y + 0 })

function endMatchesPort(end: PipeEnd | undefined, id: string, port: PortName): boolean {
  return end !== undefined && end.id === id && end.port === port
}

/** The view the lens is showing (the Airside lens uses duct ids), for callers that are not given one. */
const lensView = (): View => (idKind('pipe') === 'duct' ? 'airside' : 'water')

/** A Direct load coil has no air ports, so in the Airside view nothing connects to it (PLAN 60.2, R20.5). */
const isDirectLoadCoil = (c: ViewDoc['components'][number]): boolean =>
  c.type === 'coil' && (c.parameters as { coil_type?: string }).coil_type !== 'air_side'

/**
 * Classify grid point `g`. A point with two or more connectors or junctions is
 * `stacked` (the end gets no reference). Otherwise first match wins: a free component port, a
 * junction, a point on an existing pipe (interior, bend or open end), empty
 * grid. An occupied port and a component body are refused.
 */
export function classify(
  doc: Pick<ViewDoc, 'components' | 'nodes' | 'pipes'>,
  g: GridPoint,
  view: View = lensView(),
): Target | Refused {
  const point = pt(g)
  if (targetCountAt(doc.components, doc.nodes, view === 'airside' ? 'airside' : 'water', point) >= 2) {
    return { kind: 'stacked', point }
  }
  for (const c of doc.components) {
    for (const port of ['in', 'out'] as const) {
      if (!same(portAnchor(c, port), point)) continue
      if (view === 'airside' && isDirectLoadCoil(c)) return { kind: 'refused', notice: NOTICE_DIRECT_LOAD }
      const taken = doc.pipes.some((p) => endMatchesPort(p.a, c.id, port) || endMatchesPort(p.b, c.id, port))
      if (taken) return { kind: 'refused', notice: `Connector ${c.id} ${port} already has a pipe` }
      return { kind: 'port', point, id: c.id, port }
    }
  }
  for (const n of doc.nodes) {
    if (same(n.position, point)) return { kind: 'junction', point, id: n.id }
  }
  for (const p of doc.pipes) {
    const location = locateOnRoute(p.route, point)
    if (location) return { kind: 'pipe', point, pipeId: p.id, location }
  }
  if (doc.components.some((c) => pointInRect(componentBox(c), point))) {
    return { kind: 'refused', notice: NOTICE_BODY }
  }
  return { kind: 'empty', point }
}

/**
 * The points to add after the draft's last point to reach `pointer`: the
 * pointer alone when it is in line with the last point, otherwise a corner and
 * the pointer (an L). The L goes horizontal first, unless the draft's last
 * segment is horizontal, then vertical first so the corner is a real bend.
 * Empty when the pointer is the last point.
 */
export function previewRoute(draft: PipeDraft, pointer: GridPoint): GridPoint[] {
  const last = draft.points[draft.points.length - 1]
  const to = pt(pointer)
  if (same(last, to)) return []
  if (last.x === to.x || last.y === to.y) return [to]
  const prev = draft.points.length >= 2 ? draft.points[draft.points.length - 2] : null
  const lastHorizontal = prev !== null && prev.y === last.y
  const corner = lastHorizontal ? { x: last.x, y: to.y } : { x: to.x, y: last.y }
  return [pt(corner), to]
}

/** True when the first new segment runs back along the draft's last segment. */
function doublesBack(draft: PipeDraft, added: GridPoint[]): boolean {
  if (draft.points.length < 2 || added.length === 0) return false
  const a = draft.points[draft.points.length - 2]
  const b = draft.points[draft.points.length - 1]
  const c = added[0]
  if (a.y === b.y && b.y === c.y) return Math.sign(b.x - a.x) !== Math.sign(c.x - b.x)
  if (a.x === b.x && b.x === c.x) return Math.sign(b.y - a.y) !== Math.sign(c.y - b.y)
  return false
}

function targetObjectId(t: Target): string | null {
  return t.kind === 'port' || t.kind === 'junction' ? t.id : null
}

/** Pipe fields in canonical key order. */
function makePipe(
  id: string,
  a: PipeEnd | undefined,
  b: PipeEnd | undefined,
  route: readonly GridPoint[],
  src?: Pick<Pipe, 'name' | 'color'>,
): Pipe {
  const out: Record<string, unknown> = { id }
  if (src?.name !== undefined) out.name = src.name
  if (src?.color !== undefined) out.color = src.color
  if (a) out.a = { ...a }
  if (b) out.b = { ...b }
  out.route = route.map(pt)
  return out as unknown as Pipe
}

function usedIds(doc: SystemDescription): string[] {
  return takenIds(doc)
}

/**
 * Turn a landing target into a pipe end, mutating `doc` (a private clone):
 * a pipe target gets a new junction and a split (16.7). Ids are allocated in
 * the order junction, then split pipe. Returns null when the pipe is gone.
 */
function attach(doc: SystemDescription, t: Target): PipeEnd | undefined | null {
  if (t.kind === 'empty' || t.kind === 'stacked') return undefined
  if (t.kind === 'port') return { id: t.id, port: t.port }
  if (t.kind === 'junction') return { id: t.id }
  // The start landing may have split the pipe: use whichever pipe now holds the point.
  let at = doc.pipes.findIndex((p) => p.id === t.pipeId && locateOnRoute(p.route, t.point) !== null)
  if (at < 0) at = doc.pipes.findIndex((p) => locateOnRoute(p.route, t.point) !== null)
  if (at < 0) return null
  const pipe = doc.pipes[at]
  const loc = locateOnRoute(pipe.route, t.point)!

  if (loc.kind === 'end') {
    // Only an open end can be landed on (a connected end sits on a port or junction).
    const openA = loc.index === 0 && pipe.a === undefined
    const openB = loc.index !== 0 && pipe.b === undefined
    if (!openA && !openB) return null
    const j: PipeEnd = { id: nextId(idKind('junction'), usedIds(doc)) }
    doc.nodes.push({ id: j.id, position: pt(t.point) })
    doc.pipes[at] = makePipe(pipe.id, openA ? j : pipe.a, openB ? j : pipe.b, pipe.route, pipe)
    return j
  }

  const j: PipeEnd = { id: nextId(idKind('junction'), usedIds(doc)) }
  doc.nodes.push({ id: j.id, position: pt(t.point) })
  const k = loc.index
  const bend = loc.kind === 'bend'
  const route1 = bend ? pipe.route.slice(0, k + 1) : [...pipe.route.slice(0, k + 1), t.point]
  const route2 = bend ? pipe.route.slice(k) : [t.point, ...pipe.route.slice(k + 1)]
  const pid = nextId(idKind('pipe'), usedIds(doc))
  doc.pipes[at] = makePipe(pipe.id, pipe.a, j, route1, pipe)
  doc.pipes.splice(at + 1, 0, makePipe(pid, j, pipe.b, route2, { color: pipe.color }))
  return j
}

/**
 * The start end as the document stands now (L90). The target cached in the
 * draft was classified at the first click; the document may have changed since
 * (the tool stays active while a selection is nudged). So the start point is
 * classified again, as if clicked at this moment. A point the tool now refuses
 * (a component body, a single occupied port) leaves `a` open: `settle` then
 * derives it from geometry. The finish is never refused for this.
 */
function startNow(doc: SystemDescription, draft: PipeDraft): Target {
  const t = classify(doc, draft.points[0])
  return t.kind === 'refused' ? { kind: 'empty', point: pt(draft.points[0]) } : t
}

/** Commit the finished pipe. `end` is the landing target, or null to leave `b` open (Esc). */
function finish(doc: SystemDescription, draft: PipeDraft, added: GridPoint[], end: Target | null): SystemDescription | null {
  const next = structuredClone(doc)
  const a = attach(next, startNow(doc, draft))
  if (a === null) return null
  const b = end ? attach(next, end) : undefined
  if (b === null) return null
  const route = normalize([...draft.points, ...added])
  next.pipes.push(makePipe(nextId(idKind('pipe'), usedIds(next)), a, b, route))
  return next
}

/**
 * A click at grid point `g`. With no draft it starts one (nothing is
 * committed). With a draft it adds a bend on empty grid, or finishes on a
 * port, junction or pipe. Refusals return the draft unchanged and a notice.
 */
export function click(doc: SystemDescription, draft: PipeDraft | null, g: GridPoint): PipeToolResult {
  if (!inRange(g)) return { draft, notice: NOTICE_OUT_OF_RANGE }
  const target = classify(doc, g)
  if (target.kind === 'refused') return { draft, notice: target.notice }

  if (draft === null) return { draft: { start: target, points: [target.point] } }

  const last = draft.points[draft.points.length - 1]
  if (same(last, target.point)) return { draft, notice: NOTICE_LAST_POINT }
  const added = previewRoute(draft, target.point)
  if (doublesBack(draft, added)) return { draft, notice: NOTICE_DOUBLE_BACK }

  if (target.kind === 'empty') {
    return { draft: { start: draft.start, points: normalize([...draft.points, ...added]) } }
  }

  const startId = targetObjectId(startNow(doc, draft))
  const endId = targetObjectId(target)
  if ((startId !== null && startId === endId) || same(draft.points[0], target.point)) {
    return { draft, notice: NOTICE_SELF }
  }
  const doc2 = finish(doc, draft, added, target)
  if (!doc2) return { draft, notice: NOTICE_BODY }
  if (!reopens(doc2)) return { draft, notice: NOTICE_OUT_OF_RANGE }
  return { draft: null, doc: doc2 }
}

/**
 * Esc. A draft with at least one segment finishes with `b` open; a draft with
 * none is discarded; with no draft the tool turns off (`tool: 'select'`).
 */
export function escape(doc: SystemDescription, draft: PipeDraft | null): PipeToolResult {
  if (draft === null) return { draft: null, tool: 'select' }
  if (draft.points.length < 2) return { draft: null }
  const doc2 = finish(doc, draft, [], null)
  if (!doc2) return { draft: null, notice: NOTICE_BODY }
  if (!reopens(doc2)) return { draft, notice: NOTICE_OUT_OF_RANGE }
  return { draft: null, doc: doc2 }
}
