// V2.1.1-T5 (70.2): the kind registry's own contract.
import { describe, expect, it } from 'vitest'
import { defaultParameters, defaultRoomParameters } from './defaults'
import { ID_PREFIX } from './ids'
import {
  KINDS,
  KIND_LIST,
  hasConnectors,
  isCoilOfType,
  isKindId,
  kindOf,
  kindsForView,
  portsOf,
  type KindId,
} from './kinds'

const IDS: KindId[] = ['boiler', 'chiller', 'coil', 'room']

describe('kinds registry', () => {
  it('has one entry per type, in order', () => {
    expect(KIND_LIST.map((k) => k.id)).toEqual(IDS)
    for (const id of IDS) expect(KINDS[id].id).toBe(id)
  })

  it('takes each prefix from the one id table', () => {
    for (const id of IDS) expect(KINDS[id].prefix).toBe(ID_PREFIX[id])
  })

  it('has the label, plural and node text of today', () => {
    expect(KIND_LIST.map((k) => k.label)).toEqual(['Boiler', 'Chiller', 'Coil', 'Room'])
    expect(KIND_LIST.map((k) => k.plural)).toEqual(['boilers', 'chillers', 'coils', 'rooms'])
    expect(KIND_LIST.map((k) => k.typeText)).toEqual(['boiler', 'chiller', 'coil', 'Room'])
  })

  it('defaults() gives the defaults of L86 and a fresh object each time', () => {
    expect(KINDS.boiler.defaults()).toEqual({ supply_temp_f: 180 })
    expect(KINDS.chiller.defaults()).toEqual({ supply_temp_f: 44 })
    expect(KINDS.coil.defaults()).toEqual(defaultParameters('coil'))
    expect(KINDS.room.defaults()).toEqual(defaultRoomParameters())
    expect(KINDS.room.defaults()).not.toBe(KINDS.room.defaults())
  })

  it('has a role tag and field groups for every kind', () => {
    for (const k of KIND_LIST) {
      expect(k.role.length).toBeGreaterThan(0)
      expect(typeof k.Fields).toBe('function')
      expect(typeof k.MultiFields).toBe('function')
    }
  })

  it('views: boiler and chiller Water, coil both, room Airside', () => {
    expect(KINDS.boiler.views).toEqual(['water'])
    expect(KINDS.chiller.views).toEqual(['water'])
    expect(KINDS.coil.views).toEqual(['water', 'airside'])
    expect(KINDS.room.views).toEqual(['airside'])
  })

  it('kindsForView lists the palette kinds in order and agrees with `views`', () => {
    expect(kindsForView('water').map((k) => k.id)).toEqual(['boiler', 'chiller', 'coil'])
    expect(kindsForView('airside').map((k) => k.id)).toEqual(['room', 'coil'])
    for (const view of ['water', 'airside'] as const) {
      const listed = new Set(kindsForView(view).map((k) => k.id))
      const declared = new Set(KIND_LIST.filter((k) => k.views.includes(view)).map((k) => k.id))
      expect(listed).toEqual(declared)
    }
  })

  it('connectors(view): two ports where the kind is shown, none elsewhere', () => {
    expect(KINDS.boiler.connectors('water')).toEqual(['in', 'out'])
    expect(KINDS.boiler.connectors('airside')).toEqual([])
    expect(KINDS.chiller.connectors('airside')).toEqual([])
    expect(KINDS.room.connectors('airside')).toEqual(['in', 'out'])
    expect(KINDS.room.connectors('water')).toEqual([])
  })

  it('a coil has water ports in Water and air ports in Airside only when Air side', () => {
    const air = { type: 'coil', parameters: { coil_type: 'air_side' } }
    const direct = { type: 'coil', parameters: { coil_type: 'direct_load' } }
    expect(portsOf(air, 'water')).toEqual(['in', 'out'])
    expect(portsOf(direct, 'water')).toEqual(['in', 'out'])
    expect(portsOf(air, 'airside')).toEqual(['in', 'out'])
    expect(portsOf(direct, 'airside')).toEqual([])
    expect(hasConnectors(direct, 'airside')).toBe(false)
    expect(hasConnectors(air, 'airside')).toBe(true)
    expect(KINDS.coil.connectors('airside')).toEqual(['in', 'out'])
  })

  it('kindOf, isKindId and isCoilOfType', () => {
    expect(kindOf({ type: 'room' })).toBe(KINDS.room)
    expect(isKindId('coil')).toBe(true)
    expect(isKindId('junction')).toBe(false)
    expect(isKindId('toString')).toBe(false)
    expect(isCoilOfType({ type: 'coil', parameters: { coil_type: 'air_side' } }, 'air_side')).toBe(true)
    expect(isCoilOfType({ type: 'room', parameters: { coil_type: 'air_side' } }, 'air_side')).toBe(false)
  })
})
