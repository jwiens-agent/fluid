// V2.1-T11 tester: independent checks of validation (57.2, 60.3, L29) and the ops (60.3, 67.5).
import { describe, expect, it, vi } from 'vitest'
import { validateField, type NumericField } from './validation'
import { setAirSideField, setCoilType } from '../model/ops'
import { useFluidStore } from '../store'
import { L_S_PER_CFM, L_S_PER_GPM } from '../units/units'
import { coilOf, loadExample, roomOf } from './testDocs'

vi.setConfig({ testTimeout: 30_000 })

const rcV9 = () => loadExample('rc-v9-series-transfer')
const rcV1 = () => loadExample('rc-v1-series-pair')

describe('validation: IP messages', () => {
  const cases: [NumericField, string, string][] = [
    ['setpoint_f', '303', 'Must be between -99.67 and 302 F.'],
    ['leaving_air_temp_f', '-100', 'Must be between -99.67 and 302 F.'],
    ['entering_air_temp_f', '303', 'Must be between -99.67 and 302 F.'],
    ['entering_water_temp_f', '31', 'Must be between 32 and 250 F.'],
    ['entering_water_temp_f', '251', 'Must be between 32 and 250 F.'],
    ['supply_temp_f', '130', 'ok'],
    ['capacity_btu_hr', '0', 'Must be greater than 0.'],
    ['water_gpm', '-1', 'Must be greater than 0.'],
    ['air_cfm', '0', 'Must be greater than 0.'],
    ['airflow_cfm', '-1', 'Must be greater than 0.'],
    ['max_water_gpm', '0', 'Must be greater than 0.'],
    ['max_water_gpm', '-1', 'Must be greater than 0.'],
    ['r_nominal', '1.5', 'Must be greater than 0 and at most 1.'],
    ['r_nominal', '0', 'Must be greater than 0 and at most 1.'],
    ['n_w', '1.01', 'Must be greater than 0 and at most 1.'],
    ['n_a', '-0.1', 'Must be greater than 0 and at most 1.'],
    ['n_a', 'abc', 'Enter a number.'],
    ['water_gpm', '', 'Enter a number.'],
  ]
  it.each(cases)('%s %j', (field, text, expected) => {
    const r = validateField(field, text, 'ip')
    if (expected === 'ok') expect(r.ok).toBe(true)
    else expect(r).toEqual({ ok: false, message: expected })
  })
  it('accepts the boundaries', () => {
    for (const [f, t] of [
      ['setpoint_f', '302'],
      ['setpoint_f', '-99.67'],
      ['entering_water_temp_f', '32'],
      ['entering_water_temp_f', '250'],
      ['r_nominal', '1'],
      ['n_w', '1'],
    ] as [NumericField, string][])
      expect(validateField(f, t, 'ip').ok, `${f} ${t}`).toBe(true)
  })
})

describe('validation: SI messages round inward (L29) and values convert', () => {
  it('air temperature limits', () => {
    expect(validateField('setpoint_f', '160', 'si')).toEqual({ ok: false, message: 'Must be between -73.1 and 150 °C.' })
    expect(validateField('leaving_air_temp_f', '-74', 'si')).toEqual({ ok: false, message: 'Must be between -73.1 and 150 °C.' })
  })
  it('water temperature limits and the unchanged supply message', () => {
    expect(validateField('entering_water_temp_f', '-1', 'si')).toEqual({ ok: false, message: 'Must be between 0 and 121.1 °C.' })
    expect(validateField('supply_temp_f', '130', 'si')).toEqual({ ok: false, message: 'Must be between 0 and 121.1 °C.' })
  })
  it('20 °C stores 68 F, 500 L/s stores 500 / L_S_PER_CFM', () => {
    const t = validateField('setpoint_f', '20', 'si')
    expect(t.ok && t.value).toBeCloseTo(68, 9)
    const a = validateField('airflow_cfm', '500', 'si')
    expect(a.ok && a.value).toBeCloseTo(500 / L_S_PER_CFM, 9)
    const w = validateField('max_water_gpm', '1', 'si')
    expect(w.ok && w.value).toBeCloseTo(1 / L_S_PER_GPM, 9)
  })
  it('positive and fraction rules do not depend on the unit system', () => {
    expect(validateField('airflow_cfm', '0', 'si')).toEqual({ ok: false, message: 'Must be greater than 0.' })
    expect(validateField('n_w', '2', 'si')).toEqual({ ok: false, message: 'Must be greater than 0 and at most 1.' })
  })
})

describe('store actions over ops: room airflow mode (R21.2, RC-V9 and RC-V12 setup)', () => {
  const st = () => useFluidStore.getState()
  const rp = (id = 'R2') => roomOf(st().doc, id).parameters as unknown as Record<string, unknown>
  const fresh = () => {
    st().resetDocument(rcV1())
    st().setView('airside')
  }
  it('Transfer removes airflow_cfm; Calculated removes both; User starts empty even after a value', () => {
    fresh()
    expect(rp().airflow_cfm).toBe(1313)
    st().setRoomAirflowMode(['R2'], 'transfer')
    expect(rp()).toEqual({ load_btu_hr: 4000, setpoint_f: 75, airflow_mode: 'transfer' })
    st().setRoomAirflowMode(['R2'], 'calculated')
    expect('airflow_mode' in rp()).toBe(false)
    st().setRoomAirflowMode(['R2'], 'user')
    expect(rp().airflow_mode).toBe('user')
    expect('airflow_cfm' in rp()).toBe(false)
  })
  it('same mode is a no-op: same doc, no undo step; one undo step per switch; undo is deep-equal', () => {
    fresh()
    const doc = st().doc
    const n = st().history.past.length
    st().setRoomAirflowMode(['R2'], 'user')
    expect(st().doc).toBe(doc)
    expect(st().history.past.length).toBe(n)
    const before = structuredClone(st().doc)
    st().setRoomAirflowMode(['R2'], 'transfer')
    expect(st().history.past.length).toBe(n + 1)
    st().undo()
    expect(st().doc).toEqual(before)
  })
  it('other rooms are untouched', () => {
    fresh()
    const r1 = structuredClone(rp('R1'))
    st().setRoomAirflowMode(['R2'], 'transfer')
    expect(rp('R1')).toEqual(r1)
  })
  it('setRoomAirflow writes only in User airflow mode', () => {
    fresh()
    st().setRoomAirflow(['R2'], 1250)
    expect(rp().airflow_cfm).toBe(1250)
    const doc = st().doc
    st().setRoomAirflow(['R1'], 1250) // R1 is Calculated
    expect(st().doc).toBe(doc)
    st().setRoomAirflowMode(['R2'], 'transfer')
    const tr = st().doc
    st().setRoomAirflow(['R2'], 1250)
    expect(st().doc).toBe(tr)
  })
  it('the RC-V9 example has R2 in Transfer and no airflow_cfm', () => {
    const p = roomOf(rcV9(), 'R2').parameters as unknown as Record<string, unknown>
    expect(p.airflow_mode).toBe('transfer')
    expect('airflow_cfm' in p).toBe(false)
  })
})

describe('ops: coil type', () => {
  it('Air side -> Direct load opens duct ends, keeps routes and mode; undo-equivalent round trip of the doc is not required but input is not mutated', () => {
    const d0 = loadExample('rc-k-110')
    const snap = structuredClone(d0)
    const d1 = setCoilType(d0, ['C1'], 'direct_load')
    expect(d0).toEqual(snap)
    expect(coilOf(d1, 'C1').parameters).toEqual({ coil_type: 'direct_load', load_btu_hr: -10000, dt_f: 20 })
    const d1a = d1.ducts.find((d) => d.id === 'D1')!
    const d2a = d1.ducts.find((d) => d.id === 'D2')!
    expect(d1a.a).toBeUndefined()
    expect(d1a.b).toEqual({ id: 'R1', port: 'in' })
    expect(d2a.b).toBeUndefined()
    expect(d2a.a).toEqual({ id: 'R1', port: 'out' })
    expect(d1a.route).toEqual(d0.ducts.find((d) => d.id === 'D1')!.route)
  })
  it('Direct load -> Air side gives the 60.6 defaults for the mode (cooling and heating), no max_water_gpm', () => {
    const cool = loadExample('rc-r1')
    const dl = setCoilType(cool, ['C1'], 'direct_load')
    const back = coilOf(setCoilType(dl, ['C1'], 'air_side'), 'C1').parameters as unknown as Record<string, unknown>
    expect(back).toEqual({
      coil_type: 'air_side',
            leaving_air_temp_f: 55,
      nominal: { capacity_btu_hr: 24000, water_gpm: 4.8, air_cfm: 800, entering_water_temp_f: 44, entering_air_temp_f: 78 },
      configuration: 'counter_flow',
      r_nominal: 2 / 3,
      n_w: 0.85,
      n_a: 0.8,
    })
    expect('max_water_gpm' in back).toBe(false)
    const heat = coilOf(setCoilType(loadExample('rc-k-110'), ['C1'], 'direct_load'), 'C1').parameters as { load_btu_hr: number }
    expect(heat.load_btu_hr).toBe(-10000) // L86: the Direct load default, heat taken from the water
  })
  it('same type is a no-op (same document)', () => {
    const d0 = loadExample('rc-k-110')
    expect(setCoilType(d0, ['C1'], 'air_side')).toBe(d0)
  })
})

describe('ops: Maximum water flow set and clear', () => {
  it('set 15, clear returns a deep-equal document', () => {
    const d0 = loadExample('rc-k-110')
    const d1 = setAirSideField(d0, ['C1'], ['max_water_gpm'], 15)
    expect((coilOf(d1, 'C1').parameters as { max_water_gpm?: number }).max_water_gpm).toBe(15)
    expect(setAirSideField(d1, ['C1'], ['max_water_gpm'], undefined)).toEqual(d0)
  })
})
