import { describe, expect, it } from 'vitest'
import {
  formatGpm,
  formatLoad,
  formatMassFlow,
  formatTemp,
} from '../results/format'
import {
  formatNumber,
  formatQuantity,
  formatQuantityUnit,
  fromIP,
  inputText,
  KG_S_PER_LB_HR,
  KW_PER_BTU_HR,
  L_S_PER_GPM,
  parseInput,
  STANDARD_DECIMALS,
  toIP,
  UNIT_LABEL,
  type Quantity,
} from './units'

const QUANTITIES: Quantity[] = ['temp', 'deltaT', 'load', 'massFlow', 'volFlow']
const close = (a: number, b: number, rel = 1e-12) =>
  expect(Math.abs(a - b)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(b)))

describe('constants and factors', () => {
  it('constants equal their defining expressions', () => {
    expect(KW_PER_BTU_HR).toBe(1055.05585262 / 3_600_000)
    expect(KG_S_PER_LB_HR).toBe(0.45359237 / 3600)
    expect(L_S_PER_GPM).toBe(3.785411784 / 60)
    close(KW_PER_BTU_HR, 2.930710701722222e-4)
  })

  it('reference values hold', () => {
    close(fromIP('temp', 32, 'si'), 0)
    close(fromIP('temp', 212, 'si'), 100)
    close(fromIP('temp', 180, 'si'), 82.22222222222223)
    close(fromIP('temp', -40, 'si'), -40)
    close(fromIP('deltaT', 18, 'si'), 10)
    close(fromIP('load', 10_000, 'si'), 2.930710701722222)
    close(fromIP('massFlow', 3600, 'si'), 0.45359237)
    close(fromIP('volFlow', 60, 'si'), 3.785411784)
    close(toIP('temp', 80, 'si'), 176)
    close(toIP('deltaT', 10, 'si'), 18)
    close(toIP('load', 3, 'si'), 3 / KW_PER_BTU_HR)
  })

  it('IP is the identity (Object.is)', () => {
    for (const q of QUANTITIES) {
      for (const v of [0, -0, 1.5, -40, 1e9, NaN]) {
        expect(Object.is(fromIP(q, v, 'ip'), v)).toBe(true)
        expect(Object.is(toIP(q, v, 'ip'), v)).toBe(true)
      }
    }
  })

  it('labels', () => {
    expect(UNIT_LABEL.ip).toEqual({
      temp: 'F', deltaT: 'F', load: 'BTU/hr', massFlow: 'lb/hr', volFlow: 'GPM', airFlow: 'CFM', ua: 'BTU/hr·F', ratio: '',
    })
    expect(UNIT_LABEL.si).toEqual({
      temp: '°C', deltaT: 'K', load: 'kW', massFlow: 'kg/s', volFlow: 'L/s', airFlow: 'L/s', ua: 'W/K', ratio: '',
    })
  })
})

describe('round trip', () => {
  const ranges: Record<Quantity, [number, number]> = {
    temp: [-60, 400],
    deltaT: [0, 100],
    load: [0, 5_000_000],
    massFlow: [0, 500_000],
    volFlow: [0, 5000],
    airFlow: [0, 100_000],
    ua: [0, 100_000],
    ratio: [0, 1],
  }
  it('SI -> IP -> SI for 1,000 seeded values per quantity', () => {
    let seed = 12345
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    for (const q of QUANTITIES) {
      const [lo, hi] = ranges[q]
      for (let i = 0; i < 1000; i++) {
        const v = lo + rnd() * (hi - lo)
        close(fromIP(q, toIP(q, v, 'si'), 'si'), v)
        close(toIP(q, fromIP(q, v, 'si'), 'si'), v)
      }
    }
  }, 30_000)
})

describe('formatting', () => {
  const values = [0, -0, 1, -1, 0.04, -0.04, -0.04, 12.345, 164.66, 2995.4, 125000, -7.5, 1234567.891]
  it('IP standard equals format.ts', () => {
    for (const v of values) {
      expect(formatQuantity('massFlow', v, 'ip', 'standard')).toBe(formatMassFlow(v))
      expect(formatQuantity('volFlow', v, 'ip', 'standard')).toBe(formatGpm(v))
      expect(formatQuantity('temp', v, 'ip', 'standard')).toBe(formatTemp(v))
      expect(formatQuantity('deltaT', v, 'ip', 'standard')).toBe(formatTemp(v))
      expect(formatQuantity('load', v, 'ip', 'standard')).toBe(formatLoad(v))
    }
    expect(formatQuantity('temp', -0.04, 'ip', 'standard')).toBe('0.0')
    expect(formatQuantity('load', 1234567.891, 'ip', 'standard')).toBe('1,234,568')
  })

  it('standard decimals', () => {
    expect(STANDARD_DECIMALS.si).toEqual({
      temp: 1, deltaT: 1, load: 2, massFlow: 3, volFlow: 3, airFlow: 1, ua: 1, ratio: 3,
    })
    expect(formatQuantity('temp', 180, 'si', 'standard')).toBe('82.2')
    expect(formatQuantity('deltaT', 20, 'si', 'standard')).toBe('11.1')
    expect(formatQuantity('load', 60_000, 'si', 'standard')).toBe('17.58')
    expect(formatQuantity('massFlow', 3600, 'si', 'standard')).toBe('0.454')
    expect(formatQuantity('volFlow', 60, 'si', 'standard')).toBe('3.785')
  })

  it('decimals 0-3 override in both systems', () => {
    for (const d of [0, 1, 2, 3] as const) {
      for (const sys of ['ip', 'si'] as const) {
        const s = formatQuantity('temp', 123.456, sys, d)
        expect(s.split('.')[1]?.length ?? 0).toBe(d)
      }
    }
    expect(formatQuantity('load', 10_000, 'si', 3)).toBe('2.931')
  })

  it('formatNumber', () => {
    expect(formatNumber(NaN, 1)).toBe('–')
    expect(formatNumber(Infinity, 1)).toBe('–')
    expect(formatNumber(-0.001, 1)).toBe('0.0')
    expect(formatNumber(1234.5, 1)).toBe('1,234.5')
  })

  it('formatQuantityUnit appends the label', () => {
    expect(formatQuantityUnit('load', 125000, 'ip', 'standard')).toBe('125,000 BTU/hr')
    expect(formatQuantityUnit('temp', 180, 'si', 'standard')).toBe('82.2 °C')
    expect(formatQuantityUnit('deltaT', 18, 'si', 1)).toBe('10.0 K')
    expect(formatQuantityUnit('volFlow', 60, 'ip', 'standard')).toBe('60.00 GPM')
  })
})

describe('input', () => {
  it('inputText', () => {
    expect(inputText('temp', 180, 'si')).toBe('82.2222')
    expect(inputText('load', 10_000, 'si')).toBe('2.9307')
    expect(inputText('deltaT', 20, 'si')).toBe('11.1111')
    expect(inputText('temp', 212, 'si')).toBe('100')
    expect(inputText('temp', 32, 'si')).toBe('0')
    expect(inputText('temp', 31.99999999, 'si')).toBe('0')
  })
  it('inputText IP is String(v)', () => {
    for (const v of [180, 0.1, -3, 1234567.5]) expect(inputText('temp', v, 'ip')).toBe(String(v))
  })
  it('parseInput null cases', () => {
    for (const sys of ['ip', 'si'] as const) {
      for (const t of ['', '  ', 'abc', '1e999', 'NaN']) {
        expect(parseInput('temp', t, sys)).toBeNull()
      }
    }
  })
  it('parseInput values', () => {
    close(parseInput('temp', '80', 'si')!, 176)
    close(parseInput('deltaT', '10', 'si')!, 18)
    expect(parseInput('load', '3', 'si')).toBe(3 / KW_PER_BTU_HR)
    expect(parseInput('temp', ' 180 ', 'ip')).toBe(180)
    expect(parseInput('load', '0', 'si')).toBe(0)
  })
})
