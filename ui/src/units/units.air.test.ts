// V2.1-T8: the three new quantities of PLAN 60.4: airFlow, ua, ratio.
import { describe, expect, it } from 'vitest'
import {
  formatQuantity,
  formatQuantityUnit,
  fromIP,
  inputText,
  L_S_PER_CFM,
  parseInput,
  STANDARD_DECIMALS,
  toIP,
  UNIT_LABEL,
  W_K_PER_BTU_HR_F,
  type Quantity,
} from './units'

const NEW: Quantity[] = ['airFlow', 'ua', 'ratio']
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(1, Math.abs(b))

describe('constants', () => {
  it('equal their defining expressions (exact)', () => {
    expect(L_S_PER_CFM).toBe((0.028316846592 * 1000) / 60)
    expect(L_S_PER_CFM).toBeCloseTo(0.4719474432, 12)
    expect(W_K_PER_BTU_HR_F).toBe(((1055.05585262 / 3600) * 9) / 5)
    expect(W_K_PER_BTU_HR_F).toBeCloseTo(0.5275279263, 9)
  })
})

describe('reference values', () => {
  it('1,000 CFM is 471.9474432 L/s', () => {
    expect(fromIP('airFlow', 1000, 'si')).toBeCloseTo(471.9474432, 9)
    expect(formatQuantity('airFlow', 1000, 'si', 'standard')).toBe('471.9')
    expect(formatQuantityUnit('airFlow', 1000, 'si', 'standard')).toBe('471.9 L/s')
  })
  it('1,000 BTU/hr·F is 527.5279263 W/K', () => {
    expect(fromIP('ua', 1000, 'si')).toBeCloseTo(527.5279263, 7)
    expect(formatQuantityUnit('ua', 1000, 'si', 'standard')).toBe('527.5 W/K')
  })
  it('IP display: CFM and BTU/hr·F with 0 decimals', () => {
    expect(formatQuantityUnit('airFlow', 2500, 'ip', 'standard')).toBe('2,500 CFM')
    expect(formatQuantityUnit('ua', 1234.4, 'ip', 'standard')).toBe('1,234 BTU/hr·F')
  })
  it('ratio is unitless, 3 decimals in both systems', () => {
    expect(formatQuantity('ratio', 0.83, 'ip', 'standard')).toBe('0.830')
    expect(formatQuantity('ratio', 0.83, 'si', 'standard')).toBe('0.830')
    expect(formatQuantityUnit('ratio', 0.83, 'si', 'standard')).toBe('0.830')
    expect(fromIP('ratio', 0.5, 'si')).toBe(0.5)
  })
  it('labels and standard decimals', () => {
    expect(UNIT_LABEL.ip.airFlow).toBe('CFM')
    expect(UNIT_LABEL.si.airFlow).toBe('L/s')
    expect(UNIT_LABEL.ip.ua).toBe('BTU/hr·F')
    expect(UNIT_LABEL.si.ua).toBe('W/K')
    expect(UNIT_LABEL.ip.ratio).toBe('')
    expect(STANDARD_DECIMALS.ip).toMatchObject({ airFlow: 0, ua: 0, ratio: 3 })
    expect(STANDARD_DECIMALS.si).toMatchObject({ airFlow: 1, ua: 1, ratio: 3 })
  })
})

describe('round trip and identity', () => {
  const samples = [0, 1, 0.001, 0.83, 12.5, 800, 1000, 2500, 123456.789, 1e7]
  for (const q of NEW) {
    it(`toIP(fromIP(v)) = v within 1e-12 for ${q}`, () => {
      for (const v of samples) expect(rel(toIP(q, fromIP(q, v, 'si'), 'si'), v), `${q} ${v}`).toBeLessThanOrEqual(1e-12)
    })
    it(`the IP functions are the identity (Object.is) for ${q}`, () => {
      for (const v of [...samples, -0.5, Number.MIN_VALUE]) {
        expect(Object.is(fromIP(q, v, 'ip'), v)).toBe(true)
        expect(Object.is(toIP(q, v, 'ip'), v)).toBe(true)
      }
    })
    it(`inputText and parseInput agree for ${q}`, () => {
      expect(inputText(q, 12.5, 'ip')).toBe('12.5')
      const text = inputText(q, 800, 'si')
      const back = parseInput(q, text, 'si')!
      expect(rel(back, 800)).toBeLessThan(1e-3) // SI text is rounded to 4 decimals
      expect(parseInput(q, '', 'si')).toBeNull()
      expect(parseInput(q, 'abc', 'ip')).toBeNull()
    })
  }
})
