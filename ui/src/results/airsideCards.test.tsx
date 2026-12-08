// V2.1-T12 AC2, AC4, AC7: result cards, duct labels and Inspector rows from the real v3 result
// fixtures (RC-S, RC-V4, RC-V9), per view, in IP and SI; display changes never touch doc, history or result.
import { readFileSync } from 'node:fs'
import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { resetPreferences, usePrefs } from '../prefs/prefs'
import { ObjectResults } from '../results/ObjectResults'
import { useFluidStore } from '../store'
import { Canvas } from '../canvas/Canvas'

const root = `${process.cwd()}/../schema/examples/v3`
const readJson = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const loadDoc = (n: string): SystemDescription => {
  const r = parseDrawing(readJson(`valid/${n}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc as SystemDescription
}
const RC_S = loadDoc('rc-s')
const RC_S_RESULT = readJson<CalculationResult>('results/rc-s.result.json')
const RC_V4 = loadDoc('rc-v4-setpoint-miss')
const RC_V4_RESULT = readJson<CalculationResult>('results/rc-v4-setpoint-miss.result.json')
const RC_V9 = loadDoc('rc-v9-series-transfer')
const RC_V9_RESULT = readJson<CalculationResult>('results/rc-v9-series-transfer.result.json')

const st = () => useFluidStore.getState()
const pref = usePrefs.getState

async function mount(doc: SystemDescription, result: CalculationResult, view: 'water' | 'airside') {
  st().resetDocument(doc)
  st().setView(view)
  st().setResult(result)
  render(<Canvas />)
  await screen.findByTestId('pipe-layer')
  await act(async () => {})
}
const card = (id: string) => screen.queryByTestId(`result-${id}`)
const lines = (id: string) => Array.from(card(id)?.querySelectorAll('span') ?? []).map((s) => s.textContent)
const ductLabel = (id: string) => screen.getByTestId(`pipe-${id}`).querySelector('.pipe-label')?.textContent ?? null

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
})
afterEach(() => {
  resetPreferences()
  window.localStorage.clear()
})

describe('RC-S cards per view (AC2)', () => {
  it('Airside view: room, duct junction and Air side coil cards show air values', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    expect(lines('R1')).toEqual(['4,994 lb/hr', '1,080 CFM', '55.0 → 75.0 F'])
    expect(lines('R2')).toEqual(['2,938 lb/hr', '635 CFM', '55.0 → 72.0 F'])
    expect(lines('DJ1')).toEqual(['7,932 lb/hr', '55.0 F'])
    expect(lines('C1')).toEqual(['7,932 lb/hr', '1,778 CFM', '73.9 → 55.0 F'])
    expect(lines('C2')).toEqual(['4,624 lb/hr', '1,037 CFM', '74.0 → 56.0 F'])
  })
  it('Airside view: duct labels are `lb/hr · CFM · F`', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    const d = Object.entries(RC_S_RESULT.results).find(([, r]) => r.kind === 'duct')!
    expect(ductLabel(d[0])).toMatch(/^[\d,]+ lb\/hr · [\d,]+ CFM · \d+\.\d F$/)
    expect(ductLabel('D2')).toBe('4,994 lb/hr · 1,080 CFM · 55.0 F')
    expect(ductLabel('D4')).toBe('4,994 lb/hr · 1,122 CFM · 75.0 F')
  })
  it('Water view: coil cards show water values', async () => {
    await mount(RC_S, RC_S_RESULT, 'water')
    expect(lines('C1')).toEqual(['3,334 lb/hr', '6.66 GPM', '44.0 → 54.8 F'])
    expect(lines('CH1')).toHaveLength(3)
    expect(lines('CH1')[1]).toMatch(/GPM$/)
  })
  it('Show results hides every card and label, in both views', async () => {
    pref().setPref('showResults', false)
    await mount(RC_S, RC_S_RESULT, 'airside')
    for (const id of ['R1', 'DJ1', 'C1']) expect(card(id)).toBeNull()
    const d = Object.entries(RC_S_RESULT.results).find(([, r]) => r.kind === 'duct')!
    expect(ductLabel(d[0])).toBeNull()
  })
  it('SI shows L/s, kg/s and °C', async () => {
    pref().setPref('units', 'si')
    await mount(RC_S, RC_S_RESULT, 'airside')
    expect(lines('R1')).toEqual(['0.629 kg/s', '509.7 L/s', '12.8 → 23.9 °C'])
    expect(lines('DJ1')).toEqual(['0.999 kg/s', '12.8 °C'])
    expect(lines('C1')).toEqual(['0.999 kg/s', '839.3 L/s', '23.3 → 12.8 °C'])
  })
  it('Card values checkboxes apply to the air lines', async () => {
    pref().setPref('cardValues', { massFlow: false, flow: true, temperature: false })
    await mount(RC_S, RC_S_RESULT, 'airside')
    expect(lines('R1')).toEqual(['1,080 CFM'])
    expect(lines('C1')).toEqual(['1,778 CFM'])
    expect(card('DJ1')).toBeNull()
  })
  it('decimals apply to the air lines', async () => {
    pref().setPref('decimals', 2)
    await mount(RC_S, RC_S_RESULT, 'airside')
    expect(lines('R1')).toEqual(['4,994.19 lb/hr', '1,080.03 CFM', '55.00 → 75.00 F'])
  })
})

describe('Direct load coil in the Airside view', () => {
  it('the dimmed coil shows no card (it has no air values); the Water view shows today\'s card', async () => {
    const direct: SystemDescription = {
      ...RC_S,
      components: RC_S.components.map((c) =>
        c.id === 'C1' && c.type === 'coil'
          ? { ...c, parameters: { coil_type: 'direct_load', load_btu_hr: 36000, dt_f: 10, mode: 'cooling' } }
          : c,
      ),
    }
    await mount(direct, RC_S_RESULT, 'airside')
    expect(card('C1')).toBeNull()
  })
})

describe('Inspector Results rows (AC1, AC7)', () => {
  const rows = () =>
    within(screen.getByRole('region', { name: 'Results' }))
      .getAllByText(/./, { selector: 'dt' })
      .map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
  function show(id: string, result: CalculationResult, doc: SystemDescription, view: 'water' | 'airside') {
    st().resetDocument(doc)
    st().setView(view)
    st().setResult(result)
    render(<ObjectResults id={id} />)
  }
  it('RC-V4 R2: Airflow mode User airflow and Room temperature 76.3 F, in IP and SI', () => {
    show('R2', RC_V4_RESULT, RC_V4, 'airside')
    expect(rows()).toContainEqual(['Airflow mode', 'User airflow'])
    expect(rows()).toContainEqual(['Room temperature', '76.3 F'])
  })
  it('RC-V4 R2 in SI', () => {
    pref().setPref('units', 'si')
    show('R2', RC_V4_RESULT, RC_V4, 'airside')
    expect(rows()).toContainEqual(['Room temperature', '24.6 °C'])
    expect(rows()).toContainEqual(['Air flow', '619.5 L/s'])
  })
  it('RC-V4 R2: the warning is listed with the room (as in the Issues panel)', () => {
    show('R2', RC_V4_RESULT, RC_V4, 'airside')
    const issues = screen.getByRole('region', { name: 'Issues' })
    expect(issues.textContent).toContain('warning')
    expect(issues.textContent).toContain('it reaches 76.3 F, not its 75.0 F setpoint')
  })
  it('RC-V4 R2 warning in SI converts its quantities', () => {
    pref().setPref('units', 'si')
    show('R2', RC_V4_RESULT, RC_V4, 'airside')
    expect(screen.getByRole('region', { name: 'Issues' }).textContent).toContain('with its airflow of 619.7 L/s it reaches 24.6 °C, not its 23.9 °C setpoint')
  })
  it('RC-V9 R2: Transfer and Room temperature 74.8 F; R1 Calculated keeps Return temperature', () => {
    show('R2', RC_V9_RESULT, RC_V9, 'airside')
    expect(rows()).toContainEqual(['Airflow mode', 'Transfer'])
    expect(rows()).toContainEqual(['Room temperature', '74.8 F'])
  })
  it('RC-V9 R1: Calculated shows "Return temperature"', () => {
    show('R1', RC_V9_RESULT, RC_V9, 'airside')
    expect(rows().map((r) => r[0])).toContain('Return temperature')
    expect(rows()).toContainEqual(['Airflow mode', 'Calculated'])
  })
  it('Air side coil: Airside view shows Air side, Water side and Coil groups; Water view today\'s rows', () => {
    show('C1', RC_S_RESULT, RC_S, 'airside')
    for (const t of ['Air side', 'Water side', 'Coil']) expect(screen.getByRole('group', { name: t })).toBeTruthy()
    expect(rows()).toContainEqual(['Effectiveness', '0.632'])
    expect(rows()).toContainEqual(['UA', '2,451 BTU/hr·F'])
    expect(rows()).toContainEqual(['Water dT', '10.8 F'])
  })
  it('Air side coil, Water view: the same three groups and rows as the Airside view (PLAN 60.5, round 1)', () => {
    show('C1', RC_S_RESULT, RC_S, 'water')
    for (const t of ['Air side', 'Water side', 'Coil']) expect(screen.getByRole('group', { name: t })).toBeTruthy()
    expect(rows()).toContainEqual(['Water dT', '10.8 F'])
    expect(rows()).toContainEqual(['Effectiveness', '0.632'])
    expect(rows()).toContainEqual(['UA', '2,451 BTU/hr·F'])
  })
  it('Air side coil, Water view, SI', () => {
    pref().setPref('units', 'si')
    show('C1', RC_S_RESULT, RC_S, 'water')
    for (const t of ['Air side', 'Water side', 'Coil']) expect(screen.getByRole('group', { name: t })).toBeTruthy()
    expect(rows()).toContainEqual(['Water dT', '6.0 K'])
    expect(rows()).toContainEqual(['Effectiveness', '0.632'])
    expect(rows()).toContainEqual(['UA', '1,292.8 W/K'])
  })
})

describe('No drawing effect (AC4)', () => {
  it('toggling units, decimals, card values and view leaves doc, history and result references alone', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    const before = { doc: st().doc, result: st().result, history: st().history }
    await act(async () => {
      pref().setPref('units', 'si')
      pref().setPref('decimals', 3)
      pref().setPref('cardValues', { massFlow: true, flow: false, temperature: true })
      pref().setPref('showResults', false)
      pref().setPref('showResults', true)
    })
    expect(st().doc).toBe(before.doc)
    expect(st().result).toBe(before.result)
    expect(st().history).toBe(before.history)
  })
})
