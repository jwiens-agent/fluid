// T12 format.ts unit tests (PLAN section 6 formatting rules).
import { describe, expect, it } from 'vitest'
import {
  formatGpm,
  formatLoad,
  formatMassFlow,
  formatTemp,
  formatTempRange,
  pipeLabel,
  resultLines,
} from './format'

describe('format', () => {
  it('lb/hr: 0 decimals with thousands separators', () => {
    expect(formatMassFlow(2994.925)).toBe('2,995')
    expect(formatMassFlow(8151.102)).toBe('8,151')
    expect(formatMassFlow(999.5)).toBe('1,000')
    expect(formatMassFlow(1234567.4)).toBe('1,234,567')
    expect(formatMassFlow(0)).toBe('0')
  })

  it('GPM: 2 decimals', () => {
    expect(formatGpm(6.163)).toBe('6.16')
    expect(formatGpm(16.7734)).toBe('16.77')
    expect(formatGpm(5.477)).toBe('5.48')
    expect(formatGpm(5)).toBe('5.00')
    expect(formatGpm(1234.5)).toBe('1,234.50')
  })

  it('temperature: 1 decimal', () => {
    expect(formatTemp(164.6938)).toBe('164.7')
    expect(formatTemp(180)).toBe('180.0')
    expect(formatTemp(150.0115)).toBe('150.0')
    expect(formatTemp(32)).toBe('32.0')
  })

  it('load: 0 decimals with thousands separators', () => {
    expect(formatLoad(125000)).toBe('125,000')
    expect(formatLoad(60000.4)).toBe('60,000')
  })

  it('never prints a negative zero', () => {
    expect(formatTemp(-0.01)).toBe('0.0')
    expect(formatMassFlow(-0.2)).toBe('0')
  })

  it('non-finite values show a dash, not NaN', () => {
    expect(formatGpm(NaN)).toBe('–')
    expect(formatTemp(Infinity)).toBe('–')
  })

  it('formats a temperature range and result lines', () => {
    expect(formatTempRange(180, 160)).toBe('180.0 → 160.0 F')
    expect(
      resultLines({
        kind: 'coil',
        mass_flow_lb_hr: 2994.925,
        gpm: 6.163,
        inlet_temp_f: 180,
        outlet_temp_f: 160,
        load_btu_hr: 60000,
      }),
    ).toEqual(['2,995 lb/hr', '6.16 GPM', '180.0 → 160.0 F'])
    expect(resultLines({ kind: 'junction', mass_flow_lb_hr: 8151.102, temp_f: 164.6938 })).toEqual([
      '8,151 lb/hr',
      '164.7 F',
    ])
    expect(pipeLabel({ kind: 'pipe', direction: 'a_to_b', mass_flow_lb_hr: 8151.102, gpm: 16.7734, temp_f: 180 })).toBe(
      '8,151 lb/hr · 16.77 GPM · 180.0 F',
    )
  })
})
