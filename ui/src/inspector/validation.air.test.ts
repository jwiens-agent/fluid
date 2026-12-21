// V2.1-T11: validation rules of the room and Air side fields (60.3, acceptance 3).
import { describe, expect, it } from 'vitest'
import { L_S_PER_CFM, L_S_PER_GPM } from '../units/units'
import { validateField } from './validation'

const msg = (r: ReturnType<typeof validateField>) => ('message' in r ? r.message : null)

describe('air temperatures: -99.67 to 302 F', () => {
  for (const field of ['setpoint_f', 'leaving_air_temp_f', 'entering_air_temp_f'] as const) {
    it(`${field}: IP limits and message`, () => {
      expect(validateField(field, '-99.67')).toEqual({ ok: true, value: -99.67 })
      expect(validateField(field, '302')).toEqual({ ok: true, value: 302 })
      expect(msg(validateField(field, '-100'))).toBe('Must be between -99.67 and 302 F.')
      expect(msg(validateField(field, '302.1'))).toBe('Must be between -99.67 and 302 F.')
      expect(msg(validateField(field, ''))).toBe('Enter a number.')
      expect(msg(validateField(field, 'abc'))).toBe('Enter a number.')
    })
    it(`${field}: SI limits are rounded inward (L29)`, () => {
      expect(msg(validateField(field, '-74', 'si'))).toBe('Must be between -73.1 and 150 °C.')
      expect(msg(validateField(field, '151', 'si'))).toBe('Must be between -73.1 and 150 °C.')
      expect(validateField(field, '150', 'si')).toEqual({ ok: true, value: 302 })
      expect(validateField(field, '-73.1', 'si').ok).toBe(true)
    })
  }

  it('20 °C as a room setpoint is 68 F', () => {
    const r = validateField('setpoint_f', '20', 'si')
    expect(r.ok && Math.abs(r.value - 68) < 1e-9).toBe(true)
  })
})

describe('water temperature: 32 to 250 F', () => {
  it('entering water temperature', () => {
    expect(validateField('entering_water_temp_f', '32').ok).toBe(true)
    expect(validateField('entering_water_temp_f', '250').ok).toBe(true)
    expect(msg(validateField('entering_water_temp_f', '31'))).toBe('Must be between 32 and 250 F.')
    expect(msg(validateField('entering_water_temp_f', '251'))).toBe('Must be between 32 and 250 F.')
  })
  it('the existing SI message is unchanged', () => {
    expect(msg(validateField('supply_temp_f', '130', 'si'))).toBe('Must be between 0 and 121.1 °C.')
    expect(msg(validateField('entering_water_temp_f', '130', 'si'))).toBe('Must be between 0 and 121.1 °C.')
    expect(validateField('entering_water_temp_f', '0', 'si')).toEqual({ ok: true, value: 32 })
  })
})

describe('positive quantities', () => {
  const fields = ['capacity_btu_hr', 'water_gpm', 'air_cfm', 'airflow_cfm', 'max_water_gpm'] as const
  for (const field of fields) {
    it(`${field} must be greater than 0`, () => {
      expect(msg(validateField(field, '0'))).toBe('Must be greater than 0.')
      expect(msg(validateField(field, '-1'))).toBe('Must be greater than 0.')
      expect(msg(validateField(field, '0', 'si'))).toBe('Must be greater than 0.')
      expect(validateField(field, '1').ok).toBe(true)
    })
  }

  it('SI input converts to IP', () => {
    expect(validateField('air_cfm', '500', 'si')).toEqual({ ok: true, value: 500 / L_S_PER_CFM })
    expect(validateField('airflow_cfm', '500', 'si')).toEqual({ ok: true, value: 500 / L_S_PER_CFM })
    expect(validateField('max_water_gpm', '1', 'si')).toEqual({ ok: true, value: 1 / L_S_PER_GPM })
    expect(validateField('water_gpm', '1', 'si')).toEqual({ ok: true, value: 1 / L_S_PER_GPM })
  })
})

describe('r_nominal, n_w and n_a: 0 < x <= 1', () => {
  for (const field of ['r_nominal', 'n_w', 'n_a'] as const) {
    it(field, () => {
      expect(validateField(field, '1')).toEqual({ ok: true, value: 1 })
      expect(validateField(field, '0.5')).toEqual({ ok: true, value: 0.5 })
      expect(msg(validateField(field, '0'))).toBe('Must be greater than 0 and at most 1.')
      expect(msg(validateField(field, '1.01'))).toBe('Must be greater than 0 and at most 1.')
      expect(msg(validateField(field, '-0.5', 'si'))).toBe('Must be greater than 0 and at most 1.')
    })
  }
})

describe('signed loads (R31; L87: replaces "load_btu_hr must be greater than 0")', () => {
  it('a Direct load coil load is any non-zero number', () => {
    expect(validateField('load_btu_hr', '0')).toEqual({ ok: false, message: 'Must not be 0.' })
    expect(validateField('load_btu_hr', '-1')).toEqual({ ok: true, value: -1 })
    expect(validateField('load_btu_hr', '5000')).toEqual({ ok: true, value: 5000 })
  })
  it('a room load is any number, zero included', () => {
    expect(validateField('room_load_btu_hr', '-5000')).toEqual({ ok: true, value: -5000 })
    expect(validateField('room_load_btu_hr', '0')).toEqual({ ok: true, value: 0 })
    expect(validateField('room_load_btu_hr', 'abc')).toEqual({ ok: false, message: 'Enter a number.' })
  })
})
