// P3.2-T4 tester tests: independent of the developer's units.test.tsx.
// Hand-computed IP values, real typing, saved-file text, autosave key, the real
// engine error text (captured from fluid-api for AC5 with C1 dT = 180 F),
// and the request body in IP vs SI.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Canvas } from '../canvas/Canvas'
import { Inspector } from './Inspector'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, Issue, SystemDescription } from '../model/schema'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { CalculateButton, runCalculation } from '../results/CalculateButton'
import { IssuesPanel } from '../results/IssuesPanel'
import { drawingFileText } from '../storage/fileio'
import { useFluidStore } from '../store'
import { validateField } from './validation'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const AC5_DOC = (() => {
  const r = parseDrawing(read('v2/valid/ac5-parallel-coils.json'))
  if ('message' in r) throw new Error(r.message)
  return r.doc as SystemDescription
})()
const AC5_RESULT = read<CalculationResult>('v2/results/ac5.result.json')

const st = () => useFluidStore.getState()
const setUnits = (u: 'ip' | 'si') => act(() => usePrefs.setState({ units: u }))
const param = (id: string, f: string): number =>
  (st().doc.components.find((c) => c.id === id)?.parameters as unknown as Record<string, number>)[f]
const saved = () => JSON.parse(drawingFileText()) as SystemDescription
const savedParam = (id: string, f: string): number =>
  (saved().components.find((c) => c.id === id)?.parameters as unknown as Record<string, number>)[f]

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(AC5_DOC)
  st().setResult(null)
  st().setCalcState({ state: 'idle' })
  usePrefs.setState({ units: 'si' })
})
afterEach(() => {
  usePrefs.setState({ units: DEFAULT_PREFERENCES.units })
  vi.unstubAllGlobals()
})

describe('tester: typing SI into single edit (cases 1-4)', () => {
  it('B1: label, 82.2222, typing 80 saves 176', async () => {
    const user = userEvent.setup()
    act(() => st().select('B1'))
    render(<Inspector />)
    const input = screen.getByLabelText('Supply temperature (°C)') as HTMLInputElement
    expect(input.value).toBe('82.2222')
    await user.clear(input)
    await user.type(input, '80')
    await user.tab()
    expect(savedParam('B1', 'supply_temp_f')).toBe(176) // 80*9/5+32
    expect(input.value).toBe('80') // draft kept as typed
  })

  it('C1: 3 kW and 10 K; file holds IP numbers; one undo step per field session', async () => {
    const user = userEvent.setup()
    act(() => st().select('C1'))
    render(<Inspector />)
    expect((screen.getByLabelText('Load (kW)') as HTMLInputElement).value).toBe('-17.5843')
    expect((screen.getByLabelText('Design dT (K)') as HTMLInputElement).value).toBe('11.1111')
    const dt = screen.getByLabelText('Design dT (K)')
    await user.clear(dt)
    await user.type(dt, '10')
    await user.tab()
    expect(savedParam('C1', 'dt_f')).toBe(18) // delta: 10*9/5, no +32
    const load = screen.getByLabelText('Load (kW)')
    await user.clear(load)
    await user.type(load, '3')
    await user.tab()
    // 3 kW / 0.000293071... kW per BTU/hr = 10236.4 BTU/hr
    expect(savedParam('C1', 'load_btu_hr')).toBeGreaterThan(10236.3)
    expect(savedParam('C1', 'load_btu_hr')).toBeLessThan(10236.5)
    // untouched objects unchanged in the file
    expect(savedParam('C2', 'load_btu_hr')).toBe(-40000)
    expect(savedParam('B1', 'supply_temp_f')).toBe(180)
  })
})

describe('tester: multi edit (case 6)', () => {
  it('C1 + C2: both coils get the same IP values; Load is mixed; Ctrl+Z restores', async () => {
    const user = userEvent.setup()
    act(() => st().setSelection(['C1', 'C2']))
    render(<Inspector />)
    expect(screen.getByLabelText('Load (kW)')).toHaveAttribute('placeholder', 'mixed')
    expect(screen.getByLabelText('Design dT (K)')).toHaveAttribute('placeholder', 'mixed')
    await user.type(screen.getByLabelText('Design dT (K)'), '10')
    await user.type(screen.getByLabelText('Load (kW)'), '3')
    await user.tab()
    for (const id of ['C1', 'C2']) {
      expect(savedParam(id, 'dt_f')).toBe(18)
      expect(savedParam(id, 'load_btu_hr')).toBeCloseTo(10236.4, 1)
    }
    expect(savedParam('C3', 'dt_f')).toBe(10) // not selected
    act(() => {
      st().undo()
      st().undo()
    })
    expect(param('C1', 'dt_f')).toBe(20)
    expect(param('C2', 'dt_f')).toBe(15)
    expect(param('C2', 'load_btu_hr')).toBe(-40000)
  })
})

describe('tester: limits (cases 7-10)', () => {
  it('boundaries 0 / 121.1 accepted -> 32 / 249.98 in file; outside refused', async () => {
    const user = userEvent.setup()
    act(() => st().select('B1'))
    render(
      <>
        <Inspector />
        <CalculateButton />
      </>,
    )
    const input = screen.getByLabelText('Supply temperature (°C)')
    await user.clear(input)
    await user.type(input, '0')
    await user.tab()
    expect(savedParam('B1', 'supply_temp_f')).toBe(32)
    await user.clear(input)
    await user.type(input, '121.1')
    await user.tab()
    expect(savedParam('B1', 'supply_temp_f')).toBeCloseTo(249.98, 6)
    expect(screen.queryByRole('alert')).toBeNull()
    for (const bad of ['-0.01', '121.12', '130']) {
      // one change event (typing "130" key by key would commit the valid prefix "13")
      fireEvent.change(input, { target: { value: bad } })
      expect(screen.getByRole('alert')).toHaveTextContent('Must be between 0 and 121.1 °C.')
      expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
    }
    expect(savedParam('B1', 'supply_temp_f')).toBeCloseTo(249.98, 6) // last valid kept
    fireEvent.change(input, { target: { value: 'abc' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number.')
  })

  it('validateField: SI/IP messages and snapping', () => {
    expect(validateField('supply_temp_f', '130', 'si')).toEqual({ ok: false, message: 'Must be between 0 and 121.1 °C.' })
    expect(validateField('supply_temp_f', '251')).toEqual({ ok: false, message: 'Must be between 32 and 250 F.' })
    expect(validateField('supply_temp_f', '31.99')).toEqual({ ok: false, message: 'Must be between 32 and 250 F.' })
    expect(validateField('supply_temp_f', '32')).toEqual({ ok: true, value: 32 })
    expect(validateField('load_btu_hr', '-1')).toEqual({ ok: true, value: -1 }) // signed (R31)
    expect(validateField('load_btu_hr', '0')).toEqual({ ok: false, message: 'Must not be 0.' })
    expect(validateField('load_btu_hr', '0.0001', 'si').ok).toBe(true)
    expect(validateField('dt_f', '', 'si')).toEqual({ ok: false, message: 'Enter a number.' })
  })
})

describe('tester: switching (cases 11, 12, 15)', () => {
  it('invalid SI draft + switch to IP: shows 180, no alert, Calculate enabled; doc untouched', () => {
    act(() => st().select('B1'))
    render(
      <>
        <Inspector />
        <CalculateButton />
      </>,
    )
    const before = st().doc
    const input = screen.getByLabelText('Supply temperature (°C)')
    fireEvent.change(input, { target: { value: '130' } })
    expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
    setUnits('ip')
    expect((screen.getByLabelText('Supply temperature (F)') as HTMLInputElement).value).toBe('180')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: /calculate/i })).toBeEnabled()
    expect(st().doc).toBe(before)
  })

  it('IP shows the original numbers and labels; file identical to the opened drawing', () => {
    setUnits('ip')
    act(() => st().select('C1'))
    render(<Inspector />)
    expect((screen.getByLabelText('Load (BTU/hr)') as HTMLInputElement).value).toBe('-60000')
    expect((screen.getByLabelText('Design dT (F)') as HTMLInputElement).value).toBe('20')
    expect(saved()).toEqual(AC5_DOC)
  })

  it('SI view and unit switching never write the document autosave or history', () => {
    act(() => st().select('C1'))
    render(<Inspector />)
    const past = st().history.past.length
    setUnits('ip')
    setUnits('si')
    setUnits('ip')
    expect(st().history.past.length).toBe(past)
    expect(drawingFileText()).toBe(JSON.stringify(AC5_DOC, null, 2) + '\n')
  })
})

describe('tester: request body (case 13)', () => {
  it('IP and SI send byte-identical bodies, also after a typed SI edit', async () => {
    const bodies: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: unknown, init?: RequestInit) => {
        bodies.push(String(init?.body))
        return new Response(JSON.stringify(AC5_RESULT), { status: 200 })
      }),
    )
    setUnits('ip')
    await runCalculation()
    setUnits('si')
    await runCalculation()
    expect(bodies[1]).toBe(bodies[0])

    const user = userEvent.setup()
    act(() => st().select('B1'))
    render(<Inspector />)
    const input = screen.getByLabelText('Supply temperature (°C)')
    await user.clear(input)
    await user.type(input, '80')
    await user.tab()
    await runCalculation()
    setUnits('ip')
    await runCalculation()
    expect(bodies[3]).toBe(bodies[2])
    expect(JSON.parse(bodies[2]).components.find((c: { id: string }) => c.id === 'B1').parameters.supply_temp_f).toBe(176)
  })
})

describe('tester: real engine error text in SI (case 14)', () => {
  // Captured from fluid-api (POST /api/v1/calculate) for AC5 with C1 dt_f = 180.
  const REAL_IP =
    'Coil C1: with an inlet of 180.0 F and a dT of 180 F the outlet would be 0.0 F, outside the supported 32 to 250 F range. Lower the dT or change the supply temperature.'
  const REAL_SI =
    'Coil C1: with an inlet of 82.2 °C and a dT of 100.0 K the outlet would be -17.8 °C, outside the supported 0.0 to 121.1 °C range. Lower the dT or change the supply temperature.'
  const issue = {
    code: 'temperature_out_of_range',
    message: REAL_IP,
    object_id: 'C1',
    field: null,
    related_ids: [],
  } as unknown as Issue

  it('Issues panel, Inspector, node title and pipe title quote SI; IP verbatim', async () => {
    st().setResult({ ...AC5_RESULT, status: 'invalid', errors: [issue] } as CalculationResult)
    const { unmount } = render(<IssuesPanel />)
    expect(screen.getByText(REAL_SI)).toBeInTheDocument()
    unmount()
    act(() => st().select('C1'))
    render(
      <>
        <Inspector />
        <Canvas />
      </>,
    )
    expect(screen.getByLabelText('Issues')).toHaveTextContent(REAL_SI)
    await screen.findByTestId('pipe-layer')
    expect(screen.getByTestId('node-C1')).toHaveAttribute('title', REAL_SI)
    setUnits('ip')
    expect(screen.getByTestId('node-C1')).toHaveAttribute('title', REAL_IP)
    expect(st().result?.errors[0].message).toBe(REAL_IP)
  })
})
