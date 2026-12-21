// V2.1.1-T7 tester, round 2: canvas cards against live engine results (TEST_HANDOFF cases 7, 10, 13, 14),
// and criterion 3 on the canvas: the duty is added beside the card without changing its lines.
import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../../model/schema'
import type { View } from '../../model/views'
import { resetPreferences, usePrefs } from '../../prefs/prefs'
import { useFluidStore } from '../../store'
import { Canvas } from '../Canvas'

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
const R2_ZERO: SystemDescription = {
  ...RC_S,
  rooms: RC_S.rooms.map((r) =>
    r.id === 'R2' ? { ...r, parameters: { ...r.parameters, airflow_mode: 'user', airflow_cfm: 600, load_btu_hr: 0 } } : r,
  ),
}

const st = () => useFluidStore.getState()
async function mount(doc: SystemDescription, result: CalculationResult, view: View) {
  st().resetDocument(doc)
  st().setView(view)
  st().setResult(result)
  render(<Canvas />)
  await screen.findByTestId('pipe-layer')
  await act(async () => {})
}
const duty = (id: string) => screen.queryByTestId(`duty-${id}`)?.textContent ?? null
const cardText = () =>
  Array.from(document.querySelectorAll('.node-result'), (e) => `${(e as HTMLElement).dataset.testid}:${e.textContent}`)

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
})

describe('canvas duty from live engine results', () => {
  it.each(['C1', 'R1'])('case 10: RC-R2 %s card says Heating', async (id) => {
    await mount(drawing('rc-r2'), LIVE.rcR2, 'airside')
    expect(duty(id)).toBe('Duty: Heating')
  })

  it('a zero-load room card says None while the coil stays Cooling', async () => {
    await mount(R2_ZERO, LIVE.rcSR2Zero, 'airside')
    expect([duty('R2'), duty('C1')]).toEqual(['Duty: None', 'Duty: Cooling'])
  })
})

describe('criterion 3 on the canvas', () => {
  it.each<View>(['airside', 'water'])('%s view: the duty is not part of any card line', async (view) => {
    await mount(RC_S, RC_S_RESULT, view)
    const cards = cardText()
    expect(cards.length).toBeGreaterThan(0)
    expect(cards.join()).not.toContain('Duty')
    // Every duty belongs to an object that has a card.
    for (const e of Array.from(document.querySelectorAll<HTMLElement>('.node-duty'))) {
      expect(screen.getByTestId(e.dataset.testid!.replace('duty-', 'result-'))).toBeInTheDocument()
    }
  })

  it('case 14: editing a room load removes every card and duty', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    expect(document.querySelectorAll('.node-duty')).toHaveLength(5)
    act(() => st().updateParameters('R1', { load_btu_hr: 1000 }))
    expect(st().result).toBeNull()
    expect(document.querySelectorAll('.node-duty, .node-result')).toHaveLength(0)
  })

  it('case 13: unticking one card value keeps the duty, one line higher', async () => {
    await mount(RC_S, RC_S_RESULT, 'airside')
    const lines = () => Number(screen.getByTestId('duty-C1').style.getPropertyValue('--card-lines'))
    const before = lines()
    act(() => usePrefs.getState().setPref('cardValues', { massFlow: false, flow: true, temperature: true }))
    expect(lines()).toBe(before - 1)
    expect(duty('C1')).toBe('Duty: Cooling')
  })
})
