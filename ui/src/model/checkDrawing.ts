/**
 * `parseDrawing`: the single entry point for turning untrusted JSON (localStorage
 * or an opened file) into a v2 document (PLAN 16.15, 14.5). It migrates v1,
 * validates the v2 JSON Schema with ajv, checks referential integrity and the
 * geometry invariants G1 and G3, and normalizes G2 (SCHEMA.md 1.7).
 *
 * Engine-level problems (unconnected ports, open ends, two pipes on a port)
 * are not refusals: those drawings load and show as errors.
 */
import Ajv2020 from 'ajv/dist/2020'
import type { ErrorObject } from 'ajv/dist/2020'
import v1Schema from '../../../schema/system-description.v1.schema.json'
import v2Schema from '../../../schema/system-description.v2.schema.json'
import { anchorOf, normalizeRoute } from './geometry'
import { MigrationError, migrateV1 } from './migrate'
import type { GridPoint, PipeEnd, SystemDescription } from './schema'
import type { SystemDescription as SystemDescriptionV1 } from './schemaV1'

export type ParseResult =
  | { ok: true; doc: SystemDescription; migrated: boolean }
  | { ok: false; message: string }

const ajv = new Ajv2020({ strict: true, allErrors: true })
const validateV1 = ajv.compile(v1Schema as object)
const validateV2 = ajv.compile(v2Schema as object)

function schemaMessage(errors: ErrorObject[] | null | undefined): string {
  const e = errors?.[0]
  if (!e) return 'The drawing does not match the file format.'
  const where = e.instancePath ? ` at ${e.instancePath}` : ''
  return `The drawing does not match the file format${where}: ${e.message ?? 'invalid'}.`
}

function fmtPoint(p: GridPoint): string {
  return `(${p.x}, ${p.y})`
}

function endLabel(doc: SystemDescription, end: PipeEnd): string {
  return doc.components.some((c) => c.id === end.id)
    ? `${end.id} ${end.port ?? ''}`.trim()
    : end.id
}

/** Referential integrity, G1, G3, then G2 normalization. Returns a message or the checked doc. */
function checkV2(input: SystemDescription): { ok: true; doc: SystemDescription } | { ok: false; message: string } {
  const doc: SystemDescription = structuredClone(input)

  // Unique ids across components, junctions and pipes.
  const seen = new Map<string, string>()
  const claim = (id: string, what: string): string | null => {
    const prev = seen.get(id)
    if (prev) return `The id ${id} is used twice (${prev} and ${what}). Ids must be unique.`
    seen.set(id, what)
    return null
  }
  for (const c of doc.components) {
    const m = claim(c.id, `component ${c.id}`)
    if (m) return { ok: false, message: m }
  }
  for (const n of doc.nodes) {
    const m = claim(n.id, `junction ${n.id}`)
    if (m) return { ok: false, message: m }
  }
  for (const p of doc.pipes) {
    const m = claim(p.id, `pipe ${p.id}`)
    if (m) return { ok: false, message: m }
  }

  for (const pipe of doc.pipes) {
    for (const [name, end] of [['a', pipe.a], ['b', pipe.b]] as const) {
      if (!end) continue
      const isComp = doc.components.some((c) => c.id === end.id)
      const isNode = doc.nodes.some((n) => n.id === end.id)
      if (!isComp && !isNode) {
        return { ok: false, message: `Pipe ${pipe.id}'s end ${name} refers to ${end.id}, which is not in the drawing.` }
      }
      if (isNode && end.port !== undefined) {
        return { ok: false, message: `Pipe ${pipe.id}'s end ${name} is junction ${end.id}, which has no ports, but a port "${end.port}" is given.` }
      }
      if (isComp && end.port === undefined) {
        return { ok: false, message: `Pipe ${pipe.id}'s end ${name} is component ${end.id}, so it must name a port (in or out).` }
      }
    }

    // G1: every segment non-zero and horizontal or vertical.
    const r = pipe.route
    for (let i = 1; i < r.length; i++) {
      if (r[i].x === r[i - 1].x && r[i].y === r[i - 1].y) {
        return {
          ok: false,
          message: `Pipe ${pipe.id}'s route repeats the point ${fmtPoint(r[i])}. Every segment must have non-zero length.`,
        }
      }
      if (r[i].x !== r[i - 1].x && r[i].y !== r[i - 1].y) {
        return {
          ok: false,
          message: `Pipe ${pipe.id}'s route has a diagonal segment from ${fmtPoint(r[i - 1])} to ${fmtPoint(r[i])}. Segments must be horizontal or vertical.`,
        }
      }
    }

    // G3: the route starts and ends on the anchors of its connected ends.
    const first = r[0]
    const last = r[r.length - 1]
    if (pipe.a) {
      const anchor = anchorOf(doc, pipe.a)
      if (anchor && (anchor.x !== first.x || anchor.y !== first.y)) {
        return {
          ok: false,
          message: `Pipe ${pipe.id}'s route does not start at its connector ${endLabel(doc, pipe.a)} (expected ${fmtPoint(anchor)}, found ${fmtPoint(first)}).`,
        }
      }
    }
    if (pipe.b) {
      const anchor = anchorOf(doc, pipe.b)
      if (anchor && (anchor.x !== last.x || anchor.y !== last.y)) {
        return {
          ok: false,
          message: `Pipe ${pipe.id}'s route does not end at its connector ${endLabel(doc, pipe.b)} (expected ${fmtPoint(anchor)}, found ${fmtPoint(last)}).`,
        }
      }
    }

    // G2: normalize. Ends are kept, so G3 still holds.
    pipe.route = normalizeRoute(r)
  }
  return finalCheck(doc)
}

const RANGE = 'grid coordinates must be within -1,000,000 to 1,000,000'

/** Name the object an ajv error points at, or null when it does not identify one. */
function describeError(doc: SystemDescription, e: ErrorObject): string | null {
  const m = /^\/(components|nodes|pipes)\/(\d+)(\/.*)?$/.exec(e.instancePath)
  if (!m) return null
  const obj = doc[m[1] as 'components' | 'nodes' | 'pipes'][Number(m[2])]
  if (!obj) return null
  if (m[1] === 'pipes') return `Pipe ${obj.id}'s route goes outside the drawing area (${RANGE}). Nothing was moved or clamped.`
  const what = m[1] === 'nodes' ? 'Junction' : 'Component'
  return `${what} ${obj.id} is outside the drawing area (${RANGE}).`
}

/** The final document must satisfy the v2 schema, or it could not be reopened (PLAN 16.15). */
function finalCheck(doc: SystemDescription): { ok: true; doc: SystemDescription } | { ok: false; message: string } {
  if (validateV2(doc)) return { ok: true, doc }
  const errors = validateV2.errors ?? []
  for (const e of errors) {
    const m = describeError(doc, e)
    if (m) return { ok: false, message: m }
  }
  return { ok: false, message: schemaMessage(errors) }
}

/** Validate and load a drawing. v1 documents are migrated (`migrated: true`). */
export function parseDrawing(json: unknown): ParseResult {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, message: 'The drawing must be a JSON object.' }
  }
  const version = (json as { version?: unknown }).version
  if (version === 1) {
    if (!validateV1(json)) return { ok: false, message: schemaMessage(validateV1.errors) }
    let migrated: SystemDescription
    try {
      migrated = migrateV1(json as unknown as SystemDescriptionV1)
    } catch (e) {
      if (e instanceof MigrationError) return { ok: false, message: e.message }
      throw e
    }
    const checked = checkV2(migrated)
    if ('message' in checked) return { ok: false, message: checked.message }
    return { ok: true, doc: checked.doc, migrated: true }
  }
  if (version !== 2) {
    return { ok: false, message: `Unsupported drawing version ${JSON.stringify(version)}. Expected 1 or 2.` }
  }
  if (!validateV2(json)) return { ok: false, message: schemaMessage(validateV2.errors) }
  const checked = checkV2(json as unknown as SystemDescription)
  if ('message' in checked) return { ok: false, message: checked.message }
  return { ok: true, doc: checked.doc, migrated: false }
}
