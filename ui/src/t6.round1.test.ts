// Fix round 1 of V2.1.1-T6: an unplaced coil stays unplaced when edited (R25.4, 70.1.3),
// File Open stays strict, and an AC1 check that does not use the migration under test.
import { readdirSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from './model/checkDrawing'
import type { CoilComponent, SystemDescription } from './model/schema'
import { viewDoc } from './model/views'
import { EMPTY_DOC, useFluidStore } from './store'

const st = () => useFluidStore.getState()
const root = `${process.cwd()}/../schema/examples`
const raw = (p: string): unknown => JSON.parse(readFileSync(`${root}/${p}`, 'utf8'))

function loadUnplaced(): void {
  const r = parseDrawing(raw('v4/valid/coil-without-airside.json'))
  if (!r.ok) throw new Error('coil-without-airside.json did not open')
  st().resetDocument(EMPTY_DOC)
  st().loadDocument(r.doc)
}

function expectStillUnplaced(): void {
  const d: SystemDescription = st().doc
  const c1 = d.components.find((c) => c.id === 'C1') as CoilComponent
  expect(c1).toBeDefined()
  expect(c1.airside).toBeUndefined()
  const air = viewDoc(d, 'airside') as unknown as { components: { id: string }[] }
  expect(air.components.map((c) => c.id)).not.toContain('C1')
  expect(d.ducts.find((x) => x.id === 'D1')?.a).toBeUndefined()
  expect(d.ducts.find((x) => x.id === 'D6')?.b).toBeUndefined()
}

beforeEach(() => st().resetDocument(EMPTY_DOC))

describe('fix round 1: an unplaced coil stays unplaced when edited', () => {
  it('loads with C1 unplaced and D1.a, D6.b open', () => {
    loadUnplaced()
    expectStillUnplaced()
  })

  it('rename keeps C1 unplaced', () => {
    loadUnplaced()
    st().rename('C1', 'renamed')
    expect(st().doc.components.find((c) => c.id === 'C1')?.name).toBe('renamed')
    expectStillUnplaced()
  })

  it('a parameter edit (single and multi) keeps C1 unplaced', () => {
    loadUnplaced()
    st().updateParameters('C1', { leaving_air_temp_f: 101 })
    expect((st().doc.components.find((c) => c.id === 'C1') as CoilComponent).parameters).toMatchObject({
      leaving_air_temp_f: 101,
    })
    expectStillUnplaced()
    st().updateParametersMany(['C1', 'C2'], { leaving_air_temp_f: 102 })
    expect((st().doc.components.find((c) => c.id === 'C1') as CoilComponent).parameters).toMatchObject({
      leaving_air_temp_f: 102,
    })
    expectStillUnplaced()
  })

  it('moving C1 in the Water view keeps it unplaced', () => {
    loadUnplaced()
    const before = st().doc.components.find((c) => c.id === 'C1')!.position
    st().setView('water')
    st().select('C1')
    st().moveSelection({ x: 0, y: 2 })
    const after = st().doc.components.find((c) => c.id === 'C1')!.position
    expect(after).toEqual({ x: before.x, y: before.y + 2 })
    expectStillUnplaced()
  })

  it('a Water-view merge of another coil keeps C1 unplaced, and C2 keeps its airside', () => {
    loadUnplaced()
    st().setView('water')
    st().select('C2')
    st().moveSelection({ x: 0, y: 2 })
    expectStillUnplaced()
    expect((st().doc.components.find((c) => c.id === 'C2') as CoilComponent).airside).toBeDefined()
  })
})

describe('independent AC1: expected values come from the original JSON, not from migrate*', () => {
  const dirs = ['valid', 'v2/valid', 'v2/engine-invalid', 'v3/valid', 'v3/engine-invalid']
  type J = Record<string, unknown>
  let loads = 0
  let opened = 0

  for (const dir of dirs) {
    const files = readdirSync(`${root}/${dir}`).filter((f) => f.endsWith('.json') && !f.startsWith('._'))
    for (const f of files) {
      it(`${dir}/${f}: loads, parameters, ids, types and pipe ends are carried over`, () => {
        const orig = raw(`${dir}/${f}`) as J
        const r = parseDrawing(orig)
        // The one refusal is a duplicate id (16.15). Any other refusal fails the test, so a broken
        // migration cannot hide by making a file unreadable.
        if (!r.ok) return expect(`${dir}/${f}`).toBe('v3/engine-invalid/duplicate-id-across-networks.json')
        opened++
        const v4 = JSON.parse(JSON.stringify(r.doc)) as J
        for (const arr of ['components', 'rooms'] as const) {
          const before = (orig[arr] ?? []) as J[]
          const after = (v4[arr] ?? []) as J[]
          expect(after.map((x) => x.id)).toEqual(before.map((x) => x.id))
          for (const o of before) {
            const n = after.find((x) => x.id === o.id)!
            expect(n.type).toEqual(o.type)
            const op = o.parameters as J
            const np = n.parameters as J
            expect(np.mode).toBeUndefined()
            const isLoad = 'load_btu_hr' in op && op.coil_type !== 'air_side'
            for (const [k, v] of Object.entries(op)) {
              if (k === 'mode') continue
              if (k === 'load_btu_hr' && isLoad) {
                const q = v as number
                expect(np[k]).toBe(op.mode === 'heating' ? -q : q)
                loads++
              } else expect(np[k], `${o.id}.${k}`).toEqual(v)
            }
          }
        }
        for (const arr of ['pipes', 'ducts'] as const) {
          for (const o of (orig[arr] ?? []) as J[]) {
            const n = ((v4[arr] ?? []) as J[]).find((x) => x.id === o.id)!
            // v1 pipes have no stored ends, and engine-invalid files carry ends the geometric pass may redo.
            if (o.a === undefined || dir.endsWith('engine-invalid')) continue
            expect(n.a).toEqual(o.a)
            expect(n.b).toEqual(o.b)
          }
        }
      })
    }
  }

  it('checked a non-zero number of loads over a non-zero number of files', () => {
    expect(opened).toBeGreaterThan(10)
    expect(loads).toBeGreaterThan(10)
  })
})
