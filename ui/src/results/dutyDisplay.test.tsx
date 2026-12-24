// V2.1.1-T7: the "Duty: ..." line of the Inspector's Results (R31.4), and nothing else changed.
import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, ComponentResult, SystemDescription } from '../model/schema'
import { resetPreferences, usePrefs } from '../prefs/prefs'
import { useFluidStore } from '../store'
import { ObjectResults } from './ObjectResults'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const drawing = (n: string): SystemDescription => {
  const r = parseDrawing(read(`v4/valid/${n}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const RC_S = drawing('rc-s')
const RC_S_RESULT = read<CalculationResult>('v4/results/rc-s.result.json')

function show(id: string, doc: SystemDescription, result: CalculationResult) {
  const st = useFluidStore.getState()
  st.resetDocument(doc)
  st.setResult(result)
  return render(<ObjectResults id={id} />)
}
const section = () => screen.getByRole('region', { name: 'Results' })

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
})

describe('Duty line', () => {
  it.each(['C1', 'C2', 'R1', 'R2', 'R3'])('RC-S %s shows "Duty: Cooling" once', (id) => {
    show(id, RC_S, RC_S_RESULT)
    expect(within(section()).getAllByText(/Duty/).map((e) => e.textContent)).toEqual(['Duty: Cooling'])
  })

  it.each(['C1', 'C2', 'C3'])('AC5 %s (negative Direct load) shows "Duty: Heating"', (id) => {
    show(id, drawing('ac5-parallel-coils'), read<CalculationResult>('results/ac5.result.json'))
    expect(within(section()).getByText('Duty: Heating')).toBeInTheDocument()
  })

  it('a zero-duty Air side coil shows "Duty: None"', () => {
    const c1 = RC_S_RESULT.results.C1 as ComponentResult
    const air = c1.air_side!
    const off: ComponentResult = { ...c1, air_side: { ...air, leaving_air_temp_f: air.entering_air_temp_f } }
    show('C1', RC_S, { ...RC_S_RESULT, results: { ...RC_S_RESULT.results, C1: off } })
    expect(within(section()).getByText('Duty: None')).toBeInTheDocument()
  })

  it('is the same in SI', () => {
    usePrefs.getState().setPref('units', 'si')
    show('C1', RC_S, RC_S_RESULT)
    expect(within(section()).getByText('Duty: Cooling')).toBeInTheDocument()
  })

  // V2.1.1-T15 regression: the canvas checkboxes never reach the Inspector (R16.3).
  it.each(['C1', 'R1'])('%s keeps its duty and every value with all card values, Duty and Show results off', (id) => {
    const { unmount } = show(id, RC_S, RC_S_RESULT)
    const all = section().textContent
    unmount()
    const p = usePrefs.getState()
    p.setPref('showDuty', false)
    p.setPref('cardValues', { massFlow: false, flow: false, temperature: false })
    p.setPref('showResults', false)
    show(id, RC_S, RC_S_RESULT)
    expect(within(section()).getByText('Duty: Cooling')).toBeInTheDocument()
    expect(section().textContent).toBe(all)
  })

  it.each(['CH1', 'P1', 'D1', 'DJ1'])('%s has results but no duty', (id) => {
    show(id, RC_S, RC_S_RESULT)
    expect(within(section()).queryByText(/Duty/)).toBeNull()
  })
})
