// V2.1-T11: the room Inspector (60.3): fields, units, Enter/blur (48.7), multi-edit.
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from './Inspector'
import { CalculateButton } from '../results/CalculateButton'
import { useFluidStore } from '../store'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { loadExample, roomOf } from './testDocs'

// Windows runners are slow: 30 s per test.
vi.setConfig({ testTimeout: 30_000 })

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const rcS = loadExample('rc-s')

function Harness() {
  return (
    <>
      <div data-testid="canvas">canvas</div>
      <Inspector />
      <CalculateButton />
    </>
  )
}

function show(ids: string[], view: 'water' | 'airside' = 'airside') {
  act(() => {
    st().setView(view)
    st().setSelection(ids)
  })
}

beforeEach(() => {
  st().resetDocument(structuredClone(rcS))
  st().setResult(null)
  usePrefs.setState({ units: 'ip' })
})
afterEach(() => usePrefs.setState({ units: DEFAULT_PREFERENCES.units }))

describe('room fields', () => {
  it('shows Name, Mode, Sensible load, Room setpoint and Airflow mode', () => {
    show(['R1'])
    render(<Harness />)
    expect(screen.getByTestId('inspector-id')).toHaveTextContent('R1')
    expect(screen.getByLabelText('Name')).toHaveValue('Office')
    expect(screen.getByLabelText('Mode')).toHaveValue('cooling')
    expect(screen.getByLabelText('Sensible load (BTU/hr)')).toHaveValue('24000')
    expect(screen.getByLabelText('Room setpoint (F)')).toHaveValue('75')
    expect(screen.getByLabelText('Airflow mode')).toHaveValue('calculated')
    expect(screen.queryByLabelText(/^Airflow \(/)).toBeNull()
  })

  it('shows kW and °C in SI', () => {
    usePrefs.setState({ units: 'si' })
    show(['R1'])
    render(<Harness />)
    expect(screen.getByLabelText('Sensible load (kW)')).toBeInTheDocument()
    expect(screen.getByLabelText('Room setpoint (°C)')).toHaveValue('23.8889')
  })

  it('the mode select is one undo step and undo restores', async () => {
    show(['R1'])
    render(<Harness />)
    const before = structuredClone(st().doc)
    await userEvent.setup().selectOptions(screen.getByLabelText('Mode'), 'heating')
    expect(roomOf(st().doc, 'R1').parameters.mode).toBe('heating')
    expect(past()).toBe(1)
    act(() => st().undo())
    expect(st().doc).toEqual(before)
  })

  it('20 °C as a room setpoint stores 68', async () => {
    usePrefs.setState({ units: 'si' })
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    const f = screen.getByLabelText('Room setpoint (°C)')
    await user.clear(f)
    await user.type(f, '20')
    await user.keyboard('{Enter}')
    expect(roomOf(st().doc, 'R1').parameters.setpoint_f).toBeCloseTo(68, 9)
  })

  it('the SI message names the inward-rounded limits', async () => {
    usePrefs.setState({ units: 'si' })
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    const f = screen.getByLabelText('Room setpoint (°C)')
    await user.clear(f)
    await user.type(f, '160')
    await user.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Must be between -73.1 and 150 °C.')
    expect(past()).toBe(0)
  })
})

describe('AC6: a room field follows Enter or blur', () => {
  const load = () => screen.getByLabelText('Sensible load (BTU/hr)') as HTMLInputElement

  it('typing key by key stores nothing until Enter, then one step', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    const doc = st().doc
    await user.clear(load())
    for (const k of ['3', '0', '0', '0', '0']) {
      await user.keyboard(k)
      expect(st().doc).toBe(doc)
    }
    expect(past()).toBe(0)
    await user.keyboard('{Enter}')
    expect(roomOf(st().doc, 'R1').parameters.load_btu_hr).toBe(30000)
    expect(past()).toBe(1)
  })

  it('blur commits one step', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.clear(load())
    await user.type(load(), '31000')
    expect(past()).toBe(0)
    await user.click(screen.getByTestId('canvas'))
    expect(roomOf(st().doc, 'R1').parameters.load_btu_hr).toBe(31000)
    expect(past()).toBe(1)
  })

  it('Esc reverts the draft', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.clear(load())
    await user.type(load(), '31000')
    await user.keyboard('{Escape}')
    expect(load().value).toBe('24000')
    await user.click(screen.getByTestId('canvas'))
    expect(past()).toBe(0)
  })

  it('an invalid draft is not stored, shows its message and keeps Calculate disabled', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.clear(load())
    await user.type(load(), '-1')
    await user.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Must be greater than 0.')
    expect(roomOf(st().doc, 'R1').parameters.load_btu_hr).toBe(24000)
    expect(past()).toBe(0)
    expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
  })
})

describe('AC7: two rooms edit together', () => {
  it('shows the rooms view, mixed values empty, and one edit sets both as one step', async () => {
    show(['R1', 'R2'])
    render(<Harness />)
    expect(screen.getByTestId('inspector-multi')).toHaveTextContent('2 rooms selected')
    expect(screen.getByLabelText('Mode')).toHaveValue('cooling')
    const load = screen.getByLabelText('Sensible load (BTU/hr)') as HTMLInputElement
    expect(load.value).toBe('')
    expect(load.placeholder).toBe('mixed')
    const user = userEvent.setup()
    await user.type(load, '15000')
    expect(past()).toBe(0)
    await user.keyboard('{Enter}')
    expect(roomOf(st().doc, 'R1').parameters.load_btu_hr).toBe(15000)
    expect(roomOf(st().doc, 'R2').parameters.load_btu_hr).toBe(15000)
    expect(past()).toBe(1)
    act(() => st().undo())
    expect(roomOf(st().doc, 'R1').parameters.load_btu_hr).toBe(24000)
    expect(roomOf(st().doc, 'R2').parameters.load_btu_hr).toBe(12000)
  })

  it('the setpoint and mode edit both rooms', async () => {
    show(['R1', 'R2'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Mode'), 'heating')
    expect(roomOf(st().doc, 'R1').parameters.mode).toBe('heating')
    expect(roomOf(st().doc, 'R2').parameters.mode).toBe('heating')
    const sp = screen.getByLabelText('Room setpoint (F)')
    await user.type(sp, '70')
    await user.keyboard('{Enter}')
    expect(roomOf(st().doc, 'R1').parameters.setpoint_f).toBe(70)
    expect(roomOf(st().doc, 'R2').parameters.setpoint_f).toBe(70)
  })
})
