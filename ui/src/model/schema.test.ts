import { readdirSync, readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, type SystemDescription } from './schemaV1'
import type { CalculationResult } from './schema'

// These are the version 1 contract tests: the v1 schemas and fixtures stay valid.
// The v2 contract is tested in `schema.v2.test.ts`.

// Vitest runs with cwd = ui/, the shared contract lives one level up.
const schemaDir = `${process.cwd()}/../schema`

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function fixtures(dir: 'valid' | 'invalid' | 'results'): [string, unknown][] {
  const full = `${schemaDir}/examples/${dir}`
  return readdirSync(full)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => [f, readJson(`${full}/${f}`)])
}

const requestSchema = readJson(`${schemaDir}/system-description.v1.schema.json`)
const resultSchema = readJson(`${schemaDir}/calculation-result.v1.schema.json`)

function compile(schema: unknown) {
  // Strict mode on: an unknown keyword or a loose schema fails loudly.
  return new Ajv2020({ strict: true, allErrors: true }).compile(schema as object)
}

const validateRequest = compile(requestSchema)
const validateResult = compile(resultSchema)

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T
}

describe('schemas compile', () => {
  it('both schemas are draft 2020-12 and compile under ajv strict mode', () => {
    expect((requestSchema as { $schema: string }).$schema).toBe(
      'https://json-schema.org/draft/2020-12/schema',
    )
    expect((resultSchema as { $schema: string }).$schema).toBe(
      'https://json-schema.org/draft/2020-12/schema',
    )
    expect(typeof validateRequest).toBe('function')
    expect(typeof validateResult).toBe('function')
  })
})

describe('request fixtures', () => {
  it('has every required valid fixture', () => {
    const names = fixtures('valid').map(([n]) => n)
    for (const want of [
      'single-loop.json',
      'ac5-parallel-coils.json',
      'chiller-parallel.json',
      'series-coils.json',
      'two-loops.json',
      'boiler-chiller-series.json',
    ]) {
      expect(names).toContain(want)
    }
  })

  it.each(fixtures('valid'))('valid/%s passes the request schema', (_name, doc) => {
    const ok = validateRequest(doc)
    expect(validateRequest.errors ?? []).toEqual([])
    expect(ok).toBe(true)
    expect((doc as SystemDescription).version).toBe(SCHEMA_VERSION)
  })

  it('has every required invalid fixture', () => {
    const names = fixtures('invalid').map(([n]) => n)
    for (const want of [
      'dt-zero.json',
      'negative-load.json',
      'missing-parameters.json',
      'unknown-field.json',
      'unknown-type.json',
      'bad-version.json',
      'pipe-from-in-port.json',
    ]) {
      expect(names).toContain(want)
    }
  })

  it.each(fixtures('invalid'))('invalid/%s fails the request schema', (_name, doc) => {
    expect(validateRequest(doc)).toBe(false)
    expect((validateRequest.errors ?? []).length).toBeGreaterThan(0)
  })

  it('rejects value-range violations the engine reports per object', () => {
    const base = fixtures('valid').find(([n]) => n === 'single-loop.json')![1] as SystemDescription
    const edits: [string, (d: SystemDescription) => void][] = [
      ['supply 31.9', (d) => ((d.components[0].parameters as { supply_temp_f: number }).supply_temp_f = 31.9)],
      ['supply 250.1', (d) => ((d.components[0].parameters as { supply_temp_f: number }).supply_temp_f = 250.1)],
      ['load 0', (d) => ((d.components[1].parameters as { load_btu_hr: number }).load_btu_hr = 0)],
      ['dt 0', (d) => ((d.components[1].parameters as { dt_f: number }).dt_f = 0)],
      ['bad id', (d) => (d.components[0].id = '1B')],
      ['name too long', (d) => (d.components[0].name = 'x'.repeat(65))],
      ['extra top-level field', (d) => ((d as unknown as Record<string, unknown>).extra = 1)],
      ['missing nodes', (d) => delete (d as Partial<SystemDescription>).nodes],
    ]
    for (const [label, edit] of edits) {
      const doc = clone(base)
      edit(doc)
      expect(validateRequest(doc), label).toBe(false)
    }
  })

  it('accepts the supply temperature boundaries 32 and 250', () => {
    for (const t of [32, 250]) {
      const doc = clone(fixtures('valid')[0][1]) as SystemDescription
      ;(doc.components[0].parameters as { supply_temp_f: number }).supply_temp_f = t
      expect(validateRequest(doc), String(t)).toBe(true)
    }
  })
})

describe('result fixtures', () => {
  it('has the ac5 result and an invalid result', () => {
    const all = fixtures('results')
    expect(all.map(([n]) => n)).toContain('ac5.result.json')
    expect(all.some(([, d]) => (d as CalculationResult).status === 'invalid')).toBe(true)
  })

  it.each(fixtures('results'))('results/%s passes the result schema', (_name, doc) => {
    const ok = validateResult(doc)
    expect(validateResult.errors ?? []).toEqual([])
    expect(ok).toBe(true)
  })

  it('ac5 result carries the section 5 numbers', () => {
    const r = fixtures('results').find(([n]) => n === 'ac5.result.json')![1] as CalculationResult
    expect(r.status).toBe('ok')
    const boiler = r.results.B1
    expect(boiler.kind).toBe('boiler')
    if (boiler.kind !== 'boiler') throw new Error('B1 should be a boiler')
    expect(boiler.mass_flow_lb_hr).toBeCloseTo(8151.102, 3)
    expect(boiler.gpm).toBeCloseTo(16.7734, 4)
    expect(boiler.inlet_temp_f).toBeCloseTo(164.6938, 4)
    const c1 = r.results.C1
    if (c1.kind !== 'coil') throw new Error('C1 should be a coil')
    expect(c1.mass_flow_lb_hr).toBeCloseTo(2994.925, 3)
    expect(c1.gpm).toBeCloseTo(6.163, 4)
  })

  it('enforces the status rules and the closed code lists', () => {
    const issue = (code: string) => ({
      code,
      message: 'm',
      object_id: null,
      field: null,
      related_ids: [],
    })
    const ok = { version: 1, status: 'ok', results: {}, errors: [], warnings: [] }
    expect(validateResult(ok)).toBe(true)
    expect(validateResult({ ...ok, errors: [issue('no_source')] }), 'ok with errors').toBe(false)
    expect(validateResult({ ...ok, status: 'invalid' }), 'invalid without errors').toBe(false)
    const invalid = { ...ok, status: 'invalid', errors: [issue('no_source')] }
    expect(validateResult(invalid)).toBe(true)
    expect(
      validateResult({
        ...invalid,
        results: { P1: { kind: 'pipe', mass_flow_lb_hr: 1, gpm: 1, temp_f: 1 } },
      }),
      'invalid with results',
    ).toBe(false)
    expect(validateResult({ ...ok, warnings: [issue('no_source')] }), 'error code as warning').toBe(false)
    expect(validateResult({ ...ok, warnings: [issue('mode_conflict')] })).toBe(true)
    expect(validateResult({ ...invalid, errors: [issue('made_up')] }), 'unknown code').toBe(false)
    expect(validateResult({ ...ok, version: 2 }), 'wrong version').toBe(false)
    expect(validateResult({ ...ok, results: { X1: { kind: 'valve' } } }), 'unknown kind').toBe(false)
  })
})

describe('issue codes', () => {
  type Def = { allOf: [unknown, { properties: { code: { enum: string[] } } }] }
  const defs = (resultSchema as { $defs: Record<string, Def> }).$defs

  it('v1 error codes are the closed list of 20 and warning codes the closed list of 3', () => {
    expect(defs.errorIssue.allOf[1].properties.code.enum).toHaveLength(20)
    expect(defs.warningIssue.allOf[1].properties.code.enum).toHaveLength(3)
  })

  it('has 23 distinct codes in total', () => {
    const all = [
      ...defs.errorIssue.allOf[1].properties.code.enum,
      ...defs.warningIssue.allOf[1].properties.code.enum,
    ]
    expect(new Set(all).size).toBe(23)
  })
})
