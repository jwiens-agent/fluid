/**
 * Pure document operations (PLAN 16.2, task P2-T6). Each takes a v2 document
 * and returns a new one, never mutating the input. When nothing changes the
 * SAME document reference is returned, so the store can treat
 * `next === doc` as "no history entry".
 *
 * Key order is fixed (PLAN 16.15) so save → open gives the same JSON string:
 *   component `id, type, name, color, connectors, position, airside, parameters`
 *             (`connectors` is `sides, switched`; omitted for the default layout;
 *             `airside` is on coils only: `position, connectors`)
 *   junction  `id, name, position`
 *   pipe      `id, name, color, a, b, route`
 * Optional keys are omitted, never set to undefined or null.
 */
import { canonicalConnectors, DEFAULT_LAYOUT, layoutOf, type Layout } from './connectors'
import { defaultAirSideParameters, defaultDirectLoadParameters } from './defaults'
import { nextId } from './ids'
import { isCoil, isCoilOfType, isKindId, isRoom, kindOf, portsOf, type KindId } from './kinds'
import { idKind, reopens, takenIds, withLens } from './lens'
import type {
  AirflowMode,
  AirSideParameters,
  AirsidePlacement,
  CoilComponent,
  CoilType,
  RoomParameters,
  DirectLoadParameters,
  Color,
  CoilParameters,
  Component,
  ComponentType,
  Connectors,
  GridPoint,
  Junction,
  Pipe,
  PipeEnd,
  SourceParameters,
  SystemDescription,
} from './schema'
import { applyViewDoc, unplacedCoils, viewDoc, type View, type ViewDoc } from './views'

/** Longest accepted name (schema limit). */
export const MAX_NAME_LENGTH = 64

const COLOR_RE = /^#[0-9a-f]{6}$/

/** A partial edit of a component's parameters. */
export type ParameterPatch = Partial<SourceParameters> &
  Partial<DirectLoadParameters> &
  Partial<Pick<AirSideParameters, 'leaving_air_temp_f' | 'configuration' | 'r_nominal' | 'n_w' | 'n_a'>> &
  Partial<RoomParameters>

/** `+ 0` turns -0 into 0. */
const nz = (v: number): number => v + 0

export function gridPoint(p: GridPoint): GridPoint {
  return { x: nz(p.x), y: nz(p.y) }
}

function copyEnd(e: PipeEnd): PipeEnd {
  return e.port === undefined ? { id: e.id } : { id: e.id, port: e.port }
}

/** Build a component with the canonical key order. `parameters` is deep-copied. */
export function makeComponent(src: {
  id: string
  type: ComponentType
  name?: string
  color?: Color
  connectors?: Connectors
  /** Absent only on a coil that is not placed in the Water view (L73). */
  position?: GridPoint
  /** Coils only. Absent: not placed in the Airside view. */
  airside?: AirsidePlacement
  parameters: SourceParameters | CoilParameters
}): Component {
  const out: Record<string, unknown> = { id: src.id, type: src.type }
  if (src.name !== undefined) out.name = src.name
  if (src.color !== undefined) out.color = src.color
  if (src.connectors !== undefined) {
    // Key order inside: sides, switched.
    const k: Record<string, unknown> = { sides: src.connectors.sides }
    if (src.connectors.switched !== undefined) k.switched = src.connectors.switched
    out.connectors = k
  }
  if (src.position !== undefined) out.position = gridPoint(src.position)
  // `airside` is copied when present and never invented here: a coil without it stays unplaced
  // in the Airside view when edited (R25.4, 70.1.3). A Direct load coil never carries it (L74, R25.2).
  if (isCoil(src) && 'coil_type' in src.parameters && src.parameters.coil_type === 'air_side' && src.airside) {
    const a: Record<string, unknown> = { position: gridPoint(src.airside.position) }
    if (src.airside.connectors !== undefined) {
      const k: Record<string, unknown> = {
        sides: src.airside.connectors.sides,
      }
      if (src.airside.connectors.switched !== undefined) k.switched = src.airside.connectors.switched
      a.connectors = k
    }
    out.airside = a
  }
  out.parameters = { ...src.parameters }
  return out as unknown as Component
}

/** Build a junction with the canonical key order. */
export function makeJunction(src: { id: string; name?: string; position: GridPoint }): Junction {
  const out: Junction = { id: src.id, position: gridPoint(src.position) }
  if (src.name === undefined) return out
  return { id: src.id, name: src.name, position: out.position }
}

/** Build a pipe with the canonical key order. Route and ends are copied. */
export function makePipe(src: {
  id: string
  name?: string
  color?: Color
  a?: PipeEnd
  b?: PipeEnd
  route: readonly GridPoint[]
}): Pipe {
  const out: Record<string, unknown> = { id: src.id }
  if (src.name !== undefined) out.name = src.name
  if (src.color !== undefined) out.color = src.color
  if (src.a !== undefined) out.a = copyEnd(src.a)
  if (src.b !== undefined) out.b = copyEnd(src.b)
  out.route = src.route.map(gridPoint)
  return out as unknown as Pipe
}

/** Every id in use, for `nextId`: the whole document's while the store's lens is on (L22). */
function usedIds(doc: SystemDescription): string[] {
  return takenIds(doc)
}

/** Every id in use, for `nextId`. */
export function allIds(doc: SystemDescription): string[] {
  return usedIds(doc)
}

function withDoc(
  doc: SystemDescription,
  parts: Partial<Pick<SystemDescription, 'components' | 'nodes' | 'pipes'>>,
): SystemDescription {
  // `...doc` keeps the Airside arrays (rooms, duct_nodes, ducts) untouched.
  return {
    ...doc,
    version: doc.version,
    components: parts.components ?? doc.components,
    nodes: parts.nodes ?? doc.nodes,
    pipes: parts.pipes ?? doc.pipes,
  }
}

/**
 * Add a component (default parameters, no name) or a junction centred on the
 * grid point `at`. The id is the next free one for its prefix. Returns null
 * (nothing added) when the result would not pass `parseDrawing`, for example
 * a position outside ±1,000,000. A component gets `layout` (default
 * `DEFAULT_LAYOUT`, stored as no `connectors` key); a junction ignores it.
 */
export function addObject(
  doc: SystemDescription,
  object: KindId | 'junction',
  at: GridPoint,
  layout: Layout = DEFAULT_LAYOUT,
): { doc: SystemDescription; id: string } | null {
  let id: string
  let next: SystemDescription
  if (object === 'junction') {
    id = nextId(idKind('junction'), usedIds(doc))
    next = withDoc(doc, {
      nodes: [...doc.nodes, makeJunction({ id, position: at })],
    })
  } else {
    if (!isKindId(object)) return null // not a component kind (defensive: the type forbids it)
    id = nextId(object, usedIds(doc))
    const connectors = canonicalConnectors(layout)
    // A room is a view component of the Airside view (`type: 'room'`, PLAN 60.1).
    const comp = makeComponent({
      id,
      type: object as ComponentType,
      ...(connectors ? { connectors } : {}),
      position: at,
      parameters: kindOf({
        type: object,
      }).defaults() as unknown as SourceParameters,
    })
    next = withDoc(doc, { components: [...doc.components, comp] })
  }
  return reopens(next) ? { doc: next, id } : null
}

/**
 * Change placed components of one kind (R26.4, L77/L78). The lens owns placement:
 * a new coil exists only in this view, and a departing coil disappears in both.
 * Move the references off the old ids BEFORE applying the lens, so its deletion
 * cascade cannot delete pipes/ducts. In this view an end follows to the new id:
 * layout and position are kept, so the same port is on the same grid point, and
 * the reference still breaks the tie on a shared point (70.3 rule B). An end whose
 * port the new type lacks opens, as does every such end in the other view. Routes
 * stay put; the store re-derives both media.
 * `ids` in the result are the replacements, in caller order, for selection.
 */
export function changeType(
  doc: SystemDescription,
  view: View,
  ids: readonly string[],
  type: KindId,
): { doc: SystemDescription; ids: string[] } {
  const unchanged = { doc, ids: [...ids] }
  if (!isKindId(type) || !kindOf({ type }).views.includes(view) || ids.length === 0) return unchanged
  const selected = new Set(ids)
  if (selected.size !== ids.length) return unchanged
  const shown = viewDoc(doc, view)
  const comps = ids.map((id) => shown.components.find((c) => c.id === id))
  if (comps.some((c) => !c) || !comps.every((c) => c!.type === comps[0]!.type)) return unchanged
  if (comps[0]!.type === type) return unchanged

  const used = allIds(doc)
  const replacements = new Map<string, Component>()
  for (const c of comps) {
    const id = nextId(type, used)
    used.push(id)
    replacements.set(c!.id, makeComponent({
      id,
      type: type as ComponentType,
      ...(c!.name !== undefined ? { name: c!.name } : {}),
      ...(c!.color !== undefined ? { color: c!.color } : {}),
      ...(c!.connectors !== undefined ? { connectors: c!.connectors } : {}),
      position: c!.position,
      parameters: kindOf({ type }).defaults() as SourceParameters,
    }))
  }
  const moveEnd = (end: PipeEnd | undefined, inView: boolean): PipeEnd | undefined => {
    const to = end && replacements.get(end.id)
    if (!end || !to) return end
    const { port } = end
    return inView && port !== undefined && portsOf(to, view).includes(port) ? { id: to.id, port } : undefined
  }
  const moveEnds = (pipes: Pipe[], inView: boolean): Pipe[] =>
    pipes.map((p) => makePipe({ ...p, a: moveEnd(p.a, inView), b: moveEnd(p.b, inView) }))
  const base = { ...doc, pipes: moveEnds(doc.pipes, view === 'water'), ducts: moveEnds(doc.ducts, view === 'airside') }
  const edited: ViewDoc = {
    ...shown,
    components: shown.components.map((c) => replacements.get(c.id) ?? c),
    pipes: view === 'water' ? base.pipes : base.ducts,
  }
  const next = applyViewDoc(base, view, edited)
  return reopens(next) ? { doc: next, ids: ids.map((id) => replacements.get(id)!.id) } : unchanged
}

/**
 * Delete components, junctions and pipes by id. Every pipe with an end on a
 * deleted component or junction goes too (cascade). Unknown ids are ignored.
 * Returns the same document when nothing is deleted or when the result would
 * not pass `parseDrawing`.
 */
export function deleteObjects(doc: SystemDescription, ids: Iterable<string>): SystemDescription {
  const gone = new Set(ids)
  const objectIds = new Set<string>()
  for (const c of doc.components) if (gone.has(c.id)) objectIds.add(c.id)
  for (const n of doc.nodes) if (gone.has(n.id)) objectIds.add(n.id)
  const attached = (p: Pipe): boolean =>
    (p.a !== undefined && objectIds.has(p.a.id)) || (p.b !== undefined && objectIds.has(p.b.id))
  const pipes = doc.pipes.filter((p) => !gone.has(p.id) && !attached(p))
  if (objectIds.size === 0 && pipes.length === doc.pipes.length) return doc
  // An array with nothing removed keeps its identity.
  const keep = <T extends { id: string }>(items: T[]): T[] => {
    const out = items.filter((o) => !objectIds.has(o.id))
    return out.length === items.length ? items : out
  }
  const next = withDoc(doc, {
    components: keep(doc.components),
    nodes: keep(doc.nodes),
    pipes: pipes.length === doc.pipes.length ? doc.pipes : pipes,
  })
  return reopens(next) ? next : doc
}

/**
 * Delete `ids` as seen from `view`, on the FULL document: the shown objects through the lens, then the
 * coils not placed in `view` (selected in its "Coils (n)" tab, 70.1.4). A coil goes everywhere, with
 * every pipe and duct on it (R20.3). The same document when nothing is deleted or the result would not reopen.
 */
export function deleteInView(doc: SystemDescription, view: View, ids: readonly string[]): SystemDescription {
  const shown = viewDoc(doc, view) as unknown as SystemDescription
  const edited = withLens(doc, view, () => deleteObjects(shown, ids))
  const next = edited === shown ? doc : applyViewDoc(doc, view, edited as unknown as ViewDoc)
  const gone = new Set(unplacedCoils(next, view).filter((c) => ids.includes(c.id)).map((c) => c.id))
  if (gone.size === 0) return next
  const stays = (p: Pipe): boolean => !(p.a && gone.has(p.a.id)) && !(p.b && gone.has(p.b.id))
  const out: SystemDescription = {
    ...next,
    components: next.components.filter((c) => !gone.has(c.id)),
    pipes: next.pipes.filter(stays),
    ducts: next.ducts.filter(stays),
  }
  return reopens(out) ? out : doc
}

/** The layout an unplaced coil gets in `view`: the Water layout it already stores, else `fallback`. */
export function layoutWhenPlaced(coil: CoilComponent, view: View, fallback: Layout): Layout {
  return view === 'water' && coil.connectors !== undefined ? layoutOf(coil) : fallback
}

/**
 * Give coil `id`, unplaced in `view`, its placement there, centred on grid point `at` (70.1.4). Works on
 * the FULL document; the other view's placement is not touched. The same document when the coil is not in
 * the view's "Coils (n)" list; null when the result would not reopen (outside the drawing area).
 */
export function placeCoil(
  doc: SystemDescription,
  view: View,
  id: string,
  at: GridPoint,
  layout: Layout = DEFAULT_LAYOUT,
): SystemDescription | null {
  const coil = unplacedCoils(doc, view).find((c) => c.id === id)
  if (coil === undefined) return doc
  const connectors = canonicalConnectors(layoutWhenPlaced(coil, view, layout))
  const placed = makeComponent(
    view === 'water'
      ? { ...coil, connectors, position: at }
      : { ...coil, airside: { position: at, ...(connectors ? { connectors } : {}) } },
  )
  const out: SystemDescription = { ...doc, components: doc.components.map((c) => (c === coil ? placed : c)) }
  return reopens(out) ? out : null
}

/**
 * Apply a parameter patch to one component. Keys keep their order; unknown
 * keys for the component's type and `undefined` values are ignored. Same
 * document when the component is missing, nothing changes, or the result
 * would not pass `parseDrawing` (for example supply_temp_f 251, dt_f 0, or a
 * non-finite load).
 */
export function updateParameters(doc: SystemDescription, id: string, patch: ParameterPatch): SystemDescription {
  const idx = doc.components.findIndex((c) => c.id === id)
  if (idx < 0) return doc
  const comp = doc.components[idx]
  const params = comp.parameters as unknown as Record<string, unknown>
  const next: Record<string, unknown> = { ...params }
  let changed = false
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !(k in params) || params[k] === v) continue
    next[k] = v
    changed = true
  }
  if (!changed) return doc
  const updated = makeComponent({
    ...comp,
    parameters: next as unknown as Component['parameters'],
  })
  const out = withDoc(doc, {
    components: doc.components.map((c, i) => (i === idx ? updated : c)),
  })
  return reopens(out) ? out : doc
}

/**
 * Apply one parameter patch to every listed component whose type has every
 * key of the patch (PLAN 28). Others are untouched. Same document when
 * nothing changes or when the result would not pass `parseDrawing`.
 */
export function updateParametersMany(
  doc: SystemDescription,
  ids: Iterable<string>,
  patch: ParameterPatch,
): SystemDescription {
  const target = new Set(ids)
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined)
  if (entries.length === 0) return doc
  let changed = false
  const components = doc.components.map((c) => {
    if (!target.has(c.id)) return c
    const params = c.parameters as unknown as Record<string, unknown>
    if (!entries.every(([k]) => k in params)) return c
    const next: Record<string, unknown> = { ...params }
    let diff = false
    for (const [k, v] of entries) {
      if (params[k] === v) continue
      next[k] = v
      diff = true
    }
    if (!diff) return c
    changed = true
    return makeComponent({
      ...c,
      parameters: next as unknown as Component['parameters'],
    })
  })
  if (!changed) return doc
  const out = withDoc(doc, { components })
  return reopens(out) ? out : doc
}

/**
 * Set or clear (empty string) the display name of a component, junction or
 * pipe. A name longer than 64 characters (code points) or any other result
 * that would not pass `parseDrawing` is refused (same document). Same
 * document when nothing changes.
 */
export function rename(doc: SystemDescription, id: string, name: string): SystemDescription {
  if (Array.from(name).length > MAX_NAME_LENGTH) return doc
  const gate = (next: SystemDescription): SystemDescription => (reopens(next) ? next : doc)
  const next = name === '' ? undefined : name
  const comp = doc.components.find((c) => c.id === id)
  if (comp) {
    if (comp.name === next) return doc
    const updated = makeComponent({ ...comp, name: next })
    return gate(
      withDoc(doc, {
        components: doc.components.map((c) => (c === comp ? updated : c)),
      }),
    )
  }
  const node = doc.nodes.find((n) => n.id === id)
  if (node) {
    if (node.name === next) return doc
    const updated = makeJunction({ ...node, name: next })
    return gate(withDoc(doc, { nodes: doc.nodes.map((n) => (n === node ? updated : n)) }))
  }
  const pipe = doc.pipes.find((p) => p.id === id)
  if (pipe) {
    if (pipe.name === next) return doc
    const updated = makePipe({ ...pipe, name: next })
    return gate(withDoc(doc, { pipes: doc.pipes.map((p) => (p === pipe ? updated : p)) }))
  }
  return doc
}

/**
 * Set a colour (`#rrggbb`, lowercase) on the listed components and pipes, or
 * remove it with `null`. Junctions and unknown ids are ignored. An invalid
 * colour string, or a result that would not pass `parseDrawing`, is refused
 * (same document). Same document when nothing changes.
 */
export function setColor(doc: SystemDescription, ids: Iterable<string>, color: Color | null): SystemDescription {
  if (color !== null && !COLOR_RE.test(color)) return doc
  const target = new Set(ids)
  const next = color === null ? undefined : color
  const recolor = <T extends { id: string; color?: Color }>(items: T[], make: (o: T) => T): T[] => {
    let changed = false
    const out = items.map((o) => {
      if (!target.has(o.id) || o.color === next) return o
      changed = true
      return make({ ...o, color: next })
    })
    return changed ? out : items
  }
  const components = recolor<Component>(doc.components, (c) => makeComponent(c))
  const pipes = recolor<Pipe>(doc.pipes, (p) => makePipe(p))
  if (components === doc.components && pipes === doc.pipes) return doc
  const result = withDoc(doc, { components, pipes })
  return reopens(result) ? result : doc
}

// ---------------------------------------------------------------- V2.1-T11

/** Replace components of a view (or full) document by id; same document when nothing is replaced or the result does not reopen. */
function replaceComponents(doc: SystemDescription, edit: (c: Component) => Component | null): SystemDescription {
  let changed = false
  const components = doc.components.map((c) => {
    const e = edit(c)
    if (e === null) return c
    changed = true
    return e
  })
  if (!changed) return doc
  const out = withDoc(doc, { components })
  return reopens(out) ? out : doc
}

const rebuild = (c: Component, parameters: unknown): Component =>
  makeComponent({ ...c, parameters: parameters as Component['parameters'] })

/** `holder` with `key` set to `value`, or removed when `value` is undefined; null when nothing changes. */
function withKey(
  holder: Record<string, unknown>,
  key: string,
  value: number | undefined,
): Record<string, unknown> | null {
  if (holder[key] === value) return null
  const next = { ...holder }
  if (value === undefined) delete next[key]
  else next[key] = value
  return next
}

/**
 * Set, or remove (`undefined`), one Air side coil parameter at `path` (a key of the parameters, or
 * `['nominal', key]`) on every listed Air side coil (PLAN 60.3). Other components are untouched.
 * Removing `max_water_gpm` gives back the default. Same document when nothing changes.
 */
export function setAirSideField(
  doc: SystemDescription,
  ids: Iterable<string>,
  path: readonly [string] | readonly ['nominal', string],
  value: number | undefined,
): SystemDescription {
  const target = new Set(ids)
  return replaceComponents(doc, (c) => {
    if (!target.has(c.id) || !isCoilOfType(c, 'air_side')) return null
    const params = c.parameters as unknown as Record<string, unknown>
    if (path.length === 1) {
      const next = withKey(params, path[0], value)
      return next === null ? null : rebuild(c, next)
    }
    if (value === undefined) return null // nominal fields are required
    const nominal = withKey(params.nominal as Record<string, unknown>, path[1], value)
    return nominal === null ? null : rebuild(c, { ...params, nominal })
  })
}

/**
 * Switch the airflow mode of every listed room whose mode differs (PLAN 67.5, R21.2). The switch
 * always removes `airflow_cfm`, so Airflow starts empty. To Calculated it removes `airflow_mode`
 * too (absent is Calculated). A room already in the mode is untouched; the same document when no
 * room changes.
 */
export function setRoomAirflowMode(
  doc: SystemDescription,
  ids: Iterable<string>,
  mode: AirflowMode,
): SystemDescription {
  const target = new Set(ids)
  return replaceComponents(doc, (c) => {
    if (!target.has(c.id) || !isRoom(c)) return null
    const params = c.parameters as unknown as RoomParameters
    if ((params.airflow_mode ?? 'calculated') === mode) return null
    const rest: Record<string, unknown> = { ...params }
    delete rest.airflow_mode
    delete rest.airflow_cfm
    return rebuild(c, mode === 'calculated' ? rest : { ...rest, airflow_mode: mode })
  })
}

/**
 * Set or remove (`undefined`) `airflow_cfm` on every listed room in User airflow mode. A room in
 * another mode is untouched (a stale draft must not write a value the mode does not use).
 */
export function setRoomAirflow(
  doc: SystemDescription,
  ids: Iterable<string>,
  cfm: number | undefined,
): SystemDescription {
  const target = new Set(ids)
  return replaceComponents(doc, (c) => {
    if (!target.has(c.id) || !isRoom(c)) return null
    const params = c.parameters as unknown as RoomParameters
    if (params.airflow_mode !== 'user') return null
    const next = withKey(params as unknown as Record<string, unknown>, 'airflow_cfm', cfm)
    return next === null ? null : rebuild(c, next)
  })
}

/**
 * Change the coil type of every listed coil that is not already of `type` (PLAN 60.3, Q-V2.1-5).
 * Works on the FULL document, because ducts live in it whichever view is shown.
 *  - to Air side: the L86 defaults and no `airside`: it waits in the Airside "Coils (n)" tab (70.1.6);
 *  - to Direct load: the L86 defaults, `airside` removed (L74), and every duct end on that coil becomes
 *    an open end (the duct keeps its route).
 * Same document when nothing changes or the result would not reopen.
 */
export function setCoilType(doc: SystemDescription, ids: Iterable<string>, type: CoilType): SystemDescription {
  const target = new Set(ids)
  const changed = new Set<string>()
  const components = doc.components.map((c) => {
    if (!target.has(c.id) || !isCoil(c) || c.parameters.coil_type === type) return c
    changed.add(c.id)
    return rebuild(c, type === 'air_side' ? defaultAirSideParameters() : defaultDirectLoadParameters())
  })
  if (changed.size === 0) return doc
  let ducts = doc.ducts
  if (type === 'direct_load') {
    const onCoil = (e: PipeEnd | undefined): boolean => e !== undefined && changed.has(e.id)
    ducts = doc.ducts.map((d) =>
      onCoil(d.a) || onCoil(d.b)
        ? makePipe({
            ...d,
            a: onCoil(d.a) ? undefined : d.a,
            b: onCoil(d.b) ? undefined : d.b,
          })
        : d,
    )
  }
  const out: SystemDescription = { ...doc, components, ducts }
  return reopens(out) ? out : doc
}
