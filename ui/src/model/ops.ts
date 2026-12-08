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
import { parseDrawing } from './checkDrawing'
import { canonicalConnectors, DEFAULT_LAYOUT, type Layout } from './connectors'
import { defaultParameters } from './defaults'
import { nextId } from './ids'
import type {
  AirsidePlacement,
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

/** Longest accepted name (schema limit). */
export const MAX_NAME_LENGTH = 64

const COLOR_RE = /^#[0-9a-f]{6}$/

/** A partial edit of a component's parameters. */
export type ParameterPatch = Partial<SourceParameters> & Partial<DirectLoadParameters>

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
  position: GridPoint
  /** Coils only. Default: the water position, no air connectors (PLAN L21). */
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
  out.position = gridPoint(src.position)
  // A v3 coil (it has `coil_type`, or an `airside` was given) always carries
  // `airside`. A coil without `coil_type` is a v2-shaped coil and stays v2.
  if (src.type === 'coil' && (src.airside !== undefined || 'coil_type' in src.parameters)) {
    const a: Record<string, unknown> = { position: gridPoint(src.airside?.position ?? src.position) }
    if (src.airside?.connectors !== undefined) {
      const k: Record<string, unknown> = { sides: src.airside.connectors.sides }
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

function usedIds(doc: SystemDescription): string[] {
  return [
    ...doc.components.map((c) => c.id),
    ...doc.nodes.map((n) => n.id),
    ...doc.pipes.map((p) => p.id),
    ...(doc.rooms ?? []).map((r) => r.id),
    ...(doc.duct_nodes ?? []).map((n) => n.id),
    ...(doc.ducts ?? []).map((d) => d.id),
  ]
}

/** Every id in use, for `nextId`. */
export function allIds(doc: SystemDescription): string[] {
  return usedIds(doc)
}

/**
 * R-VALID gate: true when the document still passes `parseDrawing` after a
 * JSON round trip (what autosave and reopen do). Private to this module.
 */
function reopens(next: SystemDescription): boolean {
  return parseDrawing(JSON.parse(JSON.stringify(next))).ok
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
  object: ComponentType | 'junction',
  at: GridPoint,
  layout: Layout = DEFAULT_LAYOUT,
): { doc: SystemDescription; id: string } | null {
  let id: string
  let next: SystemDescription
  if (object === 'junction') {
    id = nextId('junction', usedIds(doc))
    next = withDoc(doc, { nodes: [...doc.nodes, makeJunction({ id, position: at })] })
  } else {
    id = nextId(object, usedIds(doc))
    const connectors = canonicalConnectors(layout)
    const comp = makeComponent({
      id,
      type: object,
      ...(connectors ? { connectors } : {}),
      position: at,
      parameters: defaultParameters(object),
    })
    next = withDoc(doc, { components: [...doc.components, comp] })
  }
  return reopens(next) ? { doc: next, id } : null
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
  const updated = makeComponent({ ...comp, parameters: next as unknown as Component['parameters'] })
  const out = withDoc(doc, { components: doc.components.map((c, i) => (i === idx ? updated : c)) })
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
    return makeComponent({ ...c, parameters: next as unknown as Component['parameters'] })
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
    return gate(withDoc(doc, { components: doc.components.map((c) => (c === comp ? updated : c)) }))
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
