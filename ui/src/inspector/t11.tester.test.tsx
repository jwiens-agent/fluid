// V2.1-T11 tester: Inspector behaviour in the DOM (Enter/blur/Esc, mode switch empties Airflow, Transfer, SI).
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from './Inspector'
import { CalculateButton } from '../results/CalculateButton'
import { useFluidStore } from '../store'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { L_S_PER_CFM } from '../units/units'
import { coilOf, loadExample, roomOf } from './testDocs'

vi.setConfig({ testTimeout: 30_000 })

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const base = loadExample('rc-v1-series-pair')
const room = (id = 'R2') => roomOf(st().doc, id).parameters as Record<string, unknown>

function Harness() {
  return (
    <>
      <Inspector />
      <CalculateButton />
    </>
  )
}
const show = (ids: string[], view: 'water' | 'airside' = 'airside') =>
  act(() => {
    st().setView(view)
    st().setSelection(ids)
  })
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const none = (re: RegExp) => expect(screen.queryByLabelText(re)).toBeNull()

beforeEach(() => {
  st().resetDocument(structuredClone(base))
  st().setResult(null)
  usePrefs.setState({ units: 'ip' })
})
afterEach(() => usePrefs.setState({ units: DEFAULT_PREFERENCES.units }))

describe('R2 Airflow field (rooms in series, 67.5)', () => {
  it('typing stores nothing; Enter commits one undo step; Esc reverts; blur commits', async () => {
    const user = userEvent.setup()
    show(['R2'])
    render(<Harness />)
    const a = field('Airflow (CFM)')
    expect(a.value).toBe('1313')
    const p0 = past()
    await user.clear(a)
    await user.type(a, '1250')
    expect(room().airflow_cfm).toBe(1313)
    expect(past()).toBe(p0)
    await user.keyboard('{Enter}')
    expect(room().airflow_cfm).toBe(1250)
    expect(past()).toBe(p0 + 1)
    await user.clear(a)
    await user.type(a, '999')
    await user.keyboard('{Escape}')
    expect(field('Airflow (CFM)').value).toBe('1250')
    expect(room().airflow_cfm).toBe(1250)
    await user.clear(a)
    await user.type(a, '1313')
    await user.tab()
    expect(room().airflow_cfm).toBe(1313)
    expect(past()).toBe(p0 + 2)
  })

  it('0 and -1 show the message, are not stored and disable Calculate', async () => {
    const user = userEvent.setup()
    show(['R2'])
    render(<Harness />)
    const a = field('Airflow (CFM)')
    for (const bad of ['0', '-1']) {
      await user.clear(a)
      await user.type(a, `${bad}{Enter}`)
      expect(screen.getByText('Must be greater than 0.')).toBeInTheDocument()
      expect(room().airflow_cfm).toBe(1313)
      expect((screen.getByRole('button', { name: /calculate/i }) as HTMLButtonElement).disabled).toBe(true)
    }
  })

  it('Transfer: no Airflow field, Transfer hint, airflow_cfm gone; undo restores mode and value; User again starts empty', async () => {
    const user = userEvent.setup()
    show(['R2'])
    render(<Harness />)
    const before = structuredClone(st().doc)
    await user.selectOptions(screen.getByLabelText('Airflow mode'), 'transfer')
    none(/^Airflow \(/)
    expect(screen.getByText('Takes the airflow of its duct stream, set by the other rooms in it.')).toBeInTheDocument()
    expect(room()).toEqual({ load_btu_hr: 4000, setpoint_f: 75, airflow_mode: 'transfer' })
    act(() => st().undo())
    expect(st().doc).toEqual(before)
    await user.selectOptions(screen.getByLabelText('Airflow mode'), 'transfer')
    await user.selectOptions(screen.getByLabelText('Airflow mode'), 'user')
    expect(field('Airflow (CFM)').value).toBe('')
    expect(room().airflow_mode).toBe('user')
    expect('airflow_cfm' in room()).toBe(false)
  })

  it('typing in Airflow and switching mode without leaving the field does not write the draft', async () => {
    const user = userEvent.setup()
    show(['R2'])
    render(<Harness />)
    await user.clear(field('Airflow (CFM)'))
    await user.type(field('Airflow (CFM)'), '777')
    await user.selectOptions(screen.getByLabelText('Airflow mode'), 'transfer')
    expect(room().airflow_cfm).toBeUndefined()
    expect(room().airflow_mode).toBe('transfer')
  })

  it('SI: 500 L/s stores 500 / L_S_PER_CFM; Transfer in SI has no Airflow (L/s) field', async () => {
    usePrefs.setState({ units: 'si' })
    const user = userEvent.setup()
    show(['R2'])
    render(<Harness />)
    await user.clear(field('Airflow (L/s)'))
    await user.type(field('Airflow (L/s)'), '500{Enter}')
    expect(room().airflow_cfm as number).toBeCloseTo(500 / L_S_PER_CFM, 9)
    await user.selectOptions(screen.getByLabelText('Airflow mode'), 'transfer')
    none(/^Airflow \(/)
  })

  it('both rooms in Transfer (RC-V12 setup) leave no Airflow field and no airflow_cfm', async () => {
    const user = userEvent.setup()
    show(['R1', 'R2'])
    render(<Harness />)
    // mixed modes: select has no value, Airflow hidden (R1 is Calculated)
    none(/^Airflow \(/)
    await user.selectOptions(screen.getByLabelText('Airflow mode'), 'transfer')
    for (const id of ['R1', 'R2']) expect(room(id).airflow_mode).toBe('transfer')
    expect('airflow_cfm' in room('R2')).toBe(false)
    none(/^Airflow \(/)
  })
})

describe('Air side coil: Maximum water flow and same fields in both views', () => {
  const k = loadExample('rc-k-110')
  const mw = () => st().doc.components.find((c) => c.id === 'C1')!.parameters as unknown as { max_water_gpm?: number }

  it('placeholder follows nominal, set 14.5 then clear is deep-equal, two undo steps', async () => {
    st().resetDocument(structuredClone(k))
    const user = userEvent.setup()
    show(['C1'], 'water')
    render(<Harness />)
    const f = field('Maximum water flow (GPM)')
    expect(f.value).toBe('')
    expect(f.placeholder).toBe('2 × nominal = 20 GPM')
    expect(screen.getByText('Default: 2 × nominal water flow. Leave empty to use it.')).toBeInTheDocument()
    const doc0 = structuredClone(st().doc)
    const p0 = past()
    await user.type(f, '14.5')
    expect(mw().max_water_gpm).toBeUndefined()
    await user.keyboard('{Enter}')
    expect(mw().max_water_gpm).toBe(14.5)
    await user.clear(field('Maximum water flow (GPM)'))
    await user.keyboard('{Enter}')
    expect(st().doc).toEqual(doc0)
    expect(past()).toBe(p0 + 2)
  })

  it('Water and Airside views show identical fields apart from the view-specific Type dropdown (R26.4)', () => {
    const fields = (container: HTMLElement) => {
      const inspector = container.querySelector('.inspector')!.cloneNode(true) as HTMLElement
      // R26.4 replaces field equality ONLY for Type, whose options depend on the view.
      inspector.querySelector('#inspector-type')!.closest('.inspector-field')!.remove()
      return inspector.innerHTML
    }
    st().resetDocument(structuredClone(k))
    show(['C1'], 'water')
    const a = render(<Harness />)
    const water = fields(a.container)
    a.unmount()
    show(['C1'], 'airside')
    const b = render(<Harness />)
    expect(fields(b.container)).toBe(water)
    expect(coilOf(st().doc, 'C1').parameters.coil_type).toBe('air_side')
  })
})
