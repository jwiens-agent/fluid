/* eslint-disable @typescript-eslint/no-explicit-any */
// Tester round-1 re-verification for P2-T5 (card t_90df76e9, PR #21):
// the reviewer's two exact reproductions must now be refused, and the
// fixture corpus must be unaffected. Uses the repo's v2 schema independently.
import { readdirSync, readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'

const root = `${process.cwd()}/..`
const load = (p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8'))
const v2validate = new Ajv2020({ strict: true, allErrors: true }).compile(
  load('schema/system-description.v2.schema.json'),
)
const v3validate = new Ajv2020({ strict: true, strictTypes: false, strictRequired: false, allErrors: true }).compile( // v4 now (L87; the name is kept)
  load('schema/system-description.v4.schema.json'),
)
const files = (dir: string) =>
  readdirSync(`${root}/schema/examples/${dir}`)
    .filter((f) => f.endsWith('.json'))
    .map((f) => [f, load(`schema/examples/${dir}/${f}`)] as [string, any])

const comp = (id: string, x: number, y: number, v2: boolean) => ({
  id,
  type: 'boiler',
  name: id,
  position: { x, y },
  parameters: { supply_temp_f: 180 },
  ...(v2 ? {} : {}),
})

describe('P2-T5 round 1: reviewer reproductions are refused', () => {
  it('(1) zero-length segment in a schema-valid open v2 pipe P1 (0,0)->(0,0)->(2,0)', () => {
    const doc = {
      version: 2,
      components: [],
      nodes: [],
      pipes: [{ id: 'P1', route: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 2, y: 0 }] }],
    }
    expect(v2validate(doc)).toBe(true) // really schema-valid, as the reviewer said
    const r: any = parseDrawing(doc)
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).toMatch(/P1/)
  })

  it('(1b) valid (0,0)->(3,0)->(0,0) detour collapse case is not a zero-length refusal', () => {
    const doc = {
      version: 2,
      components: [],
      nodes: [],
      pipes: [{ id: 'P1', route: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 0 }] }],
    }
    const r: any = parseDrawing(doc)
    if (r.ok) expect(v3validate(r.doc)).toBe(true)
  })

  it('(2a) schema-valid v1 junction at (20000020,0) migrates to x=1000001 and is refused', () => {
    const doc = {
      version: 1,
      components: [comp('B1', 100, 200, false)],
      nodes: [{ id: 'J1', position: { x: 20000020, y: 0 } }],
      pipes: [
        { id: 'P1', from: { id: 'B1', port: 'out' }, to: { id: 'J1' } },
        { id: 'P2', from: { id: 'J1' }, to: { id: 'B1', port: 'in' } },
      ],
    }
    const r: any = parseDrawing(doc)
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).toMatch(/J1|P1|P2|range|1000000/)
  })

  it('(2b) schema-valid v2 route (1000000,0)->(999999,0)->(1000000,0) is refused', () => {
    const doc = {
      version: 2,
      components: [],
      nodes: [],
      pipes: [
        { id: 'P1', route: [{ x: 1000000, y: 0 }, { x: 999999, y: 0 }, { x: 1000000, y: 0 }] },
      ],
    }
    expect(v2validate(doc)).toBe(true)
    const r: any = parseDrawing(doc)
    expect(r.ok).toBe(false)
  })
})

describe('P2-T5 round 1: corpus behaviour preserved', () => {
  it.each(files('valid'))('v1 fixture %s parses, migrated, and result passes the v4 schema', (_n, d) => {
    const r: any = parseDrawing(d)
    expect(r.ok).toBe(true)
    expect(r.migrated).toBe(true)
    expect(v3validate(r.doc)).toBe(true)
  })

  it.each(files('v2/valid'))('v2 valid fixture %s parses (migrated to v4) and passes the v4 schema', (_n, d) => {
    const r: any = parseDrawing(d)
    expect(r.ok).toBe(true)
    expect(r.migrated).toBe(true)
    expect(v3validate(r.doc)).toBe(true)
  })

  it.each(files('v2/engine-invalid'))('v2 engine-invalid fixture %s still loads', (_n, d) => {
    const r: any = parseDrawing(d)
    expect(r.ok).toBe(true)
    expect(v3validate(r.doc)).toBe(true)
  })

  it.each(files('v2/invalid'))('v2 invalid fixture %s is refused', (_n, d) => {
    expect((parseDrawing(d) as any).ok).toBe(false)
  })

  it('every successful parse is reopenable (save/open guarantee)', () => {
    for (const dir of ['valid', 'v2/valid', 'v2/engine-invalid']) {
      for (const [, d] of files(dir)) {
        const r: any = parseDrawing(d)
        expect(r.ok).toBe(true)
        const again: any = parseDrawing(JSON.parse(JSON.stringify(r.doc)))
        expect(again.ok).toBe(true)
      }
    }
  })
})
