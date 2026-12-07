// P3.2-T7 acceptance criteria 2-3: card values, decimals and units on the canvas and in the Inspector.
import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { Canvas } from '../canvas/Canvas'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { resetPreferences, usePrefs } from '../prefs/prefs'
import { useFluidStore } from '../store'
import { ObjectResults } from './ObjectResults'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const r = parseDrawing(read('v2/valid/ac5-parallel-coils.json'))
if ('message' in r) throw new Error(r.message)
const AC5: SystemDescription = r.doc
const AC5_RESULT = read<CalculationResult>('v2/results/ac5.result.json')
const st = () => useFluidStore.getState()
const pref = usePrefs.getState

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
  st().resetDocument(AC5)
  st().setResult(AC5_RESULT)
})

const cards = () => Array.from(document.querySelectorAll('.node-result'))
const labels = () => Array.from(document.querySelectorAll('text.pipe-label'))
const allText = (els: Element[]) => els.map((e) => e.textContent ?? '').join('|')
async function mount() {
  render(<Canvas />)
  await screen.findByTestId('pipe-layer')
}

describe('card values on the canvas', () => {
  it('defaults show all three values', async () => {
    await mount()
    expect(cards().length).toBeGreaterThan(0)
    expect(labels().length).toBeGreaterThan(0)
    expect(screen.getByTestId('result-C1').textContent).toBe('2,995 lb/hr6.16 GPM180.0 → 160.0 F')
    expect(allText(labels())).toContain('GPM')
  })

  it('unticking Flow removes every GPM line and label part', async () => {
    await mount()
    act(() => pref().setPref('cardValues', { massFlow: true, flow: false, temperature: true }))
    expect(cards().length).toBeGreaterThan(0)
    expect(allText(cards())).not.toContain('GPM')
    expect(allText(labels())).not.toContain('GPM')
    expect(allText(cards())).toContain('lb/hr')
    expect(allText(labels())).toContain('lb/hr')
    expect(screen.getByTestId('result-C1').textContent).toBe('2,995 lb/hr180.0 → 160.0 F')
  })

  it('unticking all three removes every card and label', async () => {
    await mount()
    act(() => pref().setPref('cardValues', { massFlow: false, flow: false, temperature: false }))
    expect(cards()).toHaveLength(0)
    expect(labels()).toHaveLength(0)
    // The arrows and the drawing stay.
    expect(document.querySelectorAll('.pipe-arrow').length).toBeGreaterThan(0)
  })

  it('a junction has no card when only Flow is shown', async () => {
    await mount()
    act(() => pref().setPref('cardValues', { massFlow: false, flow: true, temperature: false }))
    expect(screen.queryByTestId('result-J1')).toBeNull()
    expect(screen.getByTestId('result-C1').textContent).toBe('6.16 GPM')
  })

  it('decimals 3 shows 3 decimals on every value', async () => {
    await mount()
    act(() => pref().setPref('decimals', 3))
    expect(screen.getByTestId('result-C1').textContent).toBe('2,994.925 lb/hr6.163 GPM180.000 → 160.000 F')
    expect(screen.getByTestId('result-J2').textContent).toBe('8,151.102 lb/hr164.694 F')
    expect(allText(labels())).toContain('2,994.925 lb/hr · 6.163 GPM · 180.000 F')
  })

  it('SI shows kg/s, L/s and °C everywhere and no IP units', async () => {
    await mount()
    act(() => pref().setPref('units', 'si'))
    expect(screen.getByTestId('result-C1').textContent).toBe('0.377 kg/s0.389 L/s82.2 → 71.1 °C')
    const text = allText(cards()) + allText(labels())
    expect(text).toContain('kg/s')
    expect(text).toContain('L/s')
    expect(text).toContain('°C')
    expect(text).not.toMatch(/lb\/hr|GPM| F\b/)
  })

  it('Show results off still hides everything', async () => {
    await mount()
    act(() => pref().setPref('showResults', false))
    expect(cards()).toHaveLength(0)
    expect(labels()).toHaveLength(0)
  })
})

describe('Inspector Results', () => {
  const rows = () =>
    Array.from(document.querySelectorAll('.object-results-row')).map((row) => [
      row.querySelector('dt')?.textContent,
      row.querySelector('dd')?.textContent,
    ])

  it('shows all five rows of a coil whatever the card values are', () => {
    render(<ObjectResults id="C1" />)
    const names = rows().map((x) => x[0])
    expect(names).toEqual(['Mass flow', 'Flow', 'Inlet temperature', 'Outlet temperature', 'Load'])
    expect(rows()[0][1]).toBe('2,995 lb/hr')
  })

  it('keeps all rows with every card value off, and applies decimals and units', () => {
    act(() => pref().setPref('cardValues', { massFlow: false, flow: false, temperature: false }))
    act(() => pref().setPref('decimals', 3))
    const { unmount } = render(<ObjectResults id="C1" />)
    expect(rows()).toEqual([
      ['Mass flow', '2,994.925 lb/hr'],
      ['Flow', '6.163 GPM'],
      ['Inlet temperature', '180.000 F'],
      ['Outlet temperature', '160.000 F'],
      ['Load', '60,000.000 BTU/hr'],
    ])
    unmount()
    act(() => pref().setPref('units', 'si'))
    render(<ObjectResults id="C1" />)
    expect(rows()).toEqual([
      ['Mass flow', '0.377 kg/s'],
      ['Flow', '0.389 L/s'],
      ['Inlet temperature', '82.222 °C'],
      ['Outlet temperature', '71.111 °C'],
      ['Load', '17.584 kW'],
    ])
  })
})

describe('no drawing effect', () => {
  it('changing card values, decimals and units keeps doc, history and result references', async () => {
    await mount()
    const { doc, history, result } = st()
    act(() => {
      pref().setPref('cardValues', { massFlow: false, flow: true, temperature: false })
      pref().setPref('decimals', 2)
      pref().setPref('units', 'si')
      pref().setPref('units', 'ip')
    })
    expect(st().doc).toBe(doc)
    expect(st().history).toBe(history)
    expect(st().result).toBe(result)
    expect(window.localStorage.getItem('fluid.drawing.v2')).toBeNull()
  })
})
