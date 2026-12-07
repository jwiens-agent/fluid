// P3.2-T7 acceptance criterion 1: result formatting with display options (PLAN 46.4, 48.2).
import { describe, expect, it } from 'vitest'
import type { CardValues } from '../prefs/prefs'
import type { ComponentResult, JunctionResult, ObjectResult, PipeResult } from '../model/schema'
import { fromIP, type Decimals, type UnitSystem } from '../units/units'
import {
  ALL_VALUES,
  IP_STANDARD,
  formatGpmUnit,
  formatLoadUnit,
  formatMassFlowUnit,
  formatTempRange,
  formatTempUnit,
  pipeLabel,
  resultLines,
  resultRows,
} from './format'

const coil: ComponentResult = {
  kind: 'coil',
  mass_flow_lb_hr: 2994.925,
  gpm: 6.163,
  inlet_temp_f: 180,
  outlet_temp_f: 160,
  load_btu_hr: 60000,
}
const junction: JunctionResult = { kind: 'junction', mass_flow_lb_hr: 8151.102, temp_f: 164.6938 }
const pipe: PipeResult = { kind: 'pipe', direction: 'a_to_b', mass_flow_lb_hr: 2994.925, gpm: 6.163, temp_f: 180 }

const opts = (units: UnitSystem, decimals: Decimals) => ({ units, decimals })

describe('defaults equal today', () => {
  it('resultLines and pipeLabel with no options give the Phase 3 output', () => {
    expect(resultLines(coil)).toEqual([
      `${formatMassFlowUnit(coil.mass_flow_lb_hr)}`,
      formatGpmUnit(coil.gpm),
      formatTempRange(180, 160),
    ])
    expect(resultLines(coil)).toEqual(['2,995 lb/hr', '6.16 GPM', '180.0 → 160.0 F'])
    expect(resultLines(junction)).toEqual(['8,151 lb/hr', '164.7 F'])
    expect(resultLines(pipe)).toEqual(['2,995 lb/hr', '6.16 GPM', '180.0 F'])
    expect(pipeLabel(pipe)).toBe('2,995 lb/hr · 6.16 GPM · 180.0 F')
    expect(resultLines(coil, IP_STANDARD, ALL_VALUES)).toEqual(resultLines(coil))
  })
})

describe('card value checkboxes', () => {
  const combos: CardValues[] = []
  for (const massFlow of [true, false])
    for (const flow of [true, false])
      for (const temperature of [true, false]) combos.push({ massFlow, flow, temperature })

  it('covers 8 combinations', () => expect(combos).toHaveLength(8))

  it.each(combos)('component, junction and pipe lines in order for %o', (v) => {
    const pick = (all: string[], flags: boolean[]) => all.filter((_, i) => flags[i])
    expect(resultLines(coil, IP_STANDARD, v)).toEqual(
      pick(['2,995 lb/hr', '6.16 GPM', '180.0 → 160.0 F'], [v.massFlow, v.flow, v.temperature]),
    )
    // Junctions have no flow line.
    expect(resultLines(junction, IP_STANDARD, v)).toEqual(
      pick(['8,151 lb/hr', '164.7 F'], [v.massFlow, v.temperature]),
    )
    expect(resultLines(pipe, IP_STANDARD, v)).toEqual(
      pick(['2,995 lb/hr', '6.16 GPM', '180.0 F'], [v.massFlow, v.flow, v.temperature]),
    )
    expect(pipeLabel(pipe, IP_STANDARD, v)).toBe(resultLines(pipe, IP_STANDARD, v).join(' · '))
  })

  it('all off gives [] and the empty label', () => {
    const none: CardValues = { massFlow: false, flow: false, temperature: false }
    for (const r of [coil, junction, pipe] as ObjectResult[]) {
      expect(resultLines(r, IP_STANDARD, none)).toEqual([])
      expect(pipeLabel(r, IP_STANDARD, none)).toBe('')
    }
  })
})

describe('decimals and units', () => {
  const table: [UnitSystem, Decimals, string[], string[], string[]][] = [
    ['ip', 'standard', ['2,995 lb/hr', '6.16 GPM', '180.0 → 160.0 F'], ['8,151 lb/hr', '164.7 F'], ['2,995 lb/hr', '6.16 GPM', '180.0 F']],
    ['ip', 0, ['2,995 lb/hr', '6 GPM', '180 → 160 F'], ['8,151 lb/hr', '165 F'], ['2,995 lb/hr', '6 GPM', '180 F']],
    ['ip', 1, ['2,994.9 lb/hr', '6.2 GPM', '180.0 → 160.0 F'], ['8,151.1 lb/hr', '164.7 F'], ['2,994.9 lb/hr', '6.2 GPM', '180.0 F']],
    ['ip', 2, ['2,994.93 lb/hr', '6.16 GPM', '180.00 → 160.00 F'], ['8,151.10 lb/hr', '164.69 F'], ['2,994.93 lb/hr', '6.16 GPM', '180.00 F']],
    ['ip', 3, ['2,994.925 lb/hr', '6.163 GPM', '180.000 → 160.000 F'], ['8,151.102 lb/hr', '164.694 F'], ['2,994.925 lb/hr', '6.163 GPM', '180.000 F']],
    ['si', 'standard', ['0.377 kg/s', '0.389 L/s', '82.2 → 71.1 °C'], ['1.027 kg/s', '73.7 °C'], ['0.377 kg/s', '0.389 L/s', '82.2 °C']],
    ['si', 0, ['0 kg/s', '0 L/s', '82 → 71 °C'], ['1 kg/s', '74 °C'], ['0 kg/s', '0 L/s', '82 °C']],
    ['si', 3, ['0.377 kg/s', '0.389 L/s', '82.222 → 71.111 °C'], ['1.027 kg/s', '73.719 °C'], ['0.377 kg/s', '0.389 L/s', '82.222 °C']],
  ]
  it.each(table)('%s / %s', (units, decimals, c, j, p) => {
    const o = opts(units, decimals)
    expect(resultLines(coil, o)).toEqual(c)
    expect(resultLines(junction, o)).toEqual(j)
    expect(resultLines(pipe, o)).toEqual(p)
    expect(pipeLabel(pipe, o)).toBe(p.join(' · '))
  })

  it('hand-computed SI conversions', () => {
    // 2994.925 lb/hr × 0.45359237 / 3600 = 0.3773542 kg/s
    expect(fromIP('massFlow', 2994.925, 'si')).toBeCloseTo(0.3773542, 6)
    // 6.163 GPM × 3.785411784 / 60 = 0.3888249 L/s
    expect(fromIP('volFlow', 6.163, 'si')).toBeCloseTo(0.3888249, 6)
    expect(resultLines(coil, opts('si', 3)).slice(0, 2)).toEqual(['0.377 kg/s', '0.389 L/s'])
    // (180 − 32) × 5 / 9 = 82.2222 °C
    expect(resultLines(coil, opts('si', 3))[2]).toBe('82.222 → 71.111 °C')
  })

  it('does not modify its input', () => {
    const copy = JSON.stringify(coil)
    resultLines(coil, opts('si', 3))
    resultRows(coil, opts('si', 3))
    expect(JSON.stringify(coil)).toBe(copy)
  })
})

describe('resultRows', () => {
  it('has every row of today\'s Inspector, whatever the options', () => {
    for (const o of [IP_STANDARD, opts('si', 0), opts('si', 'standard'), opts('ip', 3)]) {
      expect(resultRows(coil, o).map((r) => r[0])).toEqual([
        'Mass flow', 'Flow', 'Inlet temperature', 'Outlet temperature', 'Load',
      ])
      expect(resultRows(pipe, o).map((r) => r[0])).toEqual(['Mass flow', 'Flow', 'Temperature'])
      expect(resultRows(junction, o).map((r) => r[0])).toEqual(['Mass flow', 'Temperature'])
    }
  })
  it('IP standard equals the old per-value formatters', () => {
    expect(resultRows(coil)).toEqual([
      ['Mass flow', formatMassFlowUnit(2994.925)],
      ['Flow', formatGpmUnit(6.163)],
      ['Inlet temperature', formatTempUnit(180)],
      ['Outlet temperature', formatTempUnit(160)],
      ['Load', formatLoadUnit(60000)],
    ])
  })
  it('SI rows', () => {
    expect(resultRows(coil, opts('si', 'standard'))).toEqual([
      ['Mass flow', '0.377 kg/s'],
      ['Flow', '0.389 L/s'],
      ['Inlet temperature', '82.2 °C'],
      ['Outlet temperature', '71.1 °C'],
      ['Load', '17.58 kW'],
    ])
    // 60,000 BTU/hr × 1055.05585262 / 3,600,000 = 17.5843 kW
    expect(resultRows(coil, opts('si', 3))[4]).toEqual(['Load', '17.584 kW'])
  })
})
