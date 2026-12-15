/**
 * `parseDrawing`: the single entry point for turning untrusted JSON (localStorage
 * or an opened file) into a v4 document (PLAN 16.15, 14.5, 59.5, 70.1.2). It migrates
 * v1 (through v2), v2 and v3 to v4, validates the v4 JSON Schema with ajv, checks
 * referential integrity and the geometry invariants G1 and G3, and normalizes
 * G2 (SCHEMA.md 1.7).
 *
 * Engine-level problems (unconnected ports, open ends, two pipes on a port, a
 * pipe end on a room, a duct end on a chiller) are not refusals: those
 * drawings load and show as errors.
 */
import Ajv2020 from 'ajv/dist/2020'
import type { ErrorObject } from 'ajv/dist/2020'
import v1Schema from '../../../schema/system-description.v1.schema.json'
import v2Schema from '../../../schema/system-description.v2.schema.json'
import v3Schema from '../../../schema/system-description.v3.schema.json'
import v4Schema from '../../../schema/system-description.v4.schema.json'
import { anchorOf, defaultRoute, normalizeRoute, portAnchor } from './geometry'
import { MigrationError, migrateV1, migrateV2, migrateV3toV4 } from './migrate'
import type { GridPoint, Pipe, PipeEnd, SystemDescription } from './schema'
import { connectByGeometry } from './connect'
import type { SystemDescription as SystemDescriptionV1 } from './schemaV1'
import type { SystemDescription as SystemDescriptionV2 } from './schemaV2'
import type { SystemDescription as SystemDescriptionV3 } from './schemaV3'

export type ParseResult = { ok: true; doc: SystemDescription; migrated: boolean } | { ok: false; message: string }

const ajv = new Ajv2020({ strict: true, allErrors: true })
const validateV1 = ajv.compile(v1Schema as object)
const validateV2 = ajv.compile(v2Schema as object)
const validateV3 = ajv.compile(v3Schema as object)
// The v4 schema's coil `if/then` has no `type` and names `airside` in `not.required` without defining it there, which
// ajv's strictTypes and strictRequired refuse. Every other strict
// check stays on (schema/ is not edited by this card; see the T6 hand-off).
const ajv4 = new Ajv2020({ strict: true, strictTypes: false, strictRequired: false, allErrors: true })
const validateV4 = ajv4.compile(v4Schema as object)

function schemaMessage(errors: ErrorObject[] | null | undefined): string {
  const e = errors?.[0]
  if (!e) return 'The drawing does not match the file format.'
  const where = e.instancePath ? ` at ${e.instancePath}` : ''
  return `The drawing does not match the file format${where}: ${e.message ?? 'invalid'}.`
}

function fmtPoint(p: GridPoint): string {
  return `(${p.x}, ${p.y})`
}

/** The id's owner, for messages and port rules. */
type Kind = 'component' | 'junction' | 'pipe' | 'room' | 'duct junction' | 'duct'

function kindMap(doc: SystemDescription): Map<string, Kind> {
  const m = new Map<string, Kind>()
  for (const c of doc.components) if (!m.has(c.id)) m.set(c.id, 'component')
  for (const n of doc.nodes) if (!m.has(n.id)) m.set(n.id, 'junction')
  for (const p of doc.pipes) if (!m.has(p.id)) m.set(p.id, 'pipe')
  for (const r of doc.rooms) if (!m.has(r.id)) m.set(r.id, 'room')
  for (const n of doc.duct_nodes) if (!m.has(n.id)) m.set(n.id, 'duct junction')
  for (const d of doc.ducts) if (!m.has(d.id)) m.set(d.id, 'duct')
  return m
}

/** Anchor of a duct end: a room or a coil's air port, or a duct junction's position. */
function airAnchorOf(doc: SystemDescription, end: PipeEnd): GridPoint | null {
  const room = doc.rooms.find((r) => r.id === end.id)
  if (room) return end.port ? portAnchor(room, end.port) : null
  const coil = doc.components.find((c) => c.id === end.id)
  if (coil) {
    if (coil.type !== 'coil' || !end.port) return null
    if (coil.airside === undefined) return null // a Direct load coil, or a coil not placed in this view
    return portAnchor({ position: coil.airside.position, connectors: coil.airside.connectors }, end.port)
  }
  const node = doc.duct_nodes.find((n) => n.id === end.id)
  return node ? { x: node.position.x + 0, y: node.position.y + 0 } : null
}

function endLabel(kinds: Map<string, Kind>, end: PipeEnd): string {
  const k = kinds.get(end.id)
  return k === 'component' || k === 'room' ? `${end.id} ${end.port ?? ''}`.trim() : end.id
}

/** Referential integrity, G1, G3, then G2 normalization. Returns a message or the checked doc. */
function checkV4(input: SystemDescription, repair = false): { ok: true; doc: SystemDescription } | { ok: false; message: string } {
  const doc: SystemDescription = structuredClone(input)

  // Unique ids across all six arrays.
  const seen = new Map<string, string>()
  const claim = (id: string, what: string): string | null => {
    const prev = seen.get(id)
    if (prev) return `The id ${id} is used twice (${prev} and ${what}). Ids must be unique.`
    seen.set(id, what)
    return null
  }
  const groups: [{ id: string }[], string][] = [
    [doc.components, 'component'],
    [doc.nodes, 'junction'],
    [doc.pipes, 'pipe'],
    [doc.rooms, 'room'],
    [doc.duct_nodes, 'duct junction'],
    [doc.ducts, 'duct'],
  ]
  for (const [items, what] of groups) {
    for (const o of items) {
      const m = claim(o.id, `${what} ${o.id}`)
      if (m) return { ok: false, message: m }
    }
  }

  // A coil with no water `position` (placed in the Airside view only, 70.1.4) needs the Coils tab of V2.1.1-T8.
  for (const c of doc.components) {
    if (c.type === 'coil' && (c as { position?: GridPoint }).position === undefined) {
      return {
        ok: false,
        message: `Coil ${c.id} has no Water view position. Opening a coil that is placed in the Airside view only is not supported yet.`,
      }
    }
  }

  const kinds = kindMap(doc)
  const lines: [Pipe[], string, (e: PipeEnd) => GridPoint | null][] = [
    [doc.pipes, 'Pipe', (e) => anchorOf(doc, e)],
    [doc.ducts, 'Duct', (e) => airAnchorOf(doc, e)],
  ]
  for (const [list, label, anchor] of lines) {
    for (const pipe of list) {
      for (const [name, end] of [
        ['a', pipe.a],
        ['b', pipe.b],
      ] as const) {
        if (!end) continue
        const k = kinds.get(end.id)
        if (k === undefined || k === 'pipe' || k === 'duct') {
          return {
            ok: false,
            message: `${label} ${pipe.id}'s end ${name} refers to ${end.id}, which is not in the drawing.`,
          }
        }
        const isNode = k === 'junction' || k === 'duct junction'
        if (isNode && end.port !== undefined) {
          return {
            ok: false,
            message: `${label} ${pipe.id}'s end ${name} is ${k} ${end.id}, which has no ports, but a port "${end.port}" is given.`,
          }
        }
        if (!isNode && end.port === undefined) {
          return {
            ok: false,
            message: `${label} ${pipe.id}'s end ${name} is ${k} ${end.id}, so it must name a port (in or out).`,
          }
        }
      }

      // Open-time repair (T6): the engine does not check geometry, so an engine example can carry a
      // route that is diagonal or off its connectors. Re-route it so the drawing opens.
      if (repair) pipe.route = repairRoute(pipe, anchor)
      // G1: every segment non-zero and horizontal or vertical.
      const r = pipe.route
      for (let i = 1; i < r.length; i++) {
        if (r[i].x === r[i - 1].x && r[i].y === r[i - 1].y) {
          return {
            ok: false,
            message: `${label} ${pipe.id}'s route repeats the point ${fmtPoint(r[i])}. Every segment must have non-zero length.`,
          }
        }
        if (r[i].x !== r[i - 1].x && r[i].y !== r[i - 1].y) {
          return {
            ok: false,
            message: `${label} ${pipe.id}'s route has a diagonal segment from ${fmtPoint(r[i - 1])} to ${fmtPoint(r[i])}. Segments must be horizontal or vertical.`,
          }
        }
      }

      // G3: the route starts and ends on the anchors of its connected ends.
      // An end on the other network has no anchor here: the engine reports it.
      const first = r[0]
      const last = r[r.length - 1]
      if (pipe.a) {
        const a = anchor(pipe.a)
        if (a && (a.x !== first.x || a.y !== first.y)) {
          return {
            ok: false,
            message: `${label} ${pipe.id}'s route does not start at its connector ${endLabel(kinds, pipe.a)} (expected ${fmtPoint(a)}, found ${fmtPoint(first)}).`,
          }
        }
      }
      if (pipe.b) {
        const a = anchor(pipe.b)
        if (a && (a.x !== last.x || a.y !== last.y)) {
          return {
            ok: false,
            message: `${label} ${pipe.id}'s route does not end at its connector ${endLabel(kinds, pipe.b)} (expected ${fmtPoint(a)}, found ${fmtPoint(last)}).`,
          }
        }
      }

      // G2: normalize. Ends are kept, so G3 still holds.
      pipe.route = normalizeRoute(r)
    }
  }
  return finalCheck(doc)
}

/** Snap a route onto its end anchors and turn diagonal segments into elbows; leaves a good route alone. */
function repairRoute(pipe: Pipe, anchor: (e: PipeEnd) => GridPoint | null): GridPoint[] {
  const a = pipe.a ? anchor(pipe.a) : null
  const b = pipe.b ? anchor(pipe.b) : null
  const r = pipe.route
  const good =
    r.every((q, i) => i === 0 || (q.x === r[i - 1].x) !== (q.y === r[i - 1].y)) &&
    (!a || (a.x === r[0].x && a.y === r[0].y)) &&
    (!b || (b.x === r[r.length - 1].x && b.y === r[r.length - 1].y))
  if (good) return r
  if (a && b) return defaultRoute(a, b)
  const pts = r.map((q) => ({ x: q.x, y: q.y }))
  if (a) pts[0] = a
  if (b) pts[pts.length - 1] = b
  const out: GridPoint[] = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1]
    if (prev.x !== pts[i].x && prev.y !== pts[i].y) out.push({ x: pts[i].x, y: prev.y })
    out.push(pts[i])
  }
  return normalizeRoute(out)
}

const RANGE = 'grid coordinates must be within -1,000,000 to 1,000,000'

/** Name the object an ajv error points at, or null when it does not identify one. */
function describeError(doc: SystemDescription, e: ErrorObject): string | null {
  const m = /^\/(components|nodes|pipes|rooms|duct_nodes|ducts)\/(\d+)(\/.*)?$/.exec(e.instancePath)
  if (!m) return null
  const arr = m[1] as 'components' | 'nodes' | 'pipes' | 'rooms' | 'duct_nodes' | 'ducts'
  const obj = doc[arr][Number(m[2])]
  if (!obj) return null
  if (arr === 'pipes')
    return `Pipe ${obj.id}'s route goes outside the drawing area (${RANGE}). Nothing was moved or clamped.`
  if (arr === 'ducts')
    return `Duct ${obj.id}'s route goes outside the drawing area (${RANGE}). Nothing was moved or clamped.`
  const what = {
    components: 'Component',
    nodes: 'Junction',
    rooms: 'Room',
    duct_nodes: 'Duct junction',
  }[arr]
  return `${what} ${obj.id} is outside the drawing area (${RANGE}).`
}

/** The final document must satisfy the v4 schema, or it could not be reopened (PLAN 16.15). */
function finalCheck(doc: SystemDescription): { ok: true; doc: SystemDescription } | { ok: false; message: string } {
  if (validateV4(doc)) return { ok: true, doc }
  const errors = validateV4.errors ?? []
  for (const e of errors) {
    const m = describeError(doc, e)
    if (m) return { ok: false, message: m }
  }
  return { ok: false, message: schemaMessage(errors) }
}

/**
 * Validate and load a drawing. v1, v2 and v3 documents are migrated to v4 (`migrated: true`,
 * 70.1.2); each is checked against its own schema first.
 */
export function parseDrawing(json: unknown, opts: { repairRoutes?: boolean } = {}): ParseResult {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, message: 'The drawing must be a JSON object.' }
  }
  const version = (json as { version?: unknown }).version
  let v4: SystemDescription
  let migrated = true
  if (version === 1) {
    if (!validateV1(json)) return { ok: false, message: schemaMessage(validateV1.errors) }
    try {
      v4 = migrateV3toV4(migrateV2(migrateV1(json as unknown as SystemDescriptionV1)))
    } catch (e) {
      if (e instanceof MigrationError) return { ok: false, message: e.message }
      throw e
    }
  } else if (version === 2) {
    if (!validateV2(json)) return { ok: false, message: schemaMessage(validateV2.errors) }
    v4 = migrateV3toV4(migrateV2(json as unknown as SystemDescriptionV2))
  } else if (version === 3) {
    if (!validateV3(json)) return { ok: false, message: schemaMessage(validateV3.errors) }
    v4 = migrateV3toV4(json as unknown as SystemDescriptionV3)
  } else if (version === 4) {
    if (!validateV4(json)) return { ok: false, message: schemaMessage(validateV4.errors) }
    v4 = json as unknown as SystemDescription
    migrated = false
  } else {
    return {
      ok: false,
      message: `Unsupported drawing version ${JSON.stringify(version)}. Expected 1, 2, 3 or 4.`,
    }
  }
  const checked = checkV4(v4, opts.repairRoutes === true)
  if ('message' in checked) return { ok: false, message: checked.message }
  return { ok: true, doc: connectByGeometry(checked.doc), migrated }
}
