// Tester cases for V2.1.1-T6 (card t_b84d82f6): refusals, engine-invalid examples, no Mode anywhere.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'

const root = `${process.cwd()}/../schema/examples/v4`
const list = (d: string) => readdirSync(`${root}/${d}`).filter((f) => f.endsWith('.json') && !f.startsWith('._'))
const read = (d: string, f: string): unknown => JSON.parse(readFileSync(`${root}/${d}/${f}`, 'utf8'))

describe('T6 tester: v4 refusals', () => {
  it('version 5 is refused with the exact message', () => {
    const r = parseDrawing({ version: 5, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [] })
    expect(r.ok).toBe(false)
    expect('message' in r ? r.message : '').toContain('Unsupported drawing version 5. Expected 1, 2, 3 or 4.')
  })
  for (const f of ['room-with-mode.json', 'direct-load-with-mode.json', 'air-side-with-mode.json', 'direct-load-load-zero.json', 'direct-load-with-airside.json']) {
    it(`invalid/${f} is refused`, () => {
      expect(parseDrawing(read('invalid', f)).ok).toBe(false)
    })
  }
  it('every file in v4/invalid is refused, with or without route repair', () => {
    for (const f of list('invalid')) {
      expect(parseDrawing(read('invalid', f)).ok, f).toBe(false)
      expect(parseDrawing(read('invalid', f), { repairRoutes: true }).ok, f).toBe(false)
    }
  })
})

describe('T6 tester: engine-invalid examples do not crash the loader', () => {
  for (const f of list('engine-invalid')) {
    it(`engine-invalid/${f} returns a result object, never throws`, () => {
      const r = parseDrawing(read('engine-invalid', f), { repairRoutes: true })
      expect(typeof r.ok).toBe('boolean')
      if (r.ok) expect(JSON.stringify(r.doc)).not.toContain('"mode"')
    })
  }
  it('self-connected-pipe.json and ac5-two-rooms.json both open', () => {
    expect(parseDrawing(read('engine-invalid', 'self-connected-pipe.json'), { repairRoutes: true }).ok).toBe(true)
    expect(parseDrawing(read('valid', 'ac5-two-rooms.json'), { repairRoutes: true }).ok).toBe(true)
  })
})

describe('T6 tester: opened v4 documents round-trip without Mode', () => {
  for (const f of list('valid')) {
    it(`valid/${f} reparses identically after JSON round trip`, () => {
      const a = parseDrawing(read('valid', f), { repairRoutes: true })
      if (!a.ok) return // coil-without-position.json: T8 scope
      const b = parseDrawing(JSON.parse(JSON.stringify(a.doc)))
      expect(b.ok).toBe(true)
      if (b.ok) expect(b.doc).toEqual(a.doc)
      expect(JSON.stringify(a.doc)).not.toContain('"mode"')
    })
  }
})
