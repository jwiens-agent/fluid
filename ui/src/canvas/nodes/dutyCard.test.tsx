// V2.1.1-T7: the "Duty: ..." line of the canvas result cards (R31.4), in both views.
// Vitest has no layout, so the geometry itself is checked in a real browser.
import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../../model/checkDrawing'
import type { CalculationResult, ComponentResult, SystemDescription } from '../../model/schema'
import type { View } from '../../model/views'
import { resetPreferences, usePrefs } from '../../prefs/prefs'
import { useFluidStore } from '../../store'
import { Canvas } from '../Canvas'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const drawing = (n: string): SystemDescription => {
  const r = parseDrawing(read(`v4/valid/${n}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const RC_S = drawing('rc-s')
const RC_S_RESULT = read<CalculationResult>('v4/results/rc-s.result.json')
const AC5 = drawing('ac5-parallel-coils')
const AC5_RESULT = read<CalculationResult>('results/ac5.result.json')

const st = () => useFluidStore.getState()
const pref = usePrefs.getState
async function mount(doc: SystemDescription, result: CalculationResult, view: View) {
  st().resetDocument(doc)
  st().setView(view)
  st().setResult(result)
  render(<Canvas />)
  await screen.findByTestId('pipe-layer')
  await act(async () => {})
}
/** Every duty on the canvas, by object id. */
const duties = () =>
  Object.fromEntries(
    Array.from(document.querySelectorAll<HTMLElement>('.node-duty')).map((e) => [
      e.dataset.testid!.replace('duty-', ''),
      e.textContent,
    ]),
  )
/** The lines of every numeric component card, by object id. */
const cards = () =>
  Object.fromEntries(
    Array.from(document.querySelectorAll<HTMLElement>('.node-result:not(.junction-result)')).map((e) => [
      e.dataset.testid!.replace('result-', ''),
      Array.from(e.children, (l) => l.textContent),
    ]),
  )
const NO_VALUES = { massFlow: false, flow: false, temperature: false }

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
})

describe('duty on the canvas cards', () => {
  it('RC-S Airside view: Cooling on C1, C2, R1, R2 and R3, and on nothing else', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    const cooling = 'Duty: Cooling'
    expect(duties()).toEqual({ C1: cooling, C2: cooling, R1: cooling, R2: cooling, R3: cooling })
  })

  it('RC-S Water view: Cooling on the Air side coils, none on the chiller', async () => {
    await mount(RC_S, RC_S_RESULT, 'water')
    expect(duties()).toEqual({ C1: 'Duty: Cooling', C2: 'Duty: Cooling' })
    expect(screen.getByTestId('result-CH1')).toBeInTheDocument()
  })

  it('AC5 Direct load coils: by the sign of the load, none on the boiler', async () => {
    const doc: SystemDescription = {
      ...AC5,
      components: AC5.components.map((c) =>
        c.id === 'C2' && c.type === 'coil' && c.parameters.coil_type === 'direct_load'
          ? { ...c, parameters: { ...c.parameters, load_btu_hr: 40000 } }
          : c,
      ),
    }
    await mount(doc, AC5_RESULT, 'water')
    expect(duties()).toEqual({ C1: 'Duty: Heating', C2: 'Duty: Cooling', C3: 'Duty: Heating' })
  })

  it('a dimmed Direct load coil in the Airside view has no card and no duty', async () => {
    const doc: SystemDescription = {
      ...RC_S,
      components: RC_S.components.map((c) =>
        c.id === 'C1' && c.type === 'coil'
          ? { ...c, parameters: { coil_type: 'direct_load', load_btu_hr: 36000, dt_f: 10 } }
          : c,
      ),
    }
    await mount(doc, RC_S_RESULT, 'airside')
    expect(screen.queryByTestId('duty-C1')).toBeNull()
    expect(screen.getByTestId('duty-C2')).toBeInTheDocument()
  })

  it('rooms by the sign of their load, and None on a zero-duty Air side coil', async () => {
    const c1 = RC_S_RESULT.results.C1 as ComponentResult
    const air = c1.air_side!
    const off: ComponentResult = { ...c1, air_side: { ...air, leaving_air_temp_f: air.entering_air_temp_f } }
    const load: Record<string, number> = { R1: -20000, R2: 0 }
    const doc: SystemDescription = {
      ...RC_S,
      rooms: RC_S.rooms.map((r) =>
        r.id in load ? { ...r, parameters: { ...r.parameters, load_btu_hr: load[r.id] } } : r,
      ),
    }
    await mount(doc, { ...RC_S_RESULT, results: { ...RC_S_RESULT.results, C1: off } }, 'airside')
    expect(duties()).toMatchObject({
      C1: 'Duty: None',
      R1: 'Duty: Heating',
      R2: 'Duty: None',
      R3: 'Duty: Cooling',
    })
  })
})

describe('the duty shows and hides with its card', () => {
  it('Show results off and on', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    act(() => pref().setPref('showResults', false))
    expect(duties()).toEqual({})
    act(() => pref().setPref('showResults', true))
    expect(Object.keys(duties())).toHaveLength(5)
  })

  // L87 (V2.1.1-T15): the duty has its own checkbox (R16.3), so all four must be off.
  it('every card value and Duty unticked: no card, no duty', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    act(() => {
      pref().setPref('cardValues', NO_VALUES)
      pref().setPref('showDuty', false)
    })
    expect(duties()).toEqual({})
    expect(cards()).toEqual({})
  })

  it('Duty off: no duty, and the numeric cards are unchanged', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    const before = cards()
    expect(before.R1).toHaveLength(3)
    act(() => pref().setPref('showDuty', false))
    expect(duties()).toEqual({})
    expect(cards()).toEqual(before)
    act(() => pref().setPref('showDuty', true))
    expect(Object.keys(duties())).toHaveLength(5)
  })

  it('Duty alone: Cooling, Heating and None, no numeric box, and nothing on other objects', async () => {
    pref().setPref('cardValues', NO_VALUES)
    const load: Record<string, number> = { R1: -20000, R2: 0 }
    const doc: SystemDescription = {
      ...RC_S,
      rooms: RC_S.rooms.map((r) =>
        r.id in load ? { ...r, parameters: { ...r.parameters, load_btu_hr: load[r.id] } } : r,
      ),
    }
    await mount(doc, RC_S_RESULT, 'airside')
    expect(duties()).toEqual({
      C1: 'Duty: Cooling',
      C2: 'Duty: Cooling',
      R1: 'Duty: Heating',
      R2: 'Duty: None',
      R3: 'Duty: Cooling',
    })
    expect(cards()).toEqual({})
    expect(document.body.textContent!.match(/Duty/g)).toHaveLength(5)
  })

  it('Duty alone in the Water view: the coils only, not the chiller', async () => {
    pref().setPref('cardValues', NO_VALUES)
    await mount(RC_S, RC_S_RESULT, 'water')
    expect(duties()).toEqual({ C1: 'Duty: Cooling', C2: 'Duty: Cooling' })
    expect(document.body.textContent!.match(/Duty/g)).toHaveLength(2)
  })

  it('Duty alone on a dimmed Direct load coil in the Airside view: nothing', async () => {
    pref().setPref('cardValues', NO_VALUES)
    const doc: SystemDescription = {
      ...RC_S,
      components: RC_S.components.map((c) =>
        c.id === 'C1' && c.type === 'coil'
          ? { ...c, parameters: { coil_type: 'direct_load', load_btu_hr: 36000, dt_f: 10 } }
          : c,
      ),
    }
    await mount(doc, RC_S_RESULT, 'airside')
    expect(Object.keys(duties()).sort()).toEqual(['C2', 'R1', 'R2', 'R3'])
  })

  it('Duty alone without a current result: nothing', async () => {
    pref().setPref('cardValues', NO_VALUES)
    await mount(RC_S, RC_S_RESULT, 'airside')
    expect(Object.keys(duties())).toHaveLength(5)
    act(() => st().updateParameters('R1', { load_btu_hr: 1000 }))
    expect(st().result).toBeNull()
    expect(duties()).toEqual({})
  })

  it.each([
    ['Duty alone', NO_VALUES, true],
    ['Temperature without Duty', { ...NO_VALUES, temperature: true }, false],
  ])('Show results off and on restores %s, the result and the preference', async (_, cardValues, showDuty) => {
    pref().setPref('cardValues', cardValues)
    pref().setPref('showDuty', showDuty)
    await mount(RC_S, RC_S_RESULT, 'airside')
    const before = { duties: duties(), cards: cards() }
    act(() => pref().setPref('showResults', false))
    expect({ duties: duties(), cards: cards() }).toEqual({ duties: {}, cards: {} })
    expect(st().result).toBe(RC_S_RESULT)
    expect(pref().showDuty).toBe(showDuty)
    act(() => pref().setPref('showResults', true))
    expect({ duties: duties(), cards: cards() }).toEqual(before)
  })

  it('an edit that clears the results', async () => {
    await mount(AC5, AC5_RESULT, 'water')
    expect(Object.keys(duties())).toHaveLength(3)
    act(() => st().updateParameters('C1', { load_btu_hr: 70000 }))
    expect(st().result).toBeNull()
    expect(duties()).toEqual({})
  })
})

// L87 (V2.1.1-T15): replaces the visible-line case and the CSS-text test. Vitest has no layout, so this checks
// what the stylesheet works from; the geometry is measured in a real browser (docs/tasks/t_9256c371/browser).
describe('position follows the visible lines', () => {
  it.each([
    ['three', { massFlow: true, flow: true, temperature: true }, 3],
    ['two', { massFlow: false, flow: true, temperature: true }, 2],
    ['one', { massFlow: false, flow: true, temperature: false }, 1],
  ])('%s numeric lines: directly after a numeric box with that many lines', async (_, cardValues, n) => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    act(() => pref().setPref('cardValues', cardValues))
    expect(Object.keys(duties())).toHaveLength(5)
    for (const id of Object.keys(duties())) {
      const duty = screen.getByTestId(`duty-${id}`)
      expect(duty.previousElementSibling).toBe(screen.getByTestId(`result-${id}`))
      expect(duty.previousElementSibling!.children).toHaveLength(n)
      expect(duty.style.getPropertyValue('--card-lines')).toBe(String(n))
    }
  })

  it('zero numeric lines: no numeric box before it, not even an empty one', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    act(() => pref().setPref('cardValues', NO_VALUES))
    const duty = screen.getByTestId('duty-R1')
    expect(duty.previousElementSibling).toBe(screen.getByTestId('node-R1'))
    expect(duty.style.getPropertyValue('--card-lines')).toBe('0')
  })
})
