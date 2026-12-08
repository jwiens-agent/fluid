// V2.1-T12 AC1: formatting of air results (PLAN 60.5, 67.5) from the real v3 result
// fixtures (RC-S, RC-V4, RC-V9), in IP and SI, decimals 0-3 and 'standard', both views.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AnyObjectResult, CalculationResult, ComponentResult, RoomResult } from '../model/schema'
import type { Decimals } from '../units/units'
import { IP_STANDARD, pipeLabel, resultGroups, resultLines, resultRows, type DisplayOptions } from './format'

const root = `${process.cwd()}/../schema/examples/v3/results`
const load = (n: string) => JSON.parse(readFileSync(`${root}/${n}.result.json`, 'utf8')) as CalculationResult
const S = load('rc-s').results
const V4 = load('rc-v4-setpoint-miss').results
const V9 = load('rc-v9-series-transfer').results

const SI: DisplayOptions = { units: 'si', decimals: 'standard' }
const at = (units: 'ip' | 'si', decimals: Decimals): DisplayOptions => ({ units, decimals })
const NO_MASS = { massFlow: false, flow: true, temperature: true }
const ONLY_FLOW = { massFlow: false, flow: true, temperature: false }
const ONLY_TEMP = { massFlow: false, flow: false, temperature: true }

describe('view omitted keeps today\'s output', () => {
  it('water objects are unchanged, with or without the view argument', () => {
    const c1 = S.C1 as ComponentResult
    expect(resultLines(c1)).toEqual(['3,334 lb/hr', '6.66 GPM', '44.0 → 54.8 F'])
    expect(resultLines(c1, IP_STANDARD, undefined, 'water')).toEqual(resultLines(c1))
    expect(pipeLabel(S.P1)).toBe(pipeLabel(S.P1, IP_STANDARD, undefined, 'water'))
    expect(resultRows(c1).map(([k]) => k)).toEqual(['Mass flow', 'Flow', 'Inlet temperature', 'Outlet temperature', 'Load'])
    expect(resultRows(S.P1).map(([k]) => k)).toEqual(['Mass flow', 'Flow', 'Temperature'])
  })
  it('a boiler or chiller (no Air side block) ignores the view', () => {
    const ch = S.CH1 as ComponentResult
    expect(resultLines(ch, IP_STANDARD, undefined, 'airside')).toEqual(resultLines(ch))
    expect(resultRows(ch, IP_STANDARD, 'airside')).toEqual(resultRows(ch))
  })
})

describe('room (60.5)', () => {
  it('card lines in IP and SI', () => {
    expect(resultLines(S.R1)).toEqual(['4,994 lb/hr', '1,080 CFM', '55.0 → 75.0 F'])
    expect(resultLines(S.R1, SI)).toEqual(['0.629 kg/s', '509.7 L/s', '12.8 → 23.9 °C'])
  })
  it('Calculated room rows, IP', () => {
    expect(resultRows(S.R1)).toEqual([
      ['Mass flow', '4,994 lb/hr'],
      ['Air flow', '1,080 CFM'],
      ['Supply temperature', '55.0 F'],
      ['Return temperature', '75.0 F'],
      ['Load', '24,000 BTU/hr'],
      ['Airflow mode', 'Calculated'],
    ])
  })
  it('SI rows convert every quantity', () => {
    expect(resultRows(S.R1, SI)).toEqual([
      ['Mass flow', '0.629 kg/s'],
      ['Air flow', '509.7 L/s'],
      ['Supply temperature', '12.8 °C'],
      ['Return temperature', '23.9 °C'],
      ['Load', '7.03 kW'],
      ['Airflow mode', 'Calculated'],
    ])
  })
  it('RC-V4 R2: User airflow, "Room temperature" 76.3 F', () => {
    const rows = resultRows(V4.R2)
    expect(rows).toContainEqual(['Airflow mode', 'User airflow'])
    expect(rows).toContainEqual(['Room temperature', '76.3 F'])
    expect(rows.map(([k]) => k)).not.toContain('Return temperature')
    expect(resultRows(V4.R2, SI)).toContainEqual(['Room temperature', '24.6 °C'])
  })
  it('RC-V9 R2: Transfer, "Room temperature" 74.8 F; a Calculated room keeps "Return temperature"', () => {
    expect(resultRows(V9.R2)).toContainEqual(['Airflow mode', 'Transfer'])
    expect(resultRows(V9.R2)).toContainEqual(['Room temperature', '74.8 F'])
    expect(resultRows(V9.R1).map(([k]) => k)).toContain('Return temperature')
    expect(resultRows(V9.R1)).toContainEqual(['Airflow mode', 'Calculated'])
  })
  it('card lines are unchanged by the mode (a User room still shows supply → return)', () => {
    expect(resultLines(V4.R2)).toEqual(['5,876 lb/hr', '1,313 CFM', '72.0 → 76.3 F'])
  })
  it('Card values checkboxes apply to the room', () => {
    expect(resultLines(S.R1, IP_STANDARD, NO_MASS)).toEqual(['1,080 CFM', '55.0 → 75.0 F'])
    expect(resultLines(S.R1, IP_STANDARD, ONLY_FLOW)).toEqual(['1,080 CFM'])
    expect(resultLines(S.R1, IP_STANDARD, ONLY_TEMP)).toEqual(['55.0 → 75.0 F'])
    expect(resultLines(S.R1, IP_STANDARD, { massFlow: false, flow: false, temperature: false })).toEqual([])
  })
})

describe('duct and duct junction (60.5)', () => {
  it('duct label `lb/hr · CFM · F`', () => {
    expect(pipeLabel(V4.D1)).toBe('5,876 lb/hr · 1,271 CFM · 55.0 F')
    expect(pipeLabel(V4.D1, SI)).toBe('0.740 kg/s · 599.7 L/s · 12.8 °C')
  })
  it('duct rows', () => {
    expect(resultRows(V4.D1)).toEqual([
      ['Mass flow', '5,876 lb/hr'],
      ['Air flow', '1,271 CFM'],
      ['Temperature', '55.0 F'],
    ])
  })
  it('duct junction lines and rows', () => {
    expect(resultLines(S.DJ1)).toEqual(['7,932 lb/hr', '55.0 F'])
    expect(resultLines(S.DJ1, SI)).toEqual(['0.999 kg/s', '12.8 °C'])
    expect(resultRows(S.DJ2)).toEqual([
      ['Mass flow', '7,932 lb/hr'],
      ['Temperature', '73.9 F'],
    ])
  })
  it('Card values checkboxes apply to air lines', () => {
    expect(pipeLabel(V4.D1, IP_STANDARD, ONLY_FLOW)).toBe('1,271 CFM')
    expect(pipeLabel(V4.D1, IP_STANDARD, ONLY_TEMP)).toBe('55.0 F')
    expect(resultLines(S.DJ1, IP_STANDARD, ONLY_FLOW)).toEqual([])
    expect(resultLines(S.DJ1, IP_STANDARD, ONLY_TEMP)).toEqual(['55.0 F'])
  })
  it('decimals 0-3 and standard', () => {
    const d = V4.D1
    expect(pipeLabel(d, at('ip', 0))).toBe('5,876 lb/hr · 1,271 CFM · 55 F')
    expect(pipeLabel(d, at('ip', 1))).toBe('5,875.5 lb/hr · 1,270.6 CFM · 55.0 F')
    expect(pipeLabel(d, at('ip', 2))).toBe('5,875.52 lb/hr · 1,270.62 CFM · 55.00 F')
    expect(pipeLabel(d, at('ip', 3))).toBe('5,875.523 lb/hr · 1,270.625 CFM · 55.000 F')
    expect(pipeLabel(d, at('ip', 'standard'))).toBe('5,876 lb/hr · 1,271 CFM · 55.0 F')
    expect(pipeLabel(d, at('si', 0))).toBe('1 kg/s · 600 L/s · 13 °C')
    expect(pipeLabel(d, at('si', 2))).toBe('0.74 kg/s · 599.67 L/s · 12.78 °C')
    expect(pipeLabel(d, at('si', 3))).toBe('0.740 kg/s · 599.668 L/s · 12.778 °C')
  })
})

describe('Air side coil (60.5)', () => {
  const c1 = S.C1 as ComponentResult
  it('Water view: today\'s water lines', () => {
    expect(resultLines(c1, IP_STANDARD, undefined, 'water')).toEqual(['3,334 lb/hr', '6.66 GPM', '44.0 → 54.8 F'])
  })
  it('Airside view card: air mass flow, CFM | L/s, air in → out', () => {
    expect(resultLines(c1, IP_STANDARD, undefined, 'airside')).toEqual(['7,932 lb/hr', '1,778 CFM', '73.9 → 55.0 F'])
    expect(resultLines(c1, SI, undefined, 'airside')).toEqual(['0.999 kg/s', '839.3 L/s', '23.3 → 12.8 °C'])
  })
  it('Card values checkboxes apply to the air lines', () => {
    expect(resultLines(c1, IP_STANDARD, NO_MASS, 'airside')).toEqual(['1,778 CFM', '73.9 → 55.0 F'])
    expect(resultLines(c1, IP_STANDARD, ONLY_FLOW, 'airside')).toEqual(['1,778 CFM'])
    expect(resultLines(c1, IP_STANDARD, ONLY_TEMP, 'airside')).toEqual(['73.9 → 55.0 F'])
  })
  it('Airside view rows: Air side, Water side and Coil groups', () => {
    const g = resultGroups(c1, IP_STANDARD, 'airside')
    expect(g.map((x) => x.title)).toEqual(['Air side', 'Water side', 'Coil'])
    expect(g[0].rows).toEqual([
      ['Air mass flow', '7,932 lb/hr'],
      ['Air flow', '1,778 CFM'],
      ['Entering air', '73.9 F'],
      ['Leaving air', '55.0 F'],
      ['Load', '36,000 BTU/hr'],
    ])
    expect(g[1].rows).toEqual([
      ['Water mass flow', '3,334 lb/hr'],
      ['Water flow', '6.66 GPM'],
      ['Entering water', '44.0 F'],
      ['Leaving water', '54.8 F'],
      ['Water dT', '10.8 F'],
    ])
    expect(g[2].rows).toEqual([
      ['Effectiveness', '0.632'],
      ['UA', '2,451 BTU/hr·F'],
    ])
  })
  it('SI rows: water dT is a difference, UA is W/K', () => {
    const g = resultGroups(c1, SI, 'airside')
    expect(g[0].rows[0]).toEqual(['Air mass flow', '0.999 kg/s'])
    expect(g[0].rows[1]).toEqual(['Air flow', '839.3 L/s'])
    expect(g[0].rows[4]).toEqual(['Load', '10.55 kW'])
    expect(g[1].rows[1]).toEqual(['Water flow', '0.420 L/s'])
    expect(g[1].rows[4]).toEqual(['Water dT', '6.0 K'])
    expect(g[2].rows).toEqual([
      ['Effectiveness', '0.632'],
      ['UA', '1,292.8 W/K'],
    ])
  })
  it('Water view rows: today\'s rows only (the Air side groups are for the Airside view)', () => {
    const g = resultGroups(c1, IP_STANDARD, 'water')
    expect(g).toHaveLength(1)
    expect(g[0].rows.map(([k]) => k)).toEqual(['Mass flow', 'Flow', 'Inlet temperature', 'Outlet temperature', 'Load'])
    expect(resultRows(c1, IP_STANDARD, 'airside')).toHaveLength(12)
  })
  it('decimals 0-3 apply to the air lines', () => {
    expect(resultLines(c1, at('ip', 0), undefined, 'airside')).toEqual(['7,932 lb/hr', '1,778 CFM', '74 → 55 F'])
    expect(resultLines(c1, at('ip', 3), undefined, 'airside')).toEqual(['7,931.956 lb/hr', '1,778.298 CFM', '73.889 → 55.000 F'])
    expect(resultLines(c1, at('si', 1), undefined, 'airside')).toEqual(['1.0 kg/s', '839.3 L/s', '23.3 → 12.8 °C'])
  })
})

describe('mixed shapes', () => {
  it('every result of the three fixtures formats in every view without a non-finite value', () => {
    for (const all of [S, V4, V9]) {
      for (const r of Object.values(all) as AnyObjectResult[]) {
        for (const view of ['water', 'airside'] as const) {
          for (const o of [IP_STANDARD, SI]) {
            const text = [...resultLines(r, o, undefined, view), ...resultRows(r, o, view).map(([, v]) => v)].join(' ')
            expect(text).not.toMatch(/NaN|undefined|–/)
          }
        }
      }
    }
  })
  it('an unknown airflow mode does not throw', () => {
    const r = { ...(V4.R2 as RoomResult), airflow_mode: 'bogus' } as unknown as RoomResult
    expect(resultRows(r)).toContainEqual(['Airflow mode', 'bogus'])
  })
})
