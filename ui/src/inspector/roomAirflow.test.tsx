// V2.1-T11: room Airflow mode and Airflow (67.5, acceptance 10).
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from './Inspector'
import { CalculateButton } from '../results/CalculateButton'
import { useFluidStore } from '../store'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { L_S_PER_CFM } from '../units/units'
import { setRoomAirflow, setRoomAirflowMode } from '../model/ops'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { loadExample, roomOf } from './testDocs'

// Windows runners are slow: 30 s per test.
vi.setConfig({ testTimeout: 30_000 })

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const rcS = loadExample('rc-s')
const params = (id = 'R1') => roomOf(st().doc, id).parameters
const HINT = "At the room's supply-air temperature. Rooms in series must carry the same flow."
const TRANSFER = 'Takes the airflow of its duct stream, set by the other rooms in it.'

function Harness() {
  return (
    <>
      <div data-testid="canvas">canvas</div>
      <Inspector />
      <CalculateButton />
    </>
  )
}

function show(ids: string[]) {
  act(() => {
    st().setView('airside')
    st().setSelection(ids)
  })
}

const modeSelect = () => screen.getByLabelText('Airflow mode') as HTMLSelectElement
const airflow = (label = 'Airflow (CFM)') => screen.getByLabelText(label) as HTMLInputElement
const noAirflow = () => expect(screen.queryByLabelText(/^Airflow \(/)).toBeNull()

beforeEach(() => {
  st().resetDocument(structuredClone(rcS))
  st().setResult(null)
  usePrefs.setState({ units: 'ip' })
})
afterEach(() => usePrefs.setState({ units: DEFAULT_PREFERENCES.units }))

describe('a new room', () => {
  it('has neither field, shows Calculated with three options and no Airflow field', () => {
    act(() => {
      st().resetDocument({ ...structuredClone(rcS), rooms: [], ducts: [], duct_nodes: [] })
      st().setView('airside')
    })
    let id = ''
    act(() => {
      id = st().addObject('room', { x: 0, y: 0 })
    })
    expect('airflow_mode' in params(id)).toBe(false)
    expect('airflow_cfm' in params(id)).toBe(false)
    show([id])
    render(<Harness />)
    expect(modeSelect().value).toBe('calculated')
    expect(Array.from(modeSelect().options).map((o) => o.text)).toEqual(['Calculated', 'User airflow', 'Transfer'])
    noAirflow()
  })
})

describe('switching the mode', () => {
  it('to User airflow is one undo step, writes airflow_mode: user and shows an empty Airflow field with its hint', async () => {
    show(['R1'])
    render(<Harness />)
    const before = structuredClone(st().doc)
    await userEvent.setup().selectOptions(modeSelect(), 'user')
    expect(params()).toMatchObject({ airflow_mode: 'user' })
    expect('airflow_cfm' in params()).toBe(false)
    expect(past()).toBe(1)
    expect(airflow().value).toBe('')
    expect(screen.getByText(HINT)).toBeInTheDocument()
    act(() => st().undo())
    expect(st().doc).toEqual(before)
  })

  it('committing 1313 stores airflow_cfm: 1313 as one step; an empty draft is no error', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.selectOptions(modeSelect(), 'user')
    await user.click(airflow())
    await user.click(screen.getByTestId('canvas'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(past()).toBe(1)
    await user.type(airflow(), '1313')
    expect(past()).toBe(1)
    await user.keyboard('{Enter}')
    expect(params().airflow_cfm).toBe(1313)
    expect(past()).toBe(2)
    expect(screen.getByRole('button', { name: /calculate/i })).toBeEnabled()
  })

  it('500 L/s in SI stores 500 / L_S_PER_CFM', async () => {
    usePrefs.setState({ units: 'si' })
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.selectOptions(modeSelect(), 'user')
    await user.type(airflow('Airflow (L/s)'), '500')
    await user.keyboard('{Enter}')
    expect(params().airflow_cfm).toBe(500 / L_S_PER_CFM)
  })

  for (const bad of ['0', '-1']) {
    it(`${bad} shows "Must be greater than 0." and is not stored`, async () => {
      show(['R1'])
      render(<Harness />)
      const user = userEvent.setup()
      await user.selectOptions(modeSelect(), 'user')
      await user.type(airflow(), bad)
      await user.keyboard('{Enter}')
      expect(screen.getByRole('alert')).toHaveTextContent('Must be greater than 0.')
      expect('airflow_cfm' in params()).toBe(false)
      expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
    })
  }

  it('to Transfer is one step, writes airflow_mode: transfer, removes airflow_cfm and shows the hint and no field', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.selectOptions(modeSelect(), 'user')
    await user.type(airflow(), '1313')
    await user.keyboard('{Enter}')
    const before = structuredClone(st().doc)
    const steps = past()
    await user.selectOptions(modeSelect(), 'transfer')
    expect(params()).toMatchObject({ airflow_mode: 'transfer' })
    expect('airflow_cfm' in params()).toBe(false)
    expect(past()).toBe(steps + 1)
    noAirflow()
    expect(screen.getByText(TRANSFER)).toBeInTheDocument()
    act(() => st().undo())
    expect(st().doc).toEqual(before)
    expect(params()).toMatchObject({ airflow_mode: 'user', airflow_cfm: 1313 })
  })

  it('back to Calculated removes airflow_mode and airflow_cfm; User airflow again starts empty, also with a result', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.selectOptions(modeSelect(), 'user')
    await user.type(airflow(), '1313')
    await user.keyboard('{Enter}')
    const steps = past()
    await user.selectOptions(modeSelect(), 'calculated')
    expect(past()).toBe(steps + 1)
    expect('airflow_mode' in params()).toBe(false)
    expect('airflow_cfm' in params()).toBe(false)
    const result: CalculationResult = { version: 3, status: 'ok', results: {}, errors: [], warnings: [] }
    act(() => st().setResult(result))
    await user.selectOptions(modeSelect(), 'user')
    expect(airflow().value).toBe('')
    expect('airflow_cfm' in params()).toBe(false)
  })

  it('choosing the mode a room already has stores nothing and adds no undo step', () => {
    show(['R1'])
    render(<Harness />)
    const doc = st().doc
    act(() => st().setRoomAirflowMode(['R1'], 'calculated'))
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
  })

  it('a pending Airflow draft does not leak into a room that was switched away from User airflow', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.selectOptions(modeSelect(), 'user')
    await user.type(airflow(), '900')
    act(() => st().setRoomAirflowMode(['R1'], 'transfer'))
    expect('airflow_cfm' in params()).toBe(false)
  })

  it('Airflow follows Enter, blur and Esc (48.7)', async () => {
    show(['R1'])
    render(<Harness />)
    const user = userEvent.setup()
    await user.selectOptions(modeSelect(), 'user')
    const steps = past()
    await user.type(airflow(), '800')
    await user.keyboard('{Escape}')
    expect(airflow().value).toBe('')
    await user.type(airflow(), '800')
    expect(past()).toBe(steps)
    await user.click(screen.getByTestId('canvas'))
    expect(params().airflow_cfm).toBe(800)
    expect(past()).toBe(steps + 1)
  })
})

describe('multi-edit', () => {
  it('two rooms edit their airflow mode together; Airflow shows only when both are User airflow and then edits both', async () => {
    show(['R1', 'R2'])
    render(<Harness />)
    const user = userEvent.setup()
    expect(screen.queryByLabelText(/^Airflow \(/)).toBeNull()
    await user.selectOptions(screen.getByLabelText('Airflow mode'), 'user')
    expect(roomOf(st().doc, 'R1').parameters.airflow_mode).toBe('user')
    expect(roomOf(st().doc, 'R2').parameters.airflow_mode).toBe('user')
    expect(past()).toBe(1)
    const f = screen.getByLabelText('Airflow (CFM)')
    await user.type(f, '700')
    await user.keyboard('{Enter}')
    expect(params('R1').airflow_cfm).toBe(700)
    expect(params('R2').airflow_cfm).toBe(700)
    expect(past()).toBe(2)
  })

  it('a mixed selection shows the select with no value and no Airflow field until a mode is chosen', async () => {
    act(() => st().setRoomAirflowMode(['R2'], 'transfer'))
    show(['R1', 'R2'])
    render(<Harness />)
    const select = screen.getByLabelText('Airflow mode') as HTMLSelectElement
    expect(select.value).toBe('mixed')
    expect(screen.queryByLabelText(/^Airflow \(/)).toBeNull()
    await userEvent.setup().selectOptions(select, 'transfer')
    expect(params('R1').airflow_mode).toBe('transfer')
    expect((screen.getByLabelText('Airflow mode') as HTMLSelectElement).value).toBe('transfer')
  })

  it('only the rooms whose mode differs change', () => {
    act(() => st().setRoomAirflowMode(['R1'], 'user'))
    act(() => st().setRoomAirflow(['R1'], 640))
    const steps = past()
    act(() => st().setRoomAirflowMode(['R1', 'R2'], 'user'))
    expect(params('R1').airflow_cfm).toBe(640) // R1 already in the mode: untouched
    expect(params('R2').airflow_mode).toBe('user')
    expect(past()).toBe(steps + 1)
  })
})

describe('ops', () => {
  const view = (doc: SystemDescription): SystemDescription => {
    // The Airside view document: rooms as components of type 'room'.
    return { ...doc, components: doc.rooms.map((r) => ({ ...r, type: 'room' })) as never }
  }

  it('setRoomAirflowMode returns the same document when no room changes', () => {
    const v = view(rcS)
    expect(setRoomAirflowMode(v, ['R1'], 'calculated')).toBe(v)
    expect(setRoomAirflowMode(v, ['nope'], 'user')).toBe(v)
  })

  it('setRoomAirflow does nothing for a room not in User airflow mode', () => {
    const v = view(rcS)
    expect(setRoomAirflow(v, ['R1'], 500)).toBe(v)
  })

  it('does not mutate its input', () => {
    const v = view(rcS)
    const copy = structuredClone(v)
    setRoomAirflowMode(v, ['R1'], 'user')
    expect(v).toEqual(copy)
  })
})
