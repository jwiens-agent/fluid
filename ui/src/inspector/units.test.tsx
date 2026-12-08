// P3.2-T4: Inspector input in SI (criteria 1-4): drafts, conversion on commit,
// limits, unit switching and an unchanged document / request.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from './Inspector'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { CalculateButton, runCalculation } from '../results/CalculateButton'
import { drawingFileText } from '../storage/fileio'
import { useFluidStore } from '../store'
import { KW_PER_BTU_HR } from '../units/units'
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
const param = (id: string, f: string): number => {
  const c = st().doc.components.find((x) => x.id === id)
  return (c?.parameters as unknown as Record<string, number>)[f]
}

beforeEach(() => {
  st().resetDocument(AC5_DOC)
  st().setResult(null)
  st().setCalcState({ state: 'idle' })
  usePrefs.setState({ units: 'si' })
})
afterEach(() => {
  usePrefs.setState({ units: DEFAULT_PREFERENCES.units })
  vi.unstubAllGlobals()
})

describe('single edit in SI (criterion 1)', () => {
  it('shows 180 F as 82.2222 under the °C label and stores 176 for 80', () => {
    act(() => st().select('B1'))
    render(<Inspector />)
    const input = screen.getByLabelText('Supply temperature (°C)') as HTMLInputElement
    expect(input.value).toBe('82.2222')
    fireEvent.change(input, { target: { value: '80' } })
    expect(param('B1', 'supply_temp_f')).toBe(180) // a draft until blur
    fireEvent.blur(input)
    expect(param('B1', 'supply_temp_f')).toBe(176)
    expect(input.value).toBe('80')
    expect(drawingFileText()).toContain('"supply_temp_f": 176')
  })

  it('coil: 3 kW stores 3 / KW_PER_BTU_HR and 10 K stores 18', () => {
    act(() => st().select('C1'))
    render(<Inspector />)
    expect((screen.getByLabelText('Load (kW)') as HTMLInputElement).value).toBe('17.5843')
    expect((screen.getByLabelText('Design dT (K)') as HTMLInputElement).value).toBe('11.1111')
    fireEvent.change(screen.getByLabelText('Load (kW)'), { target: { value: '3' } })
    fireEvent.blur(screen.getByLabelText('Load (kW)'))
    fireEvent.change(screen.getByLabelText('Design dT (K)'), { target: { value: '10' } })
    fireEvent.blur(screen.getByLabelText('Design dT (K)'))
    expect(param('C1', 'load_btu_hr')).toBeCloseTo(3 / KW_PER_BTU_HR, 9)
    expect(param('C1', 'dt_f')).toBe(18)
    expect(drawingFileText()).toContain('"dt_f": 18')
  })

  it('one typing session is one undo step', async () => {
    const user = userEvent.setup()
    act(() => st().select('B1'))
    render(<Inspector />)
    const input = screen.getByLabelText('Supply temperature (°C)')
    await user.clear(input)
    await user.type(input, '80')
    await user.tab()
    expect(param('B1', 'supply_temp_f')).toBe(176)
    expect(st().history.past).toHaveLength(1)
    act(() => st().undo())
    expect(param('B1', 'supply_temp_f')).toBe(180)
  })

  it('IP labels and values are unchanged in IP', () => {
    setUnits('ip')
    act(() => st().select('C1'))
    render(<Inspector />)
    expect((screen.getByLabelText('Load (BTU/hr)') as HTMLInputElement).value).toBe('60000')
    expect((screen.getByLabelText('Design dT (F)') as HTMLInputElement).value).toBe('20')
  })
})

describe('multi edit in SI (criterion 1)', () => {
  it('two coils: shared value shown in SI, typed SI stored in IP as one step', () => {
    act(() => st().setSelection(['C1', 'C2']))
    render(<Inspector />)
    expect(screen.getByLabelText('Load (kW)')).toHaveAttribute('placeholder', 'mixed')
    fireEvent.change(screen.getByLabelText('Load (kW)'), { target: { value: '3' } })
    fireEvent.blur(screen.getByLabelText('Load (kW)'))
    fireEvent.change(screen.getByLabelText('Design dT (K)'), { target: { value: '10' } })
    fireEvent.blur(screen.getByLabelText('Design dT (K)'))
    for (const id of ['C1', 'C2']) {
      expect(param(id, 'load_btu_hr')).toBeCloseTo(3 / KW_PER_BTU_HR, 9)
      expect(param(id, 'dt_f')).toBe(18)
    }
    expect(st().history.past).toHaveLength(2)
  })

  it('shows a shared SI value', () => {
    act(() => st().updateParametersMany(['C1', 'C2'], { dt_f: 20 }))
    act(() => st().resetDocument(st().doc))
    act(() => st().setSelection(['C1', 'C2']))
    render(<Inspector />)
    expect((screen.getByLabelText('Design dT (K)') as HTMLInputElement).value).toBe('11.1111')
  })
})

describe('limits (criterion 2)', () => {
  const MSG = 'Must be between 0 and 121.1 °C.'

  it('validateField accepts 0 and 121.1 and refuses outside values in SI', () => {
    expect(validateField('supply_temp_f', '0', 'si')).toEqual({ ok: true, value: 32 })
    const top = validateField('supply_temp_f', '121.1', 'si')
    expect(top.ok).toBe(true)
    for (const t of ['-0.01', '121.12', '130'])
      expect(validateField('supply_temp_f', t, 'si')).toEqual({ ok: false, message: MSG })
    expect(validateField('load_btu_hr', '0', 'si')).toEqual({ ok: false, message: 'Must be greater than 0.' })
    expect(validateField('dt_f', '0', 'si')).toEqual({ ok: false, message: 'Must be greater than 0.' })
    expect(validateField('dt_f', 'abc', 'si')).toEqual({ ok: false, message: 'Enter a number.' })
  })

  it('IP messages are exactly as before', () => {
    expect(validateField('supply_temp_f', '300')).toEqual({
      ok: false,
      message: 'Must be between 32 and 250 F.',
    })
    expect(validateField('supply_temp_f', '250')).toEqual({ ok: true, value: 250 })
  })

  it('the Inspector shows the SI message, does not commit and disables Calculate', () => {
    act(() => st().select('B1'))
    render(
      <>
        <Inspector />
        <CalculateButton />
      </>,
    )
    const input = screen.getByLabelText('Supply temperature (°C)')
    for (const t of ['-0.01', '121.12', '130']) {
      fireEvent.change(input, { target: { value: t } })
      expect(screen.getByRole('alert')).toHaveTextContent(MSG)
      expect(param('B1', 'supply_temp_f')).toBe(180)
      expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
    }
    fireEvent.change(input, { target: { value: '0' } })
    fireEvent.blur(input)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(param('B1', 'supply_temp_f')).toBe(32)
    expect(screen.getByRole('button', { name: /calculate/i })).toBeEnabled()
    fireEvent.change(input, { target: { value: '121.1' } })
    fireEvent.blur(input)
    expect(param('B1', 'supply_temp_f')).toBeCloseTo(249.98, 9)
  })

  it('0 kW and 0 K show "Must be greater than 0."', () => {
    act(() => st().select('C1'))
    render(<Inspector />)
    fireEvent.change(screen.getByLabelText('Load (kW)'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Design dT (K)'), { target: { value: '0' } })
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([
      'Must be greater than 0.',
      'Must be greater than 0.',
    ])
  })
})

describe('switching (criterion 3)', () => {
  it('an invalid SI draft is dropped when switching to IP; Calculate is enabled again', () => {
    act(() => st().select('B1'))
    render(
      <>
        <Inspector />
        <CalculateButton />
      </>,
    )
    fireEvent.change(screen.getByLabelText('Supply temperature (°C)'), { target: { value: '130' } })
    expect(Object.keys(st().invalidFields)).toHaveLength(1)
    setUnits('ip')
    expect((screen.getByLabelText('Supply temperature (F)') as HTMLInputElement).value).toBe('180')
    expect(st().invalidFields).toEqual({})
    expect(screen.getByRole('button', { name: /calculate/i })).toBeEnabled()
  })

  it('IP → SI → IP changes neither doc (same reference) nor history', () => {
    setUnits('ip')
    act(() => st().select('C1'))
    render(<Inspector />)
    const doc = st().doc
    const history = st().history
    setUnits('si')
    expect((screen.getByLabelText('Load (kW)') as HTMLInputElement).value).toBe('17.5843')
    setUnits('ip')
    expect((screen.getByLabelText('Load (BTU/hr)') as HTMLInputElement).value).toBe('60000')
    expect(st().doc).toBe(doc)
    expect(st().history).toBe(history)
  })
})

describe('round trip and request (criterion 4)', () => {
  it('Calculate sends the same body in IP and SI', async () => {
    const bodies: string[] = []
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body))
      return new Response(JSON.stringify(AC5_RESULT), { status: 200 })
    })
    vi.stubGlobal('fetch', f)
    setUnits('ip')
    await runCalculation()
    setUnits('si')
    await runCalculation()
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toBe(bodies[0])
    expect(JSON.parse(bodies[0])).toEqual(AC5_DOC)
  })

  it('after an SI edit the request holds the IP number', async () => {
    act(() => st().select('B1'))
    render(<Inspector />)
    fireEvent.change(screen.getByLabelText('Supply temperature (°C)'), { target: { value: '80' } })
    fireEvent.blur(screen.getByLabelText('Supply temperature (°C)'))
    const bodies: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: unknown, init?: RequestInit) => {
        bodies.push(String(init?.body))
        return new Response(JSON.stringify(AC5_RESULT), { status: 200 })
      }),
    )
    await runCalculation()
    expect(JSON.parse(bodies[0]).components[0].parameters.supply_temp_f).toBe(176)
    setUnits('ip')
    expect((screen.getByLabelText('Supply temperature (F)') as HTMLInputElement).value).toBe('176')
  })
})
