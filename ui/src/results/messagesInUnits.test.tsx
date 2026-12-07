// P3.2-T4 criterion 5: issue messages in the chosen units (Issues panel,
// Inspector Issues list, node title, pipe <title>), `useShownResult`.
import { readFileSync } from 'node:fs'
import { act, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Canvas } from '../canvas/Canvas'
import { Inspector } from '../inspector/Inspector'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, Issue, SystemDescription } from '../model/schema'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { EMPTY_DOC, useFluidStore } from '../store'
import { IssuesPanel } from './IssuesPanel'
import { useShownResult } from './issues'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const AC5_DOC = (() => {
  const r = parseDrawing(read('v2/valid/ac5-parallel-coils.json'))
  if ('message' in r) throw new Error(r.message)
  return r.doc as SystemDescription
})()
const AC5_RESULT = read<CalculationResult>('v2/results/ac5.result.json')

const st = () => useFluidStore.getState()

const mk = (code: string, message: string, object_id: string | null): Issue =>
  ({ code, message, object_id, field: null, related_ids: [] }) as unknown as Issue

const C1_IP =
  'Coil C1: with an inlet of 180.0 F and a dT of 180 F the outlet would be 0.0 F, outside the supported 32 to 250 F range. Lower the dT.'
const C1_SI =
  'Coil C1: with an inlet of 82.2 °C and a dT of 100.0 K the outlet would be -17.8 °C, outside the supported 0.0 to 121.1 °C range. Lower the dT.'
const P3_IP = 'Pipe P3: the solved flow is 3600.000 lb/hr, so it carries no flow.'
const P3_SI = 'Pipe P3: the solved flow is 0.454 kg/s, so it carries no flow.'
const SYS_IP = 'B1: supply temperature must be a number from 32 to 250 F (got 300). Fix it.'
const SYS_SI = 'B1: supply temperature must be a number from 0.0 to 121.1 °C (got 148.9 °C). Fix it.'
const LOAD_IP = 'C2: load must be a number greater than 0 BTU/hr (got -5000). Enter a positive load.'
const LOAD_SI = 'C2: load must be a number greater than 0.00 kW (got -1.47 kW). Enter a positive load.'

const RESULT: CalculationResult = {
  ...AC5_RESULT,
  status: 'invalid',
  errors: [
    mk('temperature_out_of_range', C1_IP, 'C1'),
    mk('zero_flow', P3_IP, 'P3'),
    mk('invalid_parameter', SYS_IP, null),
  ] as CalculationResult['errors'],
  warnings: [mk('series_dt_adjusted', LOAD_IP, 'C2')] as CalculationResult['warnings'],
}

beforeEach(() => {
  st().resetDocument(AC5_DOC)
  st().setResult(RESULT)
  usePrefs.setState({ units: 'si' })
})
afterEach(() => {
  usePrefs.setState({ units: DEFAULT_PREFERENCES.units })
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
})

describe('useShownResult', () => {
  it('returns the store result reference in IP', () => {
    usePrefs.setState({ units: 'ip' })
    const { result } = renderHook(() => useShownResult())
    expect(result.current).toBe(RESULT)
  })

  it('in SI rewrites only the messages and keeps every other reference', () => {
    const { result, rerender } = renderHook(() => useShownResult())
    const shown = result.current!
    expect(shown.errors.map((e) => e.message)).toEqual([C1_SI, P3_SI, SYS_SI])
    expect(shown.warnings[0].message).toBe(LOAD_SI)
    expect(shown.results).toBe(RESULT.results)
    expect(shown.errors[0].code).toBe(RESULT.errors[0].code)
    expect(shown.errors[0].object_id).toBe('C1')
    rerender()
    expect(result.current).toBe(shown)
    expect(RESULT.errors[0].message).toBe(C1_IP)
  })

  it('is null without a result', () => {
    st().setResult(null)
    const { result } = renderHook(() => useShownResult())
    expect(result.current).toBeNull()
  })
})

describe('messages by surface', () => {
  it('Issues panel: SI text in SI, engine text verbatim in IP', () => {
    const { unmount } = render(<IssuesPanel />)
    expect(screen.getByText(SYS_SI)).toBeInTheDocument()
    expect(screen.getByText(C1_SI)).toBeInTheDocument()
    expect(screen.getByText(LOAD_SI)).toBeInTheDocument()
    expect(screen.queryByText(C1_IP)).not.toBeInTheDocument()
    unmount()
    usePrefs.setState({ units: 'ip' })
    render(<IssuesPanel />)
    expect(screen.getByText(SYS_IP)).toBeInTheDocument()
    expect(screen.getByText(C1_IP)).toBeInTheDocument()
  })

  it('Issues panel follows a units change while mounted', () => {
    render(<IssuesPanel />)
    expect(screen.getByText(C1_SI)).toBeInTheDocument()
    act(() => usePrefs.setState({ units: 'ip' }))
    expect(screen.getByText(C1_IP)).toBeInTheDocument()
  })

  it('Inspector Issues list', () => {
    act(() => st().select('C1'))
    render(<Inspector />)
    expect(screen.getByLabelText('Issues')).toHaveTextContent(C1_SI)
  })

  it('node title and pipe <title>', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    expect(screen.getByTestId('node-C1')).toHaveAttribute('title', C1_SI)
    expect(screen.getByTestId('pipe-P3').querySelector('title')?.textContent).toBe(P3_SI)
    act(() => usePrefs.setState({ units: 'ip' }))
    expect(screen.getByTestId('node-C1')).toHaveAttribute('title', C1_IP)
    expect(screen.getByTestId('pipe-P3').querySelector('title')?.textContent).toBe(P3_IP)
  })
})
