import { describe, expect, it } from 'vitest'
import { fieldKey, validateField, type NumericField } from './validation'

const cases: [NumericField, string, number | null][] = [
  ['load_btu_hr', '10000', 10000],
  ['load_btu_hr', ' 2.5 ', 2.5],
  ['load_btu_hr', '1e3', 1000],
  ['load_btu_hr', '0', null],
  ['load_btu_hr', '-5', null],
  ['load_btu_hr', '', null],
  ['load_btu_hr', '   ', null],
  ['load_btu_hr', 'abc', null],
  ['load_btu_hr', '12abc', null],
  ['load_btu_hr', 'Infinity', null],
  ['load_btu_hr', 'NaN', null],
  ['dt_f', '20', 20],
  ['dt_f', '0.001', 0.001],
  ['dt_f', '0', null],
  ['dt_f', '-1', null],
  ['dt_f', 'x', null],
  ['supply_temp_f', '32', 32],
  ['supply_temp_f', '250', 250],
  ['supply_temp_f', '180', 180],
  ['supply_temp_f', '31.9', null],
  ['supply_temp_f', '250.1', null],
  ['supply_temp_f', '-10', null],
  ['supply_temp_f', '', null],
  ['supply_temp_f', 'hot', null],
]

describe('validateField rule table', () => {
  it.each(cases)('%s %j -> %j', (field, text, expected) => {
    const r = validateField(field, text)
    if (expected === null) {
      expect(r.ok).toBe(false)
      if ('message' in r) expect(r.message.length).toBeGreaterThan(0)
    } else {
      expect(r).toEqual({ ok: true, value: expected })
    }
  })

  it('builds field keys from id and field', () => {
    expect(fieldKey('coil-1', 'dt_f')).toBe('coil-1.dt_f')
  })
})
