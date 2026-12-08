import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MigrationError, migrateV1 } from './migrate'
import type { SystemDescription } from './schemaV2'
import type { SystemDescription as V1 } from './schemaV1'

const examples = `${process.cwd()}/../schema/examples`
const read = (p: string): unknown => JSON.parse(readFileSync(`${examples}/${p}`, 'utf8'))
const v1Names = readdirSync(`${examples}/valid`).filter((f) => f.endsWith('.json')).sort()

describe('migrateV1: fixtures', () => {
  it('there are six v1 valid fixtures', () => {
    expect(v1Names).toHaveLength(6)
  })

  for (const name of v1Names) {
    it(`migrateV1(${name}) deep-equals v2/valid/${name}`, () => {
      const out = migrateV1(read(`valid/${name}`) as V1)
      expect(out).toEqual(read(`v2/valid/${name}`))
      // Same JSON text too, so key order matches the model constructors.
      expect(JSON.stringify(out)).toBe(JSON.stringify(read(`v2/valid/${name}`)))
    })
  }
})

describe('migrateV1: rules', () => {
  const base = (): V1 => ({
    version: 1,
    components: [
      { id: 'B1', type: 'boiler', name: 'Boil', position: { x: 100, y: 200 }, parameters: { supply_temp_f: 180 } },
      { id: 'C1', type: 'coil', position: { x: 400, y: 300 }, parameters: { load_btu_hr: 1, dt_f: 1, mode: 'heating' } as never },
    ],
    nodes: [{ id: 'J1', name: 'Tee', position: { x: 250, y: 210 } }],
    pipes: [
      { id: 'P1', name: 'Hot', from: { id: 'B1', port: 'out' }, to: { id: 'J1' } },
      { id: 'P2', from: { id: 'J1' }, to: { id: 'C1', port: 'in' } },
    ],
  })

  it('version 2; component = round(px/20)+2, +1; junction = round(px/20)', () => {
    const out = migrateV1(base())
    expect(out.version).toBe(2)
    expect(out.components[0].position).toEqual({ x: 7, y: 11 })
    expect(out.components[1].position).toEqual({ x: 22, y: 16 })
    // 250/20 = 12.5 → 13, 210/20 = 10.5 → 11
    expect(out.nodes[0].position).toEqual({ x: 13, y: 11 })
  })

  it('keeps ids, names, parameters and order; no color', () => {
    const out = migrateV1(base())
    expect(out.components.map((c) => c.id)).toEqual(['B1', 'C1'])
    expect(out.components[0].name).toBe('Boil')
    expect('name' in out.components[1]).toBe(false)
    expect(out.nodes[0].name).toBe('Tee')
    expect(out.pipes.map((p) => p.id)).toEqual(['P1', 'P2'])
    expect(out.pipes[0].name).toBe('Hot')
    expect(JSON.stringify(out)).not.toContain('color')
    expect(out.components[1].parameters).toEqual({ load_btu_hr: 1, dt_f: 1, mode: 'heating' })
  })

  it('pipe a = from, b = to, ports copied, route starts and ends on the anchors', () => {
    const out = migrateV1(base())
    expect(out.pipes[0].a).toEqual({ id: 'B1', port: 'out' })
    expect(out.pipes[0].b).toEqual({ id: 'J1' })
    expect(out.pipes[0].route[0]).toEqual({ x: 9, y: 11 })
    expect(out.pipes[0].route.at(-1)).toEqual({ x: 13, y: 11 })
    expect(out.pipes[1].route[0]).toEqual({ x: 13, y: 11 })
    expect(out.pipes[1].route.at(-1)).toEqual({ x: 20, y: 16 })
  })

  it('does not write -0 and does not mutate the input', () => {
    const v1 = base()
    v1.components[0].position = { x: -10, y: -20 }
    v1.nodes[0].position = { x: -3, y: 0 }
    const before = JSON.stringify(v1)
    const out = migrateV1(v1)
    expect(JSON.stringify(v1)).toBe(before)
    expect(Object.is(out.components[0].position.x, -0)).toBe(false) // -0.5 + 2
    expect(Object.is(out.nodes[0].position.x, -0)).toBe(false)
    expect(Object.is(out.nodes[0].position.y, -0)).toBe(false)
    expect(JSON.stringify(out)).not.toContain('-0')
  })

  it('two ends at the same point get the detour route', () => {
    const v1 = base()
    v1.nodes = [{ id: 'J1', position: { x: 180, y: 220 } }] // = B1.out (9, 11)
    v1.pipes = [{ id: 'P1', from: { id: 'B1', port: 'out' }, to: { id: 'J1' } }]
    const out: SystemDescription = migrateV1(v1)
    expect(out.pipes[0].route).toEqual([
      { x: 9, y: 11 },
      { x: 10, y: 11 },
      { x: 10, y: 12 },
      { x: 9, y: 12 },
      { x: 9, y: 11 },
    ])
  })

  it('a broken reference is refused with a message naming the pipe', () => {
    const v1 = base()
    v1.pipes[0].to = { id: 'GHOST' }
    expect(() => migrateV1(v1)).toThrow(MigrationError)
    expect(() => migrateV1(v1)).toThrow(/P1.*GHOST/)
    const v1b = base()
    v1b.pipes[1].from = { id: 'NOPE' }
    expect(() => migrateV1(v1b)).toThrow(/P2.*NOPE/)
  })
})
