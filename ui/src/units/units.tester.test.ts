import { describe, expect, it } from 'vitest'
import { formatQuantity, formatQuantityUnit, fromIP, inputText, parseInput, toIP, type Quantity } from './units'

// Independent hand-computed references (published factors; no module constants).
describe('tester: units hand-computed values', () => {
  it('temperatures', () => {
    expect(fromIP('temp', 180, 'si')).toBeCloseTo(82.2222, 4)
    expect(fromIP('temp', 32, 'si')).toBe(0)
    expect(fromIP('temp', -40, 'si')).toBeCloseTo(-40, 12)
    expect(fromIP('temp', 250, 'si')).toBeCloseTo(121.1111, 4)
    expect(toIP('temp', 100, 'si')).toBeCloseTo(212, 10)
  })
  it('delta T', () => {
    expect(fromIP('deltaT', 20, 'si')).toBeCloseTo(11.1111, 4)
    expect(toIP('deltaT', 10, 'si')).toBeCloseTo(18, 12)
  })
  it('load', () => {
    expect(fromIP('load', 60000, 'si')).toBeCloseTo(17.5843, 4)
    expect(toIP('load', 1, 'si')).toBeCloseTo(3412.14, 1)
  })
  it('flows', () => {
    expect(fromIP('volFlow', 1, 'si')).toBeCloseTo(0.0630902, 7)
    expect(fromIP('massFlow', 1, 'si')).toBeCloseTo(0.000125998, 9)
    expect(fromIP('massFlow', 7936.64144, 'si')).toBeCloseTo(1, 6)
  })
  it('IP identity', () => {
    for (const q of ['temp', 'deltaT', 'load', 'massFlow', 'volFlow'] as Quantity[]) {
      expect(fromIP(q, 123.456, 'ip')).toBe(123.456)
      expect(toIP(q, 123.456, 'ip')).toBe(123.456)
    }
  })
  it('SI -> IP -> SI round trips', () => {
    let seed = 12345
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    for (const q of ['temp', 'deltaT', 'load', 'massFlow', 'volFlow'] as Quantity[]) {
      for (let i = 0; i < 500; i++) {
        const v = (rnd() - 0.3) * 1000
        const back = fromIP(q, toIP(q, v, 'si'), 'si')
        expect(Math.abs(back - v)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(v)))
      }
    }
  }, 30_000)
  it('limits shown in SI', () => {
    expect(formatQuantityUnit('temp', 32, 'si', 'standard')).toBe('0.0 °C')
    expect(formatQuantityUnit('temp', 250, 'si', 'standard')).toBe('121.1 °C')
    expect(formatQuantityUnit('load', 0, 'si', 'standard')).toBe('0.00 kW')
    expect(formatQuantityUnit('load', 60000, 'si', 'standard')).toBe('17.58 kW')
    expect(formatQuantity('volFlow', 60, 'si', 2)).toBe('3.79')
  })
  it('input', () => {
    expect(inputText('temp', 180, 'si')).toBe('82.2222')
    expect(inputText('deltaT', 20, 'si')).toBe('11.1111')
    expect(parseInput('temp', '100', 'si')).toBeCloseTo(212, 10)
    expect(parseInput('temp', 'x', 'si')).toBeNull()
    expect(parseInput('temp', '', 'ip')).toBeNull()
  })
})
