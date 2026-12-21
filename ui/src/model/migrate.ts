/**
 * v1 → v2 (PLAN 14.5, E6) and v2 → v3 (PLAN 59.5) document migration. Pure. v1 positions are pixels
 * (component = top-left, junction = centre); v2 is grid units with component
 * positions at the box centre, and every pipe gets a stored orthogonal route.
 */
import { anchorOf, defaultRoute } from './geometry'
import type { Junction, Pipe, PipeEnd, SystemDescription } from './schema'
import type { Component as ComponentV3, SystemDescription as SystemDescriptionV3 } from './schemaV3'
import type { SystemDescription as SystemDescriptionV1 } from './schemaV1'
import type { Component, SystemDescription as SystemDescriptionV2 } from './schemaV2'

const PX = 20

type AnchorDoc = Parameters<typeof anchorOf>[0]

/** Thrown when a pipe end refers to an id that is not in the document. */
export class MigrationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MigrationError'
  }
}

function grid(px: number, offset: number): number {
  return Math.round(px / PX) + offset + 0 // `+ 0`: never write -0
}

/** Migrate a v1 document. Throws `MigrationError` on a broken reference. */
export function migrateV1(v1: SystemDescriptionV1): SystemDescriptionV2 {
  const components = v1.components.map((c): Component => {
    // Key order is the model's: id, type, name, color, position, parameters.
    const out = {
      id: c.id,
      type: c.type,
      ...(c.name !== undefined ? { name: c.name } : {}),
      position: { x: grid(c.position.x, 2), y: grid(c.position.y, 1) },
      parameters: { ...c.parameters },
    }
    return out as Component
  })
  const nodes = v1.nodes.map((n): Junction => ({
    id: n.id,
    ...(n.name !== undefined ? { name: n.name } : {}),
    position: { x: grid(n.position.x, 0), y: grid(n.position.y, 0) },
  }))
  const partial = { components, nodes }
  const pipes = v1.pipes.map((p): Pipe => {
    const a: PipeEnd = {
      id: p.from.id,
      ...(p.from.port ? { port: p.from.port } : {}),
    }
    const b: PipeEnd = {
      id: p.to.id,
      ...(p.to.port ? { port: p.to.port } : {}),
    }
    const pa = anchorOf(partial as unknown as AnchorDoc, a)
    const pb = anchorOf(partial as unknown as AnchorDoc, b)
    if (!pa)
      throw new MigrationError(`Pipe ${p.id}'s start ${p.from.id} cannot be placed: no such connector or junction.`)
    if (!pb) throw new MigrationError(`Pipe ${p.id}'s end ${p.to.id} cannot be placed: no such connector or junction.`)
    return {
      id: p.id,
      ...(p.name !== undefined ? { name: p.name } : {}),
      a,
      b,
      route: defaultRoute(pa, pb),
    }
  })
  return { version: 2, components, nodes, pipes }
}

/**
 * Migrate a v2 document to v3 (PLAN 59.5, the same rule as the engine's
 * `Drawing::from_v2`):
 *   1. `version: 3`;
 *   2. every coil gets `parameters.coil_type: "direct_load"` and
 *      `airside: { position: <its water position> }` (no air connectors);
 *   3. `rooms`, `duct_nodes` and `ducts` are added as `[]`;
 *   4. nothing else changes: same ids, order, names, colours, connectors, routes.
 * Key order is the model's (`ops.makeComponent`), so the saved text is stable.
 */
export function migrateV2(v2: SystemDescriptionV2): SystemDescriptionV3 {
  const components = v2.components.map((c): ComponentV3 => {
    if (c.type !== 'coil') return c as unknown as ComponentV3
    const out: Record<string, unknown> = { id: c.id, type: c.type }
    if (c.name !== undefined) out.name = c.name
    if (c.color !== undefined) out.color = c.color
    if (c.connectors !== undefined) out.connectors = c.connectors
    out.position = c.position
    out.airside = { position: { x: c.position.x, y: c.position.y } }
    out.parameters = { coil_type: 'direct_load', ...c.parameters }
    return out as unknown as ComponentV3
  })
  return {
    version: 3,
    components,
    nodes: v2.nodes,
    pipes: v2.pipes,
    rooms: [],
    duct_nodes: [],
    ducts: [],
  }
}

/** The sign of a v3 load under its mode (70.1.2): cooling is +Q, heating is −Q. Never writes −0. */
function signedLoad(q: number, mode: 'heating' | 'cooling'): number {
  return mode === 'heating' ? 0 - q : q
}

/**
 * Migrate a v3 document to v4 (PLAN 70.1.2, the same table as the engine's v3 → v4 conversion in
 * `drawing.rs`):
 *   - room `mode: cooling`, load Q → `+Q`; `mode: heating` → `−Q`; `mode` is dropped;
 *   - Direct load coil, the same: `+Q` for cooling, `−Q` for heating; `mode` and `airside` dropped (L74);
 *   - Air side coil: `mode` dropped, everything else (including `airside` and positions) kept;
 *   - everything else unchanged. Pure; key order is the model's (`ops.makeComponent`).
 */
export function migrateV3toV4(v3: SystemDescriptionV3): SystemDescription {
  const components = v3.components.map((c): SystemDescription['components'][number] => {
    if (c.type !== 'coil') return c as SystemDescription['components'][number]
    const out: Record<string, unknown> = { id: c.id, type: c.type }
    if (c.name !== undefined) out.name = c.name
    if (c.color !== undefined) out.color = c.color
    if (c.connectors !== undefined) out.connectors = c.connectors
    out.position = c.position
    const p = c.parameters
    if (p.coil_type === 'direct_load') {
      out.parameters = {
        coil_type: 'direct_load',
        load_btu_hr: signedLoad(p.load_btu_hr, p.mode),
        dt_f: p.dt_f,
      }
    } else {
      if (c.airside !== undefined) out.airside = c.airside
      const { mode: _mode, ...rest } = p
      void _mode
      out.parameters = rest
    }
    return out as unknown as SystemDescription['components'][number]
  })
  const rooms = v3.rooms.map((r) => {
    const out: Record<string, unknown> = { id: r.id }
    if (r.name !== undefined) out.name = r.name
    if (r.color !== undefined) out.color = r.color
    if (r.connectors !== undefined) out.connectors = r.connectors
    out.position = r.position
    const { mode, load_btu_hr, ...rest } = r.parameters
    out.parameters = { load_btu_hr: signedLoad(load_btu_hr, mode), ...rest }
    return out as unknown as SystemDescription['rooms'][number]
  })
  return {
    version: 4,
    components,
    nodes: v3.nodes,
    pipes: v3.pipes,
    rooms,
    duct_nodes: v3.duct_nodes,
    ducts: v3.ducts,
  }
}

/** Any supported document version to v3. A v3 document is returned unchanged (same reference). */
export function migrateToV3(doc: SystemDescriptionV1 | SystemDescriptionV2 | SystemDescriptionV3): SystemDescriptionV3 {
  if (doc.version === 3) return doc
  if (doc.version === 1) return migrateV2(migrateV1(doc))
  return migrateV2(doc)
}

/** Any supported document version to v4 (v1 → v2 → v3 → v4). A v4 document is returned unchanged. */
export function migrateToV4(
  doc: SystemDescriptionV1 | SystemDescriptionV2 | SystemDescriptionV3 | SystemDescription,
): SystemDescription {
  if (doc.version === 4) return doc
  return migrateV3toV4(migrateToV3(doc))
}

/** A v2 document to v4 (v2 → v3 → v4). The test fixtures of `schema/examples/v2` go through it. */
export const migrateV2toV4 = (v2: SystemDescriptionV2): SystemDescription => migrateV3toV4(migrateV2(v2))
