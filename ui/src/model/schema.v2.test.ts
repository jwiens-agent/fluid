import { existsSync, readdirSync, readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import {
  AIRFLOW_MODES,
  ERROR_CODES,
  SCHEMA_VERSION,
  WARNING_CODES,
  type CalculationResult,
  type PipeEnd,
  type GridPoint,
  type SystemDescription,
} from './schema'
import type { SystemDescription as SystemDescriptionV1 } from './schemaV1'

// Vitest runs with cwd = ui/, the shared contract lives one level up.
const schemaDir = `${process.cwd()}/../schema`
const docsDir = `${process.cwd()}/../docs`
const v2Dir = `${schemaDir}/examples/v2`

type Dir = 'valid' | 'engine-invalid' | 'invalid' | 'results'

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function fixtures(dir: Dir): [string, unknown][] {
  const full = `${v2Dir}/${dir}`
  return readdirSync(full)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => [f, readJson(`${full}/${f}`)])
}

function fixture(dir: Dir, name: string): unknown {
  return readJson(`${v2Dir}/${dir}/${name}`)
}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T
}

const requestSchema = readJson(`${schemaDir}/system-description.v2.schema.json`)
const resultSchema = readJson(`${schemaDir}/calculation-result.v2.schema.json`)
const requestSchemaV3 = readJson(`${schemaDir}/system-description.v3.schema.json`)
const resultSchemaV3 = readJson(`${schemaDir}/calculation-result.v3.schema.json`)
/** The six codes added in v3 (not in the v2 result schema). */
const V3_NEW_CODES = [
  'setpoint_wrong_side',
  'room_dt_too_small',
  'coil_capacity_exceeded',
  'coil_water_temp_unusable',
  'coil_no_air_flow',
  'airside_coils_in_series',
]

function compile(schema: unknown) {
  // Strict mode on: an unknown keyword or a loose schema fails loudly.
  return new Ajv2020({ strict: true, allErrors: true }).compile(schema as object)
}

const validateRequest = compile(requestSchema)
const validateResult = compile(resultSchema)

// ------------------------------------------------------------ G1-G3 helper

/** Anchor of a pipe end: component `in` = (x-2, y), `out` = (x+2, y), junction = position. */
function anchorOf(doc: SystemDescription, end: PipeEnd): GridPoint {
  const comp = doc.components.find((c) => c.id === end.id)
  if (comp) {
    const dx = end.port === 'in' ? -2 : 2
    return { x: comp.position.x + dx, y: comp.position.y }
  }
  const node = doc.nodes.find((n) => n.id === end.id)
  if (!node) throw new Error(`unknown end ${end.id}`)
  return { ...node.position }
}

/** Returns the list of violated geometry invariants (G1, G2, G3) of every pipe route. */
export function geometryProblems(doc: SystemDescription): string[] {
  const problems: string[] = []
  for (const pipe of doc.pipes) {
    const r = pipe.route
    // G1: consecutive points differ in exactly one coordinate.
    for (let i = 1; i < r.length; i++) {
      const dx = r[i].x !== r[i - 1].x
      const dy = r[i].y !== r[i - 1].y
      if (dx === dy) problems.push(`G1 ${pipe.id} segment ${i}`)
    }
    // G2: no point sits between two collinear neighbours.
    for (let i = 1; i < r.length - 1; i++) {
      const sameX = r[i - 1].x === r[i].x && r[i].x === r[i + 1].x
      const sameY = r[i - 1].y === r[i].y && r[i].y === r[i + 1].y
      if (sameX || sameY) problems.push(`G2 ${pipe.id} point ${i}`)
    }
    // G3: the route starts and ends on the anchors of the connected ends.
    if (pipe.a) {
      const p = anchorOf(doc, pipe.a)
      if (r[0].x !== p.x || r[0].y !== p.y) problems.push(`G3 ${pipe.id} start`)
    }
    if (pipe.b) {
      const p = anchorOf(doc, pipe.b)
      const last = r[r.length - 1]
      if (last.x !== p.x || last.y !== p.y) problems.push(`G3 ${pipe.id} end`)
    }
  }
  return problems
}

// ------------------------------------------------------------------ tests

describe('v2 schemas compile', () => {
  it('both schemas are draft 2020-12 and compile under ajv strict mode', () => {
    for (const s of [requestSchema, resultSchema]) {
      expect((s as { $schema: string }).$schema).toBe('https://json-schema.org/draft/2020-12/schema')
    }
    expect(typeof validateRequest).toBe('function')
    expect(typeof validateResult).toBe('function')
  })

  it('the v2 schemas keep version const 2; SCHEMA_VERSION is 4 and matches the v4 schema const', () => {
    const v = (requestSchema as { properties: { version: { const: number } } }).properties.version
    expect(v.const).toBe(2)
    const rv = (resultSchema as { properties: { version: { const: number } } }).properties.version
    expect(rv.const).toBe(2)
    expect(SCHEMA_VERSION).toBe(4)
    const v3 = (requestSchemaV3 as { properties: { version: { const: number } } }).properties.version
    expect(v3.const).toBe(3) // L87: the v3 file keeps its own version; SCHEMA_VERSION is now 4
    const rv3 = (resultSchemaV3 as { properties: { version: { const: number } } }).properties.version
    expect(rv3.const).toBe(3)
  })
})

describe('v2 fixture set', () => {
  const names = (dir: Dir) => fixtures(dir).map(([n]) => n)

  it('has exactly the PLAN 14.6 valid fixtures', () => {
    expect(names('valid')).toEqual(
      [
        'ac5-backwards.json',
        'ac5-bent.json',
        'ac5-parallel-coils.json',
        'boiler-chiller-series.json',
        'chiller-parallel.json',
        'series-coils.json',
        'single-loop.json',
        'two-loops.json',
      ].sort(),
    )
  })

  it('has exactly the PLAN 14.6 engine-invalid fixtures', () => {
    expect(names('engine-invalid')).toEqual(
      [
        'junction-dead-end.json',
        'junction-only-receives.json',
        'no-source.json',
        'open-end.json',
        'parallel-sources-header.json',
        'two-out-ports.json',
      ].sort(),
    )
  })

  it('has exactly the PLAN 14.6 invalid fixtures', () => {
    expect(names('invalid')).toEqual(
      [
        'bad-color.json',
        'bad-version-string.json',
        'color-on-junction.json',
        'fractional-position.json',
        'null-end.json',
        'route-one-point.json',
        'unknown-field.json',
        'v1-from-field.json',
      ].sort(),
    )
  })

  it('has the two result fixtures', () => {
    expect(names('results')).toEqual(['ac5.result.json', 'invalid.result.json'])
  })
})

describe('v2 request fixtures against the schema (AC1)', () => {
  it.each(fixtures('valid'))('valid/%s passes', (_name, doc) => {
    const ok = validateRequest(doc)
    expect(validateRequest.errors ?? []).toEqual([])
    expect(ok).toBe(true)
    expect((doc as unknown as { version: number }).version).toBe(2)
  })

  it.each(fixtures('engine-invalid'))('engine-invalid/%s passes the schema', (_name, doc) => {
    const ok = validateRequest(doc)
    expect(validateRequest.errors ?? []).toEqual([])
    expect(ok).toBe(true)
  })

  it.each(fixtures('invalid'))('invalid/%s fails the schema', (_name, doc) => {
    expect(validateRequest(doc)).toBe(false)
    expect((validateRequest.errors ?? []).length).toBeGreaterThan(0)
  })

  it('rejects each v2-specific defect for the stated reason', () => {
    const reason = (name: string) => {
      validateRequest(fixture('invalid', name))
      return (validateRequest.errors ?? []).map((e) => `${e.instancePath} ${e.keyword}`)
    }
    expect(reason('fractional-position.json')).toContain('/components/0/position/x type')
    expect(reason('route-one-point.json')).toContain('/pipes/0/route minItems')
    expect(reason('bad-color.json')).toContain('/pipes/0/color pattern')
    expect(reason('color-on-junction.json')).toContain('/nodes/0 additionalProperties')
    expect(reason('null-end.json')).toContain('/pipes/1/b type')
    expect(reason('v1-from-field.json')).toContain('/pipes/0 additionalProperties')
    expect(reason('unknown-field.json')).toContain('/components/0/parameters additionalProperties')
    expect(reason('bad-version-string.json')).toContain('/version type')
  })

  it('accepts the optional v2 fields and open ends', () => {
    const base = fixture('valid', 'single-loop.json') as SystemDescription
    const doc = clone(base)
    doc.components[0].color = '#00ff7f'
    doc.pipes[0].color = '#000000'
    delete doc.pipes[1].b // an open end
    expect(validateRequest(doc)).toBe(true)
    delete doc.pipes[1].a
    expect(validateRequest(doc), 'both ends open').toBe(true)
  })

  it('accepts either port at either end', () => {
    const doc = clone(fixture('valid', 'single-loop.json') as SystemDescription)
    doc.pipes[0].a = { id: 'B1', port: 'in' }
    doc.pipes[0].b = { id: 'C1', port: 'out' }
    expect(validateRequest(doc)).toBe(true)
  })

  it('enforces the value rules that the schema can express', () => {
    const base = fixture('valid', 'single-loop.json') as SystemDescription
    const edits: [string, (d: SystemDescription) => void][] = [
      ['version 1', (d) => ((d as { version: number }).version = 1)],
      ['version 3', (d) => ((d as { version: number }).version = 3)],
      ['x too big', (d) => (d.components[0].position.x = 1_000_001)],
      ['y too small', (d) => (d.components[0].position.y = -1_000_001)],
      ['fractional route point', (d) => (d.pipes[0].route[0].y = 11.5)],
      ['uppercase colour', (d) => (d.components[0].color = '#E5484D')],
      ['short colour', (d) => (d.components[0].color = '#fff')],
      ['colour without #', (d) => (d.components[0].color = 'e5484d')],
      ['bad port name', (d) => ((d.pipes[0].a as { port: string }).port = 'side')],
      ['missing route', (d) => delete (d.pipes[0] as Partial<(typeof d.pipes)[0]>).route],
      ['empty route', (d) => (d.pipes[0].route = [])],
      ['bad end id', (d) => (d.pipes[0].a = { id: '1B', port: 'out' })],
      ['supply 250.1', (d) => ((d.components[0].parameters as { supply_temp_f: number }).supply_temp_f = 250.1)],
      ['dt 0', (d) => ((d.components[1].parameters as { dt_f: number }).dt_f = 0)],
      ['missing nodes', (d) => delete (d as Partial<SystemDescription>).nodes],
      ['extra route-point field', (d) => ((d.pipes[0].route[0] as unknown as Record<string, number>).z = 0)],
    ]
    for (const [label, edit] of edits) {
      const doc = clone(base)
      edit(doc)
      expect(validateRequest(doc), label).toBe(false)
    }
  })

  it('accepts the grid coordinate boundaries', () => {
    for (const v of [-1_000_000, 1_000_000, 0]) {
      const doc = clone(fixture('valid', 'single-loop.json') as SystemDescription)
      doc.components[0].position.x = v
      expect(validateRequest(doc), String(v)).toBe(true)
    }
  })
})

describe('v1 fixtures still pass the v1 schema (AC1)', () => {
  const v1Schema = readJson(`${schemaDir}/system-description.v1.schema.json`)
  const validateV1 = compile(v1Schema)
  const v1Valid = readdirSync(`${schemaDir}/examples/valid`).filter((f) => f.endsWith('.json'))
  const v1Invalid = readdirSync(`${schemaDir}/examples/invalid`).filter((f) => f.endsWith('.json'))

  it('has v1 fixtures to check', () => {
    expect(v1Valid.length).toBe(6)
    expect(v1Invalid.length).toBe(9)
  })

  it.each(v1Valid)('v1 valid/%s passes the v1 schema', (f) => {
    expect(validateV1(readJson(`${schemaDir}/examples/valid/${f}`))).toBe(true)
  })

  it.each(v1Invalid)('v1 invalid/%s fails the v1 schema', (f) => {
    expect(validateV1(readJson(`${schemaDir}/examples/invalid/${f}`))).toBe(false)
  })

  it('a v1 document does not pass the v2 schema and vice versa', () => {
    for (const f of v1Valid) {
      expect(validateRequest(readJson(`${schemaDir}/examples/valid/${f}`)), f).toBe(false)
    }
    for (const [n, doc] of fixtures('valid')) {
      expect(validateV1(doc), n).toBe(false)
    }
  })
})

describe('migrated valid fixtures follow the PLAN 14.5 rules', () => {
  const v1Valid = readdirSync(`${schemaDir}/examples/valid`).filter((f) => f.endsWith('.json'))

  it.each(v1Valid)('v2 valid/%s keeps the v1 content and converts positions', (f) => {
    const v1 = readJson(`${schemaDir}/examples/valid/${f}`) as SystemDescriptionV1
    const v2 = fixture('valid', f) as SystemDescription
    expect(v2.components.map((c) => c.id)).toEqual(v1.components.map((c) => c.id))
    v1.components.forEach((c, i) => {
      const m = v2.components[i]
      expect(m.type).toBe(c.type)
      expect(m.name).toBe(c.name)
      expect(m.parameters).toEqual(c.parameters)
      expect(m.position).toEqual({ x: Math.round(c.position.x / 20) + 2, y: Math.round(c.position.y / 20) + 1 })
      expect('color' in m).toBe(false)
    })
    expect(v2.nodes.map((n) => n.id)).toEqual(v1.nodes.map((n) => n.id))
    v1.nodes.forEach((n, i) => {
      expect(v2.nodes[i].position).toEqual({ x: Math.round(n.position.x / 20), y: Math.round(n.position.y / 20) })
    })
    expect(v2.pipes.map((p) => p.id)).toEqual(v1.pipes.map((p) => p.id))
    v1.pipes.forEach((p, i) => {
      expect(v2.pipes[i].a).toEqual(p.from)
      expect(v2.pipes[i].b).toEqual(p.to)
      expect('color' in v2.pipes[i]).toBe(false)
    })
  })

  it('never writes -0', () => {
    for (const [name] of fixtures('valid')) {
      expect(readFileSync(`${v2Dir}/valid/${name}`, 'utf8'), name).not.toContain('-0,')
      expect(readFileSync(`${v2Dir}/valid/${name}`, 'utf8'), name).not.toMatch(/-0\s/)
    }
  })

  it('ac5-backwards is ac5 with every pipe flipped', () => {
    const a = fixture('valid', 'ac5-parallel-coils.json') as SystemDescription
    const b = fixture('valid', 'ac5-backwards.json') as SystemDescription
    expect(b.components).toEqual(a.components)
    expect(b.nodes).toEqual(a.nodes)
    a.pipes.forEach((p, i) => {
      expect(b.pipes[i].a).toEqual(p.b)
      expect(b.pipes[i].b).toEqual(p.a)
      expect(b.pipes[i].route).toEqual([...p.route].reverse())
    })
  })

  it('ac5-bent has routes with at least three bends and colours', () => {
    const d = fixture('valid', 'ac5-bent.json') as SystemDescription
    const bends = (r: GridPoint[]) => r.length - 2
    expect(d.pipes.filter((p) => bends(p.route) >= 3).length).toBeGreaterThanOrEqual(4)
    expect(d.components.some((c) => c.color)).toBe(true)
    expect(d.pipes.some((p) => p.color)).toBe(true)
  })
})

describe('geometry invariants G1-G3 (AC2)', () => {
  const geometryFixtures = [...fixtures('valid'), ...fixtures('engine-invalid')]

  it.each(geometryFixtures)('%s satisfies G1-G3', (_name, doc) => {
    expect(geometryProblems(doc as SystemDescription)).toEqual([])
  })

  it('open-end.json really has an open end, and the other engine-invalid files have none', () => {
    for (const [name, doc] of fixtures('engine-invalid')) {
      const open = (doc as SystemDescription).pipes.some((p) => !p.a || !p.b)
      expect(open, name).toBe(name === 'open-end.json')
    }
  })

  it('the helper detects each kind of violation', () => {
    const base = fixture('valid', 'single-loop.json') as SystemDescription
    const withRoute = (route: GridPoint[]) => {
      const d = clone(base)
      d.pipes[0].route = route
      return geometryProblems(d)
    }
    // P1 runs (9,11) -> (20,11).
    expect(withRoute([{ x: 9, y: 11 }, { x: 20, y: 11 }])).toEqual([])
    expect(withRoute([{ x: 9, y: 11 }, { x: 20, y: 12 }, { x: 20, y: 11 }]).join()).toContain('G1')
    expect(withRoute([{ x: 9, y: 11 }, { x: 9, y: 11 }, { x: 20, y: 11 }]).join()).toContain('G1')
    expect(withRoute([{ x: 9, y: 11 }, { x: 15, y: 11 }, { x: 20, y: 11 }]).join()).toContain('G2')
    expect(withRoute([{ x: 9, y: 11 }, { x: 25, y: 11 }, { x: 20, y: 11 }]).join()).toContain('G2')
    expect(withRoute([{ x: 10, y: 11 }, { x: 20, y: 11 }]).join()).toContain('G3 P1 start')
    expect(withRoute([{ x: 9, y: 11 }, { x: 21, y: 11 }]).join()).toContain('G3 P1 end')
  })

  it('does not check G3 for an open end', () => {
    const d = clone(fixture('engine-invalid', 'open-end.json') as SystemDescription)
    expect(geometryProblems(d)).toEqual([])
    d.pipes[1].route[1] = { x: 99, y: d.pipes[1].route[1].y }
    expect(geometryProblems(d)).toEqual([])
  })
})

describe('v2 result schema and fixtures (AC4)', () => {
  it.each(fixtures('results'))('results/%s passes the result schema', (_name, doc) => {
    const ok = validateResult(doc)
    expect(validateResult.errors ?? []).toEqual([])
    expect(ok).toBe(true)
  })

  it('ac5.result.json is version 2, ok, and every pipe has a direction', () => {
    const r = fixture('results', 'ac5.result.json') as CalculationResult
    expect(r.version).toBe(2)
    expect(r.status).toBe('ok')
    const pipes = Object.entries(r.results).filter(([, v]) => v.kind === 'pipe')
    expect(pipes.map(([id]) => id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'])
    for (const [id, v] of pipes) {
      expect(['a_to_b', 'b_to_a'], id).toContain((v as { direction?: string }).direction)
    }
  })

  it('ac5.result.json carries the section 5 numbers', () => {
    const r = fixture('results', 'ac5.result.json') as CalculationResult
    const boiler = r.results.B1
    if (boiler.kind !== 'boiler') throw new Error('B1 should be a boiler')
    expect(boiler.mass_flow_lb_hr).toBeCloseTo(8151.102, 3)
    expect(boiler.gpm).toBeCloseTo(16.7734, 4)
    expect(boiler.inlet_temp_f).toBeCloseTo(164.6938, 4)
    const c1 = r.results.C1
    if (c1.kind !== 'coil') throw new Error('C1 should be a coil')
    expect(c1.mass_flow_lb_hr).toBeCloseTo(2994.925, 3)
    expect(c1.gpm).toBeCloseTo(6.163, 4)
  })

  it('ac5.result.json has one result for every object of the ac5 request', () => {
    const r = fixture('results', 'ac5.result.json') as CalculationResult
    const d = fixture('valid', 'ac5-parallel-coils.json') as SystemDescription
    const ids = [...d.components, ...d.nodes, ...d.pipes].map((o) => o.id).sort()
    expect(Object.keys(r.results).sort()).toEqual(ids)
  })

  it('invalid.result.json uses the new v2 codes', () => {
    const r = fixture('results', 'invalid.result.json') as CalculationResult
    expect(r.status).toBe('invalid')
    expect(r.errors.map((e) => e.code)).toEqual(['pipe_open_end', 'direction_conflict', 'junction_dead_end'])
  })

  it('requires direction on every pipe result and allows only a_to_b / b_to_a', () => {
    const r = clone(fixture('results', 'ac5.result.json') as CalculationResult)
    expect(validateResult(r)).toBe(true)
    const noDir = clone(r)
    delete (noDir.results.P1 as { direction?: string }).direction
    expect(validateResult(noDir), 'no direction').toBe(false)
    const badDir = clone(r)
    ;(badDir.results.P1 as { direction: string }).direction = 'forward'
    expect(validateResult(badDir), 'bad direction').toBe(false)
    const b2a = clone(r)
    ;(b2a.results.P1 as { direction: string }).direction = 'b_to_a'
    expect(validateResult(b2a), 'b_to_a').toBe(true)
    const onComponent = clone(r)
    ;(onComponent.results.B1 as unknown as { direction: string }).direction = 'a_to_b'
    expect(validateResult(onComponent), 'direction on a component').toBe(false)
  })

  it('enforces the status rules, the version and the closed code lists', () => {
    const issue = (code: string) => ({ code, message: 'm', object_id: null, field: null, related_ids: [] })
    const ok = { version: 2, status: 'ok', results: {}, errors: [], warnings: [] }
    expect(validateResult(ok)).toBe(true)
    expect(validateResult({ ...ok, version: 1 }), 'version 1').toBe(false)
    expect(validateResult({ ...ok, errors: [issue('no_source')] }), 'ok with errors').toBe(false)
    expect(validateResult({ ...ok, status: 'invalid' }), 'invalid without errors').toBe(false)
    const invalid = { ...ok, status: 'invalid', errors: [issue('pipe_open_end')] }
    expect(validateResult(invalid)).toBe(true)
    expect(validateResult({ ...invalid, errors: [issue('made_up')] }), 'unknown code').toBe(false)
    expect(validateResult({ ...ok, warnings: [issue('no_source')] }), 'error code as warning').toBe(false)
    expect(validateResult({ ...ok, warnings: [issue('mode_conflict')] })).toBe(true)
    expect(
      validateResult({
        ...invalid,
        results: { P1: { kind: 'pipe', direction: 'a_to_b', mass_flow_lb_hr: 1, gpm: 1, temp_f: 1 } },
      }),
      'invalid with results',
    ).toBe(false)
  })
})

describe('issue codes (AC3)', () => {
  type Def = { allOf: [unknown, { properties: { code: { enum: string[] } } }] }
  const defs = (resultSchema as { $defs: Record<string, Def> }).$defs
  const errorEnum = defs.errorIssue.allOf[1].properties.code.enum
  const warningEnum = defs.warningIssue.allOf[1].properties.code.enum

  const defs3 = (resultSchemaV3 as { $defs: Record<string, Def> }).$defs
  const errorEnum3 = defs3.errorIssue.allOf[1].properties.code.enum
  const warningEnum3 = defs3.warningIssue.allOf[1].properties.code.enum

  it('TS error codes equal the v3 schema error enum', () => {
    expect([...ERROR_CODES]).toEqual(errorEnum3)
  })

  it('TS warning codes equal the v3 schema warning enum', () => {
    expect([...WARNING_CODES]).toEqual(warningEnum3)
  })

  it('the TS error codes minus the six v3 codes equal the v2 schema error enum', () => {
    expect([...ERROR_CODES].filter((c) => !V3_NEW_CODES.includes(c))).toEqual(errorEnum)
    expect(errorEnum3.filter((c) => !errorEnum.includes(c)).sort()).toEqual([...V3_NEW_CODES].sort())
    // The seventh v3 code is a warning (PLAN 67.4.3): v3 warnings = v2 warnings + room_setpoint_missed.
    expect(warningEnum3).toEqual([...warningEnum, 'room_setpoint_missed'])
  })

  it('has 29 error codes, 4 warning codes and 33 distinct codes in all', () => {
    expect(ERROR_CODES).toHaveLength(29)
    expect(WARNING_CODES).toHaveLength(4)
    expect(new Set([...ERROR_CODES, ...WARNING_CODES]).size).toBe(33)
  })

  it('the TS airflow modes equal the request and result schema enums (PLAN 67.4.2)', () => {
    type Props = Record<string, { enum: string[] }>
    const reqProps = (
      requestSchemaV3 as { $defs: { room: { properties: { parameters: { properties: Props } } } } }
    ).$defs.room.properties.parameters.properties
    const resProps = (resultSchemaV3 as { $defs: { roomResult: { properties: Props } } }).$defs.roomResult.properties
    expect([...AIRFLOW_MODES]).toEqual(['calculated', 'user', 'transfer'])
    expect(reqProps.airflow_mode.enum).toEqual([...AIRFLOW_MODES])
    expect(resProps.airflow_mode.enum).toEqual([...AIRFLOW_MODES])
  })

  it('adds exactly the three new codes to the v1 list', () => {
    const v1 = readJson(`${schemaDir}/calculation-result.v1.schema.json`) as { $defs: Record<string, Def> }
    const v1Errors = v1.$defs.errorIssue.allOf[1].properties.code.enum
    expect(errorEnum.filter((c) => !v1Errors.includes(c)).sort()).toEqual([
      'direction_conflict',
      'junction_dead_end',
      'pipe_open_end',
    ])
    expect(v1Errors.filter((c) => !errorEnum.includes(c))).toEqual([])
    expect(warningEnum).toEqual(v1.$defs.warningIssue.allOf[1].properties.code.enum)
  })
})

describe('docs/SCHEMA.md covers the v2 contract (AC5)', () => {
  const md = readFileSync(`${docsDir}/SCHEMA.md`, 'utf8')

  /** Every property name that appears anywhere in a schema's `properties` maps. */
  function propertyNames(node: unknown, out = new Set<string>()): Set<string> {
    if (Array.isArray(node)) node.forEach((n) => propertyNames(n, out))
    else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (k === 'properties' && v && typeof v === 'object') {
          Object.keys(v).forEach((p) => out.add(p))
        }
        propertyNames(v, out)
      }
    }
    return out
  }

  it('mentions every field of both v2 schemas', () => {
    for (const schema of [requestSchema, resultSchema]) {
      for (const field of propertyNames(schema)) {
        expect(md, `field ${field}`).toContain(`\`${field}\``)
      }
    }
  })

  it('mentions every error and warning code', () => {
    for (const code of [...ERROR_CODES, ...WARNING_CODES]) {
      expect(md, `code ${code}`).toContain(`\`${code}\``)
    }
  })

  it('states the geometry invariants and the version 1 mapping', () => {
    for (const s of ['G1', 'G2', 'G3', 'a_to_b', 'b_to_a', '26', '## 7. Version 1']) {
      expect(md, s).toContain(s)
    }
  })

  it('lists every v2 fixture file, and every engine-invalid file with its expected code', () => {
    for (const dir of ['valid', 'engine-invalid', 'invalid', 'results'] as const) {
      for (const [name] of fixtures(dir)) {
        expect(md, `${dir}/${name}`).toContain(`v2/${dir}/${name}`)
      }
    }
    const expected: Record<string, string> = {
      'open-end.json': 'pipe_open_end',
      'two-out-ports.json': 'direction_conflict',
      'junction-only-receives.json': 'node_no_outlet',
      'junction-dead-end.json': 'junction_dead_end',
      'parallel-sources-header.json': 'flow_undetermined',
      'no-source.json': 'no_source',
    }
    expect(Object.keys(expected).sort()).toEqual(fixtures('engine-invalid').map(([n]) => n).sort())
    for (const [name, code] of Object.entries(expected)) {
      const row = md.split('\n').find((l) => l.includes(`v2/engine-invalid/${name}`))
      expect(row, name).toBeDefined()
      expect(row, name).toContain(`\`${code}\``)
    }
  })

  it('the schema files named in the docs exist', () => {
    for (const f of ['system-description.v2.schema.json', 'calculation-result.v2.schema.json']) {
      expect(md).toContain(f)
      expect(existsSync(`${schemaDir}/${f}`)).toBe(true)
    }
  })
})
