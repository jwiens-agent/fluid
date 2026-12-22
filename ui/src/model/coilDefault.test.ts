// V2.1.1-T1 criteria 1 and 4 (R25.1, R25.3, L86): a new coil is Air side with the cooling set, it has
// air connectors in the Airside view, a duct can end on it, and v1/v2/v3 drawings open unchanged.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { defaultAirSideParameters, defaultParameters } from './defaults'
import { portAnchor } from './geometry'
import { addObject, placeCoil } from './ops'
import { classify } from './pipeTool'
import { migrateV3toV4 } from './migrate'
import type { CoilComponent, SystemDescription } from './schema'
import { viewDoc } from './views'
import { EMPTY_DOC } from '../store'

const SCHEMA = `${process.cwd()}/../schema/examples`
const load = (dir: string): [string, unknown][] =>
  readdirSync(`${SCHEMA}/${dir}`)
    .filter((f) => f.endsWith('.json') && !f.startsWith('._'))
    .map((f) => [f, JSON.parse(readFileSync(`${SCHEMA}/${dir}/${f}`, 'utf8')) as unknown])

describe('a new coil is Air side (R25.1, L86)', () => {
  it('defaultParameters gives the cooling Air side set', () => {
    expect(defaultParameters('coil')).toEqual({
      coil_type: 'air_side',
            leaving_air_temp_f: 55,
      nominal: { capacity_btu_hr: 24000, water_gpm: 4.8, air_cfm: 800, entering_water_temp_f: 44, entering_air_temp_f: 78 },
      configuration: 'counter_flow',
      r_nominal: 2 / 3,
      n_w: 0.85,
      n_a: 0.8,
    })
    expect(defaultParameters('coil')).toEqual(defaultAirSideParameters())
  })

  // L87 (R20.3 → R25.3, V2.1.1-T8): the coil has no automatic Airside position; it is placed there first.
  it('a coil placed in the Water view is Air side; once placed in the Airside view it has air connectors there, and a duct can end on it', () => {
    const r = addObject(EMPTY_DOC, 'coil', { x: 5, y: 5 })!
    const c = r.doc.components[0] as CoilComponent
    expect(c.parameters.coil_type).toBe('air_side')
    expect(c).not.toHaveProperty('airside')
    const air = viewDoc(placeCoil(r.doc, 'airside', r.id, { x: 5, y: 5 })!, 'airside')
    const shown = air.components.find((x) => x.id === r.id)!
    expect(shown).toBeDefined()
    for (const port of ['in', 'out'] as const) {
      expect(classify(air as unknown as SystemDescription, portAnchor(shown, port), 'airside')).toMatchObject({
        kind: 'port',
        id: r.id,
        port,
      })
    }
  })

  it('a new document with a coil parses as v3', () => {
    const r = addObject(EMPTY_DOC, 'coil', { x: 5, y: 5 })!
    expect(parseDrawing(JSON.parse(JSON.stringify(r.doc))).ok).toBe(true)
  })
})

describe('older drawings keep their coils (R25.1)', () => {
  it('every v1 drawing opens, and its coils are Direct load', () => {
    const files = load('valid')
    expect(files.length).toBeGreaterThan(0)
    for (const [name, json] of files) {
      const r = parseDrawing(json)
      expect(r.ok, name).toBe(true)
      if (!r.ok) continue
      for (const c of r.doc.components) {
        if (c.type === 'coil') expect((c.parameters as { coil_type: string }).coil_type, name).toBe('direct_load')
      }
    }
  })

  it('every v2 drawing opens, and its coils are Direct load', () => {
    const files = load('v2/valid')
    expect(files.length).toBeGreaterThan(0)
    for (const [name, json] of files) {
      const r = parseDrawing(json)
      expect(r.ok, name).toBe(true)
      if (!r.ok) continue
      for (const c of r.doc.components) {
        if (c.type === 'coil') expect((c.parameters as { coil_type: string }).coil_type, name).toBe('direct_load')
      }
    }
  })

  it('every v3 fixture opens as its v4 migration and then saves unchanged (70.1.2; L87: was unchanged as v3)', () => {
    const files = load('v3/valid')
    expect(files.length).toBeGreaterThan(0)
    for (const [name, json] of files) {
      const r = parseDrawing(json)
      expect(r.ok, name).toBe(true)
      if (!r.ok) continue
      expect(r.migrated, name).toBe(true)
      expect(r.doc, name).toEqual(migrateV3toV4(json as never))
      const again = parseDrawing(JSON.parse(JSON.stringify(r.doc)))
      expect(again.ok && again.migrated, name).toBe(false)
      expect(again.ok && again.doc, name).toEqual(r.doc)
    }
  })
})
