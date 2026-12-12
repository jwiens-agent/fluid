// Tester cases for V2.1.1-T1 (independent of the developer's coilDefault.test.ts): fixture-driven
// lens invariants over every v3 drawing, and the defaults kept in one place.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { defaultAirSideParameters, defaultDirectLoadParameters, defaultParameters } from './defaults'
import { addObject } from './ops'
import type { CoilComponent, SystemDescription } from './schema'
import { applyViewDoc, viewDoc, type ViewDoc } from './views'
import { EMPTY_DOC } from '../store'

const DIR = `${process.cwd()}/../schema/examples/v3/valid`
const fixtures = readdirSync(DIR)
  .filter((f) => f.endsWith('.json') && !f.startsWith('._'))
  .map((f) => [f, JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as unknown] as const)
const coilType = (c: CoilComponent) => (c.parameters as { coil_type: string }).coil_type

describe('T1 tester: defaults', () => {
  it('a placed coil is Air side with the cooling set, in either view, at the given grid point', () => {
    const r = addObject(EMPTY_DOC, 'coil', { x: 3, y: 4 })!
    const c = r.doc.components[0] as CoilComponent
    expect(c.parameters).toEqual(defaultAirSideParameters('cooling'))
    expect(c.position).toEqual({ x: 3, y: 4 })
  })
  it('a boiler and chiller are unchanged', () => {
    expect(defaultParameters('boiler')).toEqual({ supply_temp_f: 180 })
    expect(defaultParameters('chiller')).toEqual({ supply_temp_f: 44 })
  })
  it('a Direct load coil made by a type switch keeps its old defaults and the given mode', () => {
    expect(defaultDirectLoadParameters('heating')).toEqual({ coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: 'heating' })
    expect(defaultDirectLoadParameters('cooling').mode).toBe('cooling')
  })
})

describe('T1 tester: the Airside lens over every v3 fixture', () => {
  it('there are v3 fixtures', () => expect(fixtures.length).toBeGreaterThan(5))
  it.each(fixtures)('%s: the Airside view lists exactly the Air side coils', (_n, json) => {
    const r = parseDrawing(json)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const doc: SystemDescription = r.doc
    const coils = doc.components.filter((c): c is CoilComponent => c.type === 'coil')
    const shown = viewDoc(doc, 'airside').components.filter((c) => c.type === 'coil').map((c) => c.id)
    expect(shown.sort()).toEqual(coils.filter((c) => coilType(c) === 'air_side').map((c) => c.id).sort())
  })
  it.each(fixtures)('%s: an unedited Airside view applies back to the same document', (_n, json) => {
    const r = parseDrawing(json)
    if (!r.ok) throw new Error('parse')
    const back = applyViewDoc(r.doc, 'airside', viewDoc(r.doc, 'airside') as ViewDoc)
    expect(back).toEqual(r.doc)
    const water = applyViewDoc(r.doc, 'water', viewDoc(r.doc, 'water') as ViewDoc)
    expect(water).toEqual(r.doc)
  })
})
