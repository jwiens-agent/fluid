/**
 * The lens (PLAN 60.1, SPEC R20): the drawing has two views, Water and
 * Airside, over one document. Every editing function in `model/` works on a
 * three-array "view document" (`components`, `nodes`, `pipes`); the lens turns
 * the full document into that shape and writes an edited view document back.
 *
 *  - Water view: every component with a `position`, and the document's own
 *    `nodes` and `pipes`.
 *  - Airside view: rooms (as `type: 'room'`) followed by every Air side coil
 *    with an `airside`, `duct_nodes` as `nodes` and `ducts` as `pipes`.
 *
 * A coil that a view could show but that has no placement there is "unplaced"
 * (R25.4, 70.1.4): `unplacedCoils` lists it for the "Coils (n)" tab, and an
 * edit written back through the lens never touches it.
 *
 * Pure. No imports from `ops.ts` (which imports the lens helpers).
 */
import type {
  AirsidePlacement,
  Color,
  CoilComponent,
  Component,
  Connectors,
  GridPoint,
  Junction,
  Pipe,
  Room,
  SystemDescription,
} from './schema'

export type View = 'water' | 'airside'

/** A room as a view component: the room's fields plus `type: 'room'`. */
export type RoomComponent = Room & { type: 'room' }

/** A component with a place in the shown view: every component of a view document has one. */
export type Placed<C> = C & { position: GridPoint }

export type ViewComponent = Component | RoomComponent

export interface ViewDoc {
  version: 4
  components: ViewComponent[]
  nodes: Junction[]
  pipes: Pipe[]
}

interface Cached {
  water?: ViewDoc
  airside?: ViewDoc
  unplacedWater?: CoilComponent[]
  unplacedAirside?: CoilComponent[]
}

const cache = new WeakMap<SystemDescription, Cached>()
/** View object → the document object it was made from (to give back the same reference when unchanged). */
const origin = new WeakMap<object, object>()

const rooms = (d: SystemDescription): Room[] => d.rooms ?? []
const ductNodes = (d: SystemDescription): Junction[] => d.duct_nodes ?? []
const ducts = (d: SystemDescription): Pipe[] => d.ducts ?? []

function roomComponent(r: Room): RoomComponent {
  const out: Record<string, unknown> = { id: r.id, type: 'room' }
  if (r.name !== undefined) out.name = r.name
  if (r.color !== undefined) out.color = r.color
  if (r.connectors !== undefined) out.connectors = r.connectors
  out.position = r.position
  out.parameters = r.parameters
  const c = out as unknown as RoomComponent
  origin.set(c, r)
  return c
}

/** An Air side coil: the only coils the Airside view shows (R25.2, 70.1.3). */
function isAirSideCoil(c: Component): c is CoilComponent {
  return c.type === 'coil' && (c.parameters as { coil_type?: string }).coil_type === 'air_side'
}

type AirsidePlacedCoil = CoilComponent & { airside: AirsidePlacement }

const isPlacedInWater = (c: Component): c is Placed<Component> => c.position !== undefined
const isPlacedInAirside = (c: Component): c is AirsidePlacedCoil => isAirSideCoil(c) && c.airside !== undefined

function airsideCoil(c: AirsidePlacedCoil): Placed<CoilComponent> {
  const out: Record<string, unknown> = { id: c.id, type: 'coil' }
  if (c.name !== undefined) out.name = c.name
  if (c.color !== undefined) out.color = c.color
  if (c.airside.connectors !== undefined) out.connectors = c.airside.connectors
  out.position = c.airside.position
  out.airside = c.airside
  out.parameters = c.parameters
  const v = out as unknown as Placed<CoilComponent>
  origin.set(v, c)
  return v
}

function cachedFor(doc: SystemDescription): Cached {
  let entry = cache.get(doc)
  if (!entry) {
    entry = {}
    cache.set(doc, entry)
  }
  return entry
}

/** The view of `doc`. Memoized per (doc, view): the same inputs give the same object. */
export function viewDoc(doc: SystemDescription, view: View): ViewDoc {
  const entry = cachedFor(doc)
  const hit = entry[view]
  if (hit) return hit
  let out: ViewDoc
  if (view === 'water') {
    // The document itself while every component is placed (a view document is a subset of it);
    // otherwise the same document without the coils that have no Water position.
    const placed = doc.components.filter(isPlacedInWater)
    out = placed.length === doc.components.length ? (doc as ViewDoc) : { ...doc, components: placed }
  } else {
    out = {
      version: 4,
      components: [...rooms(doc).map(roomComponent), ...doc.components.filter(isPlacedInAirside).map(airsideCoil)],
      nodes: ductNodes(doc),
      pipes: ducts(doc),
    }
  }
  entry[view] = out
  return out
}

/**
 * The coils not placed in `view`, in document order (70.1.4). Water: every coil without a `position`.
 * Airside: every Air side coil without an `airside`; a Direct load coil is never listed there (R25.2).
 * Memoized per (doc, view), so it is safe as a store selector.
 */
export function unplacedCoils(doc: SystemDescription, view: View): CoilComponent[] {
  const entry = cachedFor(doc)
  if (view === 'water') {
    return (entry.unplacedWater ??= doc.components.filter(
      (c): c is CoilComponent => c.type === 'coil' && !isPlacedInWater(c),
    ))
  }
  return (entry.unplacedAirside ??= doc.components.filter(
    (c): c is CoilComponent => isAirSideCoil(c) && !isPlacedInAirside(c),
  ))
}

/** Deep equality of plain JSON values; object key order does not matter. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const ka = Object.keys(x).filter((k) => x[k] !== undefined)
  const kb = Object.keys(y).filter((k) => y[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => sameJson(x[k], y[k]))
}

/** `orig` itself when `edited` holds the same elements in the same order. */
function same<T>(edited: T[], orig: T[]): T[] {
  return sameArray(edited, orig) ? orig : edited
}

function sameArray<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

function connectorsOf(c: { connectors?: Connectors }): Connectors | undefined {
  return c.connectors
}

/** A coil rebuilt from its Airside view object: name, colour, parameters, and the Airside placement. */
function coilFromAirside(orig: AirsidePlacedCoil, e: ViewComponent): CoilComponent {
  const edited = e as Placed<CoilComponent>
  const position: GridPoint = edited.position
  const connectors = connectorsOf(edited)
  if (
    edited.name === orig.name &&
    edited.color === orig.color &&
    sameJson(edited.parameters, orig.parameters) &&
    sameJson(position, orig.airside.position) &&
    sameJson(connectors, orig.airside.connectors)
  ) {
    return orig
  }
  const out: Record<string, unknown> = { id: orig.id, type: 'coil' }
  if (edited.name !== undefined) out.name = edited.name
  if (edited.color !== undefined) out.color = edited.color as Color
  if (orig.connectors !== undefined) out.connectors = orig.connectors
  if (orig.position !== undefined) out.position = orig.position
  const air: Record<string, unknown> = { position }
  if (connectors !== undefined) air.connectors = connectors
  // A coil switched to Direct load in this view loses its `airside` (L74).
  if ((edited.parameters as { coil_type?: string }).coil_type !== 'direct_load') out.airside = air
  out.parameters = edited.parameters
  return out as unknown as CoilComponent
}

function roomFrom(e: RoomComponent): Room {
  const o = origin.get(e) as Room | undefined
  const out: Record<string, unknown> = { id: e.id }
  if (e.name !== undefined) out.name = e.name
  if (e.color !== undefined) out.color = e.color
  if (e.connectors !== undefined) out.connectors = e.connectors
  out.position = e.position
  out.parameters = e.parameters
  if (o && o === e) return o
  if (o && sameJson(o, out)) return o
  return out as unknown as Room
}

/**
 * The document's components after a Water view edit. A coil with no Water position is not in `edited`:
 * it stays as it is, at its place in the array. Components this edit added come last.
 */
function componentsFromWater(doc: SystemDescription, edited: ViewDoc): Component[] {
  const shown = edited.components as Component[]
  if (doc.components.every(isPlacedInWater)) return same(shown, doc.components)
  const byId = new Map(shown.map((c) => [c.id, c]))
  const out: Component[] = []
  for (const c of doc.components) {
    const e = isPlacedInWater(c) ? byId.get(c.id) : c
    if (e) out.push(e)
    byId.delete(c.id)
  }
  out.push(...byId.values())
  return same(out, doc.components)
}

const endsOn = (p: Pipe, gone: ReadonlySet<string>): boolean =>
  (p.a !== undefined && gone.has(p.a.id)) || (p.b !== undefined && gone.has(p.b.id))

/**
 * Write the edited view document back. Returns `doc` itself when nothing
 * changed. A coil missing from `edited` is deleted everywhere, with every
 * pipe and duct that ends on it (R20.3); a coil that is not placed in `view`
 * was never in it and is kept.
 */
export function applyViewDoc(doc: SystemDescription, view: View, edited: ViewDoc): SystemDescription {
  let components: Component[]
  let roomList: Room[] = rooms(doc)
  if (view === 'water') {
    components = componentsFromWater(doc, edited)
  } else {
    const byId = new Map<string, ViewComponent>()
    const nextRooms: Room[] = []
    for (const e of edited.components) {
      if (e.type === 'room') nextRooms.push(roomFrom(e))
      else if (e.type === 'coil') byId.set(e.id, e)
    }
    roomList = sameArray(nextRooms, roomList) ? roomList : nextRooms
    const out: Component[] = []
    for (const c of doc.components) {
      if (c.type !== 'coil') {
        out.push(c)
        continue
      }
      // A Direct load coil is not in the Airside view: it stays as it is (R25.2). Neither is an Air side coil without `airside` (70.1.3).
      if (!isPlacedInAirside(c)) {
        out.push(c)
        continue
      }
      const e = byId.get(c.id)
      if (e) out.push(coilFromAirside(c, e))
      byId.delete(c.id)
    }
    // A coil switched to Direct load in this view stays in the drawing; the view no longer shows it.
    // A coil added in this view gets no Water `position`: it waits in the Water tab (70.1.5).
    for (const e of byId.values()) {
      const ec = e as Placed<CoilComponent>
      const a: Record<string, unknown> = { position: ec.position }
      if (ec.connectors !== undefined) a.connectors = ec.connectors
      const o: Record<string, unknown> = { id: ec.id, type: 'coil' }
      if (ec.name !== undefined) o.name = ec.name
      if (ec.color !== undefined) o.color = ec.color
      o.airside = a
      o.parameters = ec.parameters
      out.push(o as unknown as CoilComponent)
    }
    components = sameArray(out, doc.components) ? doc.components : out
  }

  const keptCoils = new Set(components.filter((c) => c.type === 'coil').map((c) => c.id))
  const gone = new Set(doc.components.filter((c) => c.type === 'coil' && !keptCoils.has(c.id)).map((c) => c.id))

  let pipes = view === 'water' ? same(edited.pipes, doc.pipes) : doc.pipes
  let ductList = view === 'airside' ? same(edited.pipes, ducts(doc)) : ducts(doc)
  if (gone.size > 0) {
    const p = pipes.filter((x) => !endsOn(x, gone))
    if (p.length !== pipes.length) pipes = p
    const d = ductList.filter((x) => !endsOn(x, gone))
    if (d.length !== ductList.length) ductList = d
  }
  const nodes = view === 'water' ? same(edited.nodes, doc.nodes) : doc.nodes
  const nextDuctNodes = view === 'airside' ? same(edited.nodes, ductNodes(doc)) : ductNodes(doc)

  if (
    components === doc.components &&
    roomList === rooms(doc) &&
    nodes === doc.nodes &&
    pipes === doc.pipes &&
    nextDuctNodes === ductNodes(doc) &&
    ductList === ducts(doc)
  ) {
    return doc
  }
  return {
    ...doc,
    version: doc.version,
    components,
    nodes,
    pipes,
    rooms: roomList,
    duct_nodes: nextDuctNodes,
    ducts: ductList,
  }
}

/**
 * Which view shows object `id`, on the canvas or in its "Coils (n)" tab: `'both'` for an Air side
 * coil, `'water'` for a Direct load coil (R25.2), `null` for an unknown id.
 */
export function viewOf(doc: SystemDescription, id: string): View | 'both' | null {
  const c = doc.components.find((x) => x.id === id)
  if (c) return isAirSideCoil(c) ? 'both' : 'water'
  if (doc.nodes.some((n) => n.id === id) || doc.pipes.some((p) => p.id === id)) return 'water'
  if (
    rooms(doc).some((r) => r.id === id) ||
    ductNodes(doc).some((n) => n.id === id) ||
    ducts(doc).some((d) => d.id === id)
  ) {
    return 'airside'
  }
  return null
}
