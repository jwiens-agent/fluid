// V2.1.1-T7 tester cases (TEST_HANDOFF live cases 4-7 and edge cases) that the developer tests do not cover.
// `duty.tester.fixtures.json` holds live API results (engine 0.1.0) for rc-r2 and for RC-S with R2 set to
// User airflow, 600 CFM, load 0.
import { readFileSync } from 'node:fs'
import { act, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, ComponentResult, SystemDescription } from '../model/schema'
import { resetPreferences } from '../prefs/prefs'
import { useFluidStore } from '../store'
import { ObjectResults } from './ObjectResults'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(p, 'utf8')) as T
const drawing = (n: string): SystemDescription => {
  const r = parseDrawing(read(`${root}/v4/valid/${n}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const LIVE = read<Record<'rcR2' | 'rcSR2Zero', CalculationResult>>(`${process.cwd()}/src/results/duty.tester.fixtures.json`)
const RC_S = drawing('rc-s')
const RC_S_RESULT = read<CalculationResult>(`${root}/v4/results/rc-s.result.json`)
/** RC-S with R2 on User airflow, 600 CFM, load 0. */
const R2_ZERO: SystemDescription = {
  ...RC_S,
  rooms: RC_S.rooms.map((r) =>
    r.id === 'R2' ? { ...r, parameters: { ...r.parameters, airflow_mode: 'user', airflow_cfm: 600, load_btu_hr: 0 } } : r,
  ),
}

const st = () => useFluidStore.getState()
function show(id: string, doc: SystemDescription, result: CalculationResult) {
  st().resetDocument(doc)
  st().setResult(result)
  return render(<ObjectResults id={id} />)
}
const duty = () => within(screen.getByRole('region', { name: 'Results' })).queryAllByText(/^Duty:/).map((e) => e.textContent)
const row = (name: string) => screen.getByText(name, { selector: 'dt' }).nextElementSibling?.textContent

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
})

describe('live cases from engine results', () => {
  it.each(['C1', 'R1'])('case 4: RC-R2 %s is Heating', (id) => {
    show(id, drawing('rc-r2'), LIVE.rcR2)
    expect(duty()).toEqual(['Duty: Heating'])
    if (id === 'C1') expect([row('Entering air'), row('Leaving air')]).toEqual(['70.0 F', '95.0 F'])
    // Room results keep the load magnitude (T2 ruling).
    expect(row('Load')).toBe('30,000 BTU/hr')
  })

  it.each([
    ['R2', 'Duty: None'],
    ['C1', 'Duty: Cooling'],
  ])('case 5: zero-load room, %s shows "%s"', (id, text) => {
    show(id, R2_ZERO, LIVE.rcSR2Zero)
    expect(duty()).toEqual([text])
  })

  it('case 2: a negative Direct load keeps a positive Load row', () => {
    show('C1', drawing('ac5-parallel-coils'), read<CalculationResult>(`${root}/results/ac5.result.json`))
    expect(row('Load')).toBe('60,000 BTU/hr')
  })
})

describe('edge cases', () => {
  it('an Air side result without air_side shows no Duty line and does not crash', () => {
    const c1 = { ...(RC_S_RESULT.results.C1 as ComponentResult), air_side: undefined }
    show('C1', RC_S, { ...RC_S_RESULT, results: { ...RC_S_RESULT.results, C1: c1 } })
    expect(screen.getByRole('region', { name: 'Results' })).toBeInTheDocument()
    expect(duty()).toEqual([])
  })

  it('an edit clears the results and the Duty line with them', () => {
    show('C1', RC_S, RC_S_RESULT)
    expect(duty()).toEqual(['Duty: Cooling'])
    act(() => st().rename('C1', 'Renamed'))
    expect(screen.queryByText(/^Duty:/)).toBeNull()
  })

  it('the duty is not one of the result rows', () => {
    show('C1', RC_S, RC_S_RESULT)
    expect(screen.queryByText('Duty', { selector: 'dt' })).toBeNull()
  })
})
