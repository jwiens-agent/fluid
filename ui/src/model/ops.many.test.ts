import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { makeComponent, updateParametersMany } from './ops'
import type { Component, SystemDescription } from './schema'

const mustParse = (d: SystemDescription): void => {
  const r = parseDrawing(JSON.parse(JSON.stringify(d)))
  expect(r.ok, r.ok ? '' : (r as { message: string }).message).toBe(true)
  if (r.ok) expect(JSON.stringify(r.doc)).toBe(JSON.stringify(d))
}

const coil = (id: string, x: number, load: number, mode: 'heating' | 'cooling' = 'heating'): Component =>
  makeComponent({
    id,
    type: 'coil',
    name: `n${id}`,
    color: '#112233',
    connectors: { sides: 'top', switched: true },
    position: { x, y: 0 },
    parameters: { coil_type: 'direct_load', load_btu_hr: load, dt_f: 20, mode },
  })
const boiler = (id: string, x: number, t: number): Component =>
  makeComponent({ id, type: 'boiler', position: { x, y: 10 }, parameters: { supply_temp_f: t } })

const doc: SystemDescription = {
  version: 3, rooms: [], duct_nodes: [], ducts: [],
  components: [coil('C1', 0, 1000), coil('C2', 10, 2000), coil('C3', 20, 3000, 'cooling'), boiler('B1', 30, 180)],
  nodes: [{ id: 'J1', position: { x: 50, y: 0 } }],
  pipes: [{ id: 'P1', route: [{ x: 60, y: 0 }, { x: 61, y: 0 }] }],
}
const param = (d: SystemDescription, id: string, k: string): unknown =>
  (d.components.find((c) => c.id === id)!.parameters as unknown as Record<string, unknown>)[k]

describe('updateParametersMany', () => {
  it('sets one value on every listed component and leaves the others', () => {
    const r = updateParametersMany(doc, ['C1', 'C2'], { load_btu_hr: 5000 })
    expect(param(r, 'C1', 'load_btu_hr')).toBe(5000)
    expect(param(r, 'C2', 'load_btu_hr')).toBe(5000)
    expect(r.components[2]).toBe(doc.components[2])
    expect(r.components[3]).toBe(doc.components[3])
    expect(r.nodes).toBe(doc.nodes)
    expect(r.pipes).toBe(doc.pipes)
    mustParse(r)
  })

  it('leaves untouched fields (the "mixed" ones) as they were', () => {
    const r = updateParametersMany(doc, ['C1', 'C2', 'C3'], { dt_f: 15 })
    expect(r.components.slice(0, 3).map((c) => (c.parameters as { dt_f: number }).dt_f)).toEqual([15, 15, 15])
    expect(r.components.slice(0, 3).map((c) => (c.parameters as { load_btu_hr: number }).load_btu_hr)).toEqual([
      1000, 2000, 3000,
    ])
    expect(param(r, 'C3', 'mode')).toBe('cooling')
    mustParse(r)
  })

  it('keeps name, colour, connectors and key order; only skips equal ones', () => {
    const r = updateParametersMany(doc, ['C1', 'C2'], { load_btu_hr: 2000 })
    expect(r.components[0]).not.toBe(doc.components[0])
    expect(r.components[1]).toBe(doc.components[1]) // already 2000
    expect(Object.keys(r.components[0])).toEqual(['id', 'type', 'name', 'color', 'connectors', 'position', 'airside', 'parameters'])
    expect(r.components[0].connectors).toEqual({ sides: 'top', switched: true })
    expect(Object.keys(r.components[0].parameters)).toEqual(['coil_type', 'load_btu_hr', 'dt_f', 'mode'])
  })

  it('applies a mode patch to coils', () => {
    const r = updateParametersMany(doc, ['C1', 'C2', 'C3'], { mode: 'cooling' })
    expect(r.components.slice(0, 3).map((c) => (c.parameters as { mode: string }).mode)).toEqual([
      'cooling',
      'cooling',
      'cooling',
    ])
  })

  it('skips components whose type lacks a key of the patch', () => {
    const r = updateParametersMany(doc, ['C1', 'B1'], { load_btu_hr: 7000 })
    expect(param(r, 'C1', 'load_btu_hr')).toBe(7000)
    expect(r.components[3]).toBe(doc.components[3])
    const s = updateParametersMany(doc, ['C1', 'B1'], { supply_temp_f: 200 })
    expect(param(s, 'B1', 'supply_temp_f')).toBe(200)
    expect(s.components[0]).toBe(doc.components[0])
    mustParse(s)
  })

  it('returns the same reference when nothing changes', () => {
    expect(updateParametersMany(doc, ['C1'], { load_btu_hr: 1000 })).toBe(doc)
    expect(updateParametersMany(doc, [], { load_btu_hr: 1 })).toBe(doc)
    expect(updateParametersMany(doc, ['nope', 'J1', 'P1'], { load_btu_hr: 1 })).toBe(doc)
    expect(updateParametersMany(doc, ['C1'], {})).toBe(doc)
    expect(updateParametersMany(doc, ['C1'], { load_btu_hr: undefined })).toBe(doc)
    expect(updateParametersMany(doc, ['B1'], { load_btu_hr: 5 })).toBe(doc)
  })

  it('refuses invalid values for the whole call (same doc)', () => {
    for (const patch of [
      { load_btu_hr: 0 },
      { load_btu_hr: -5 },
      { load_btu_hr: NaN },
      { load_btu_hr: Infinity },
      { dt_f: 0 },
    ]) {
      expect(updateParametersMany(doc, ['C1', 'C2'], patch)).toBe(doc)
    }
    expect(updateParametersMany(doc, ['B1'], { supply_temp_f: 251 })).toBe(doc)
    expect(updateParametersMany(doc, ['B1'], { supply_temp_f: 31 })).toBe(doc)
  })

  it('does not mutate the input', () => {
    const before = JSON.stringify(doc)
    updateParametersMany(doc, ['C1', 'C2', 'C3'], { load_btu_hr: 42 })
    expect(JSON.stringify(doc)).toBe(before)
  })

  it('accepts any iterable of ids', () => {
    const r = updateParametersMany(doc, new Set(['C2', 'C3']), { dt_f: 25 })
    expect(param(r, 'C2', 'dt_f')).toBe(25)
    expect(param(r, 'C3', 'dt_f')).toBe(25)
  })
})
