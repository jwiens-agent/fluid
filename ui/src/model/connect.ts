/**
 * Geometric connections (PLAN 70.3, SPEC R30). Pure.
 *
 * A pipe or duct end is connected to a connector exactly when the end and the
 * connector are on the same grid point. `connectByGeometry` derives every
 * `a`/`b` reference from the routes and the positions, so the saved file and
 * the engine's input keep the same meaning (L76). It only looks at route
 * ends: a connector touching the middle of a route is not a connection.
 *
 * An end whose grid point holds exactly one matching connector or junction
 * refers to it. An end with none is open. Rule B: an end on a point shared by
 * several matching targets keeps its stored reference when that reference names
 * one of them (so older drawings with stacked connectors keep their
 * connections, R30.5); with no such reference it is open (AC4).
 */
import { portAnchor } from './geometry'
import { portsOf } from './kinds'
import type { Connectors, GridPoint, Pipe, PipeEnd, PortName, SystemDescription } from './schema'

type Target = { id: string; port?: PortName }

const key = (x: number, y: number): string => `${x},${y}`

function add(map: Map<string, Target[]>, x: number, y: number, t: Target): void {
  const k = key(x, y)
  const list = map.get(k)
  if (list) list.push(t)
  else map.set(k, [t])
}

const sameEnd = (a: PipeEnd | undefined, b: Target | undefined): boolean =>
  a === undefined || b === undefined ? a === b : a.id === b.id && a.port === b.port

/** The pipes of one network with every end derived; the same array when nothing changes. */
function derive(pipes: Pipe[], at: Map<string, Target[]>): Pipe[] {
  // One target: it. Several: the end's stored reference breaks the tie when it
  // names one of them (rule B, R30.5); otherwise the end is open (AC4).
  const find = (p: { x: number; y: number }, stored: PipeEnd | undefined): Target | undefined => {
    const list = at.get(key(p.x, p.y))
    if (list === undefined) return undefined
    if (list.length === 1) return list[0]
    if (stored === undefined) return undefined
    return list.find((t) => sameEnd(stored, t))
  }
  let changed = false
  const out = pipes.map((pipe) => {
    const first = pipe.route[0]
    const last = pipe.route[pipe.route.length - 1]
    const a = find(first, pipe.a)
    const b = find(last, pipe.b)
    if (sameEnd(pipe.a, a) && sameEnd(pipe.b, b)) return pipe
    changed = true
    const next: Record<string, unknown> = { id: pipe.id }
    if (pipe.name !== undefined) next.name = pipe.name
    if (pipe.color !== undefined) next.color = pipe.color
    if (a !== undefined) next.a = a.port === undefined ? { id: a.id } : { id: a.id, port: a.port }
    if (b !== undefined) next.b = b.port === undefined ? { id: b.id } : { id: b.id, port: b.port }
    next.route = pipe.route
    return next as unknown as Pipe
  })
  return changed ? out : pipes
}

/**
 * How many matching targets (connectors plus junctions) sit on grid point `g`
 * in a view's objects. `domain` is the connector family of the view. The pipe
 * tool uses this to leave an end open on a stacked point (two or more), the
 * same count `connectByGeometry` makes (rule B, L90).
 */
export function targetCountAt(
  components: readonly { id: string; type: string; position?: GridPoint; connectors?: Connectors }[],
  nodes: readonly { position: GridPoint }[],
  domain: 'water' | 'airside',
  g: GridPoint,
): number {
  let n = 0
  for (const { position, ...rest } of components) {
    if (position === undefined) continue
    const c = { ...rest, position }
    for (const port of portsOf(c as Parameters<typeof portsOf>[0], domain)) {
      const p = portAnchor(c, port)
      if (p.x === g.x && p.y === g.y) n++
    }
  }
  for (const j of nodes) if (j.position.x === g.x && j.position.y === g.y) n++
  return n
}

/**
 * Derive the `a`/`b` of every pipe and duct from geometry. Idempotent. Returns
 * `doc` itself when nothing changes. Which objects carry water or air
 * connectors comes from the kind registry (`portsOf`, R26.1), so a new kind
 * needs no edit here.
 */
export function connectByGeometry(doc: SystemDescription): SystemDescription {
  const water = new Map<string, Target[]>()
  const air = new Map<string, Target[]>()
  for (const c of doc.components) {
    // A coil with no `position` is not in the Water view: it has no water connectors there.
    const { position, connectors } = c
    if (position !== undefined) {
      for (const port of portsOf(c, 'water')) {
        const p = portAnchor({ position, connectors }, port)
        add(water, p.x, p.y, { id: c.id, port })
      }
    }
    // A component with air connectors keeps them in its `airside` block.
    const airPorts = portsOf(c, 'airside')
    const block = (c as { airside?: { position: GridPoint; connectors?: Connectors } }).airside
    if (airPorts.length > 0 && block !== undefined) {
      for (const port of airPorts) {
        const p = portAnchor({ position: block.position, connectors: block.connectors }, port)
        add(air, p.x, p.y, { id: c.id, port })
      }
    }
  }
  for (const n of doc.nodes) add(water, n.position.x, n.position.y, { id: n.id })
  for (const r of doc.rooms ?? []) {
    for (const port of portsOf({ type: 'room' }, 'airside')) {
      const p = portAnchor(r, port)
      add(air, p.x, p.y, { id: r.id, port })
    }
  }
  for (const n of doc.duct_nodes ?? []) add(air, n.position.x, n.position.y, { id: n.id })

  const pipes = derive(doc.pipes, water)
  const ducts = doc.ducts === undefined ? undefined : derive(doc.ducts, air)
  if (pipes === doc.pipes && ducts === doc.ducts) return doc
  return { ...doc, pipes, ...(ducts !== undefined ? { ducts } : {}) }
}
