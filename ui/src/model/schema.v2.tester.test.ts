/* eslint-disable @typescript-eslint/no-explicit-any */
// Independent tester checks for P2-T1 (card t_37d9925f). Written without
// reusing the developer's helpers: directory-driven fixtures, own G1-G3.
import { readdirSync, readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { ERROR_CODES, SCHEMA_VERSION, WARNING_CODES } from './schema'

const root = `${process.cwd()}/..`
const load = (p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8'))
const reqSchema = load('schema/system-description.v2.schema.json')
const resSchema = load('schema/calculation-result.v2.schema.json')
const resSchemaV3 = load('schema/calculation-result.v3.schema.json')
const v1Schema = load('schema/system-description.v1.schema.json')
const ajv = () => new Ajv2020({ strict: true, allErrors: true })
const vReq = ajv().compile(reqSchema)
const vRes = ajv().compile(resSchema)
const vV1 = ajv().compile(v1Schema)

const files = (dir: string) =>
  readdirSync(`${root}/schema/examples/${dir}`)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ name: f, doc: load(`schema/examples/${dir}/${f}`) }))

type Pt = { x: number; y: number }
type End = { id: string; port?: 'in' | 'out' }

function geometryProblems(doc: any): string[] {
  const out: string[] = []
  const pos = new Map<string, { x: number; y: number; comp: boolean }>()
  for (const c of doc.components) pos.set(c.id, { ...c.position, comp: true })
  for (const n of doc.nodes) pos.set(n.id, { ...n.position, comp: false })
  const anchor = (e: End): Pt => {
    const p = pos.get(e.id)!
    if (!p.comp) return { x: p.x, y: p.y }
    return { x: p.x + (e.port === 'out' ? 2 : -2), y: p.y }
  }
  for (const p of doc.pipes) {
    const r: Pt[] = p.route
    for (let i = 1; i < r.length; i++) {
      const dx = r[i].x !== r[i - 1].x
      const dy = r[i].y !== r[i - 1].y
      if (dx === dy) out.push(`${p.id} G1 seg ${i}`)
    }
    for (let i = 1; i + 1 < r.length; i++) {
      const sameX = r[i - 1].x === r[i].x && r[i].x === r[i + 1].x
      const sameY = r[i - 1].y === r[i].y && r[i].y === r[i + 1].y
      if (sameX || sameY) out.push(`${p.id} G2 pt ${i}`)
    }
    if (p.a) {
      const a = anchor(p.a)
      if (a.x !== r[0].x || a.y !== r[0].y) out.push(`${p.id} G3 a`)
    }
    if (p.b) {
      const b = anchor(p.b)
      const l = r[r.length - 1]
      if (b.x !== l.x || b.y !== l.y) out.push(`${p.id} G3 b`)
    }
  }
  return out
}

describe('tester: AC1 fixtures x v2 request schema (directory driven)', () => {
  const valid = files('v2/valid')
  const engineInvalid = files('v2/engine-invalid')
  const invalid = files('v2/invalid')

  it('has the counts promised by PLAN 14.6', () => {
    expect(valid).toHaveLength(8)
    expect(engineInvalid).toHaveLength(6)
    expect(invalid).toHaveLength(8)
  })
  it.each([...valid, ...engineInvalid])('accepts $name', ({ doc }) => {
    expect(vReq(doc), JSON.stringify(vReq.errors)).toBe(true)
    expect(doc.version).toBe(2)
  })
  it.each(invalid)('rejects $name', ({ doc }) => {
    expect(vReq(doc)).toBe(false)
  })
  it('v1 fixtures still pass the v1 schema and fail it when invalid', () => {
    const v1v = files('valid')
    const v1i = files('invalid')
    expect(v1v).toHaveLength(6)
    expect(v1i).toHaveLength(9)
    for (const f of v1v) expect(vV1(f.doc), f.name).toBe(true)
    for (const f of v1i) expect(vV1(f.doc), f.name).toBe(false)
  })
  it('v1 valid docs are not v2 docs and the reverse', () => {
    for (const f of files('valid')) expect(vReq(f.doc), f.name).toBe(false)
    for (const f of [...valid, ...engineInvalid]) expect(vV1(f.doc), f.name).toBe(false)
  })
})

describe('tester: AC2 G1-G3 on every valid and engine-invalid fixture', () => {
  it.each([...files('v2/valid'), ...files('v2/engine-invalid')])(
    '$name satisfies G1-G3',
    ({ doc }) => {
      expect(geometryProblems(doc)).toEqual([])
    },
  )
  it('my checker detects a diagonal, a collinear point and a wrong anchor', () => {
    const base = files('v2/valid').find((f) => f.name === 'single-loop.json')!.doc
    const mut = (fn: (d: any) => void) => {
      const d = structuredClone(base)
      fn(d)
      return geometryProblems(d)
    }
    expect(mut((d) => (d.pipes[0].route[1].y = 12)).join()).toContain('G1')
    expect(mut((d) => d.pipes[0].route.splice(1, 0, { x: 15, y: 11 })).join()).toContain('G2')
    expect(mut((d) => (d.pipes[0].route[0].x = 8)).join()).toContain('G3')
  })
})

describe('tester: AC3 code lists', () => {
  it('ERROR_CODES / WARNING_CODES equal the schema enums, order independent', () => {
    expect(ERROR_CODES).toHaveLength(29)
    expect(WARNING_CODES).toHaveLength(4)
    // every TS code appears as a schema enum member and the counts match
    // (the TS lists follow the v3 result schema)
    const enums: string[][] = []
    const collect = (o: any) => {
      if (o && typeof o === 'object') {
        if (Array.isArray(o.enum) && o.enum.every((x: unknown) => typeof x === 'string')) enums.push(o.enum)
        Object.values(o).forEach(collect)
      }
    }
    collect(resSchemaV3)
    const errEnum = enums.find((e) => e.includes('pipe_open_end') && e.includes('no_source'))!
    const warnEnum = enums.find((e) => e.includes('mode_conflict'))!
    expect([...ERROR_CODES].sort()).toEqual([...errEnum].sort())
    expect([...WARNING_CODES].sort()).toEqual([...warnEnum].sort())
    expect(new Set([...ERROR_CODES, ...WARNING_CODES]).size).toBe(33)
  })
  it('SCHEMA_VERSION is 3', () => expect(SCHEMA_VERSION).toBe(3))
})

describe('tester: AC4 v2 result', () => {
  const ac5 = load('schema/examples/v2/results/ac5.result.json')
  it('ac5 result validates, version 2, every pipe has direction a_to_b|b_to_a', () => {
    expect(vRes(ac5), JSON.stringify(vRes.errors)).toBe(true)
    expect(ac5.version).toBe(2)
    const pipes = Object.values(ac5.results).filter((r: any) => r.kind === 'pipe') as any[]
    expect(pipes).toHaveLength(8)
    for (const p of pipes) expect(['a_to_b', 'b_to_a']).toContain(p.direction)
  })
  it('rejects missing or bogus direction and version 1', () => {
    const id = Object.keys(ac5.results).find((k) => ac5.results[k].kind === 'pipe')!
    const noDir = structuredClone(ac5)
    delete noDir.results[id].direction
    expect(vRes(noDir)).toBe(false)
    const bad = structuredClone(ac5)
    bad.results[id].direction = 'forward'
    expect(vRes(bad)).toBe(false)
    const v1 = structuredClone(ac5)
    v1.version = 1
    expect(vRes(v1)).toBe(false)
  })
  it('invalid.result.json validates', () => {
    expect(vRes(load('schema/examples/v2/results/invalid.result.json'))).toBe(true)
  })
})

describe('tester: AC5 SCHEMA.md vs both v2 schemas', () => {
  const md = readFileSync(`${root}/docs/SCHEMA.md`, 'utf8')
  const props = (schema: any) => {
    const names = new Set<string>()
    const walk = (o: any) => {
      if (o && typeof o === 'object') {
        if (o.properties) Object.keys(o.properties).forEach((k) => names.add(k))
        Object.values(o).forEach(walk)
      }
    }
    walk(schema)
    return [...names]
  }
  it.each([
    ['request', reqSchema],
    ['result', resSchema],
  ])('every %s schema property is mentioned in backticks', (_n, s) => {
    for (const p of props(s)) expect(md, p).toContain('`' + p + '`')
  })
  it('every error and warning code is mentioned in backticks', () => {
    for (const c of [...ERROR_CODES, ...WARNING_CODES]) expect(md, c).toContain('`' + c + '`')
  })
  it('lists every fixture file', () => {
    for (const d of ['valid', 'engine-invalid', 'invalid', 'results'])
      for (const f of files(`v2/${d}`)) expect(md, `${d}/${f.name}`).toContain(f.name)
  })
  it('states the engine-invalid expected code next to each file', () => {
    const exp: Record<string, string> = {
      'open-end.json': 'pipe_open_end',
      'two-out-ports.json': 'direction_conflict',
      'junction-only-receives.json': 'node_no_outlet',
      'junction-dead-end.json': 'junction_dead_end',
      'parallel-sources-header.json': 'flow_undetermined',
      'no-source.json': 'no_source',
    }
    for (const [f, code] of Object.entries(exp)) {
      const row = md.split('\n').find((l) => l.includes(`engine-invalid/${f}`))
      expect(row, f).toBeDefined()
      expect(row).toContain(code)
    }
  })
})

describe('tester: schema edge cases', () => {
  const base = () => structuredClone(files('v2/valid').find((f) => f.name === 'single-loop.json')!.doc)
  it('coordinate range boundaries', () => {
    const d = base()
    d.components[0].position.x = 1000000
    d.components[0].position.y = -1000000
    expect(vReq(d)).toBe(true)
    d.components[0].position.x = 1000001
    expect(vReq(d)).toBe(false)
  })
  it('rejects fractional, string and NaN-like route coordinates', () => {
    for (const v of [1.5, '3', null]) {
      const d = base()
      d.pipes[0].route[0].x = v
      expect(vReq(d), String(v)).toBe(false)
    }
  })
  it('rejects a one-point route and an empty route; accepts open ends', () => {
    const d = base()
    d.pipes[0].route = [d.pipes[0].route[0]]
    expect(vReq(d)).toBe(false)
    const e = base()
    delete e.pipes[1].b
    expect(vReq(e)).toBe(true)
    delete e.pipes[1].a
    expect(vReq(e)).toBe(true)
  })
  it('rejects version 1, 3 and "2"', () => {
    for (const v of [1, 3, '2']) {
      const d = base()
      d.version = v
      expect(vReq(d), String(v)).toBe(false)
    }
  })
  it('rejects uppercase and 3-digit colors; accepts a lowercase 6-digit one', () => {
    for (const [c, ok] of [['#FF0000', false], ['#f00', false], ['#ff0000', true]] as const) {
      const d = base()
      d.components[0].color = c
      expect(vReq(d), c).toBe(ok)
    }
  })
})
