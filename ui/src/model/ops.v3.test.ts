// V2.1-T8: ops and defaults in contract v3 (PLAN 59.1, 60.6, L21, L22).
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { defaultAirSideParameters, defaultParameters, defaultRoomParameters } from './defaults'
import { addObject, deleteObjects, placeCoil, updateParameters } from './ops'
import type { Room, SystemDescription } from './schema'
import { EMPTY_DOC } from '../store'

const room: Room = { id: 'R3', position: { x: 40, y: 10 }, parameters: defaultRoomParameters() }
const withAir = (): SystemDescription => ({
  ...EMPTY_DOC,
  rooms: [room],
  duct_nodes: [{ id: 'DJ1', position: { x: 30, y: 10 } }],
  ducts: [{ id: 'D1', a: { id: 'R3', port: 'in' }, b: { id: 'DJ1' }, route: [{ x: 38, y: 10 }, { x: 30, y: 10 }] }],
})

describe('defaults', () => {
  it('a new coil is Direct load with today\'s values (L24)', () => {
    expect(defaultParameters('coil')).toEqual(defaultAirSideParameters())
    expect(Object.keys(defaultParameters('coil'))[0]).toBe('coil_type')
  })
  it('sources are unchanged', () => {
    expect(defaultParameters('boiler')).toEqual({ supply_temp_f: 180 })
    expect(defaultParameters('chiller')).toEqual({ supply_temp_f: 44 })
  })
  it('a room is cooling, 12,000 BTU/hr, setpoint 75 F (60.6)', () => {
    expect(defaultRoomParameters()).toEqual({ load_btu_hr: 12000, setpoint_f: 75 })
  })
})

describe('addObject', () => {
  // L87 (R20.3 → R25.3, V2.1.1-T8): replaces "and airside at its position".
  it('a coil gets coil_type air_side and no airside, in the model key order', () => {
    const r = addObject(EMPTY_DOC, 'coil', { x: 7, y: 9 })!
    const c = r.doc.components[0]
    expect(Object.keys(c)).toEqual(['id', 'type', 'position', 'parameters'])
    expect(c).toEqual({
      id: 'C1',
      type: 'coil',
      position: { x: 7, y: 9 },
      parameters: defaultAirSideParameters(),
    })
    expect(parseDrawing(JSON.parse(JSON.stringify(r.doc))).ok).toBe(true)
  })

  it('boilers and chillers get no airside', () => {
    const r = addObject(EMPTY_DOC, 'boiler', { x: 0, y: 0 })!
    expect(r.doc.components[0]).not.toHaveProperty('airside')
  })

  it('keeps rooms, duct junctions and ducts (same references) when a water object is added', () => {
    const doc = withAir()
    const r = addObject(doc, 'junction', { x: 1, y: 1 })!
    expect(r.doc.rooms).toBe(doc.rooms)
    expect(r.doc.duct_nodes).toBe(doc.duct_nodes)
    expect(r.doc.ducts).toBe(doc.ducts)
  })

  it('allocates ids against every array: C is not blocked by R, D or DJ ids', () => {
    const doc = withAir()
    expect(addObject(doc, 'coil', { x: 0, y: 0 })!.id).toBe('C1')
    expect(addObject(doc, 'junction', { x: 0, y: 0 })!.id).toBe('J1')
    expect(addObject(doc, 'pipe' as never, { x: 0, y: 0 }) ?? null).toBeNull()
  })

  it('a coil added next to existing ids never reuses one', () => {
    const doc = { ...withAir(), components: [{ id: 'C1', type: 'coil', position: { x: 0, y: 0 }, airside: { position: { x: 0, y: 0 } }, parameters: defaultParameters('coil') } as never] }
    expect(addObject(doc, 'coil', { x: 10, y: 0 })!.id).toBe('C2')
  })
})

describe('edits keep the Airside arrays', () => {
  it('updateParameters on a coil keeps airside and the other arrays', () => {
    // Placed by hand since V2.1.1-T8: a new coil has no automatic airside (L87).
    const doc = placeCoil(addObject(withAir(), 'coil', { x: 0, y: 0 })!.doc, 'airside', 'C1', { x: 0, y: 0 })!
    const next = updateParameters(doc, 'C1', { load_btu_hr: 5000 })
    const c = next.components[0]
    expect(c.type === 'coil' && c.airside).toEqual({ position: { x: 0, y: 0 } })
    expect(next.rooms).toBe(doc.rooms)
    expect(next.ducts).toBe(doc.ducts)
  })

  it('deleteObjects keeps the Airside arrays untouched', () => {
    const doc = addObject(withAir(), 'boiler', { x: 0, y: 0 })!.doc
    const next = deleteObjects(doc, ['B1'])
    expect(next.components).toEqual([])
    expect(next.rooms).toBe(doc.rooms)
    expect(next.duct_nodes).toBe(doc.duct_nodes)
    expect(next.ducts).toBe(doc.ducts)
  })
})
