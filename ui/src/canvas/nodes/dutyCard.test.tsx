// V2.1.1-T7: the "Duty: ..." line of the canvas result cards (R31.4), in both views.
// Vitest has no layout, so the position is checked by its CSS declaration here and in a real browser by hand.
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

  it('every card value unticked: no card, no duty', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    act(() => pref().setPref('cardValues', { massFlow: false, flow: false, temperature: false }))
    expect(duties()).toEqual({})
  })

  it('an edit that clears the results', async () => {
    await mount(AC5, AC5_RESULT, 'water')
    expect(Object.keys(duties())).toHaveLength(3)
    act(() => st().updateParameters('C1', { load_btu_hr: 70000 }))
    expect(st().result).toBeNull()
    expect(duties()).toEqual({})
  })
})

describe('position and size', () => {
  it('sits below as many lines as the card shows', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    const lines = () => screen.getByTestId('duty-R1').style.getPropertyValue('--card-lines')
    expect(lines()).toBe('3')
    act(() => pref().setPref('cardValues', { massFlow: false, flow: true, temperature: false }))
    expect(lines()).toBe('1')
  })

  it('shares the card box (font size, origin) and moves down inside the zoom scale', () => {
    const css = readFileSync(`${process.cwd()}/src/canvas/canvas.css`, 'utf8').replace(/\r\n/g, '\n')
    expect(css).toMatch(
      /\.node-duty,\n\.node-result \{[^}]*transform-origin: 50% 0;[^}]*font-size: var\(--result-font, 10pt\);/,
    )
    expect(css).toContain(
      '\n.node-duty {\n  transform: translateX(-50%) scale(var(--result-scale, 1)) translateY(calc(var(--card-lines) * 1.2em + 2px));\n}',
    )
  })
})
