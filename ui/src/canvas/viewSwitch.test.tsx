// V2.1-T9: the view switch, the per-view palette, what each view draws, placing in
// the Airside view with the pointer, and the Issues panel's view switch.
// jsdom has no layout, so client (x·20, y·20) is grid (x, y).
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { IssuesPanel } from '../results/IssuesPanel'
import type { CalculationResult, CoilComponent, SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'
import { Palette } from './Palette'
import { ViewSwitch } from './ViewSwitch'

const st = () => useFluidStore.getState()

const coil: CoilComponent = {
  id: 'C1',
  type: 'coil',
  position: { x: 10, y: 10 },
  airside: { position: { x: 10, y: 30 } },
  parameters: { coil_type: 'air_side', mode: 'heating', leaving_air_temp_f: 100, nominal: { capacity_btu_hr: 60000, water_gpm: 12, air_cfm: 2500, entering_water_temp_f: 180, entering_air_temp_f: 60 }, configuration: 'counter_flow', r_nominal: 0.6666666666666666, n_w: 0.85, n_a: 0.8 },
}
const doc = (): SystemDescription => ({
  ...EMPTY_DOC,
  components: [{ id: 'B1', type: 'boiler', position: { x: -10, y: 10 }, parameters: { supply_temp_f: 180 } }, coil],
  rooms: [{ id: 'R1', position: { x: 30, y: 30 }, parameters: { mode: 'cooling', load_btu_hr: 12000, setpoint_f: 75 } }],
})

const canvas = () => screen.getByTestId('canvas')
const at = (gx: number, gy: number) => ({ clientX: gx * 20, clientY: gy * 20, button: 0 })
const click = (gx: number, gy: number) => {
  fireEvent.pointerDown(canvas(), at(gx, gy))
  fireEvent.pointerUp(canvas(), at(gx, gy))
}
const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed')

function mount() {
  return render(
    <>
      <ViewSwitch />
      <Palette />
      <Canvas />
      <IssuesPanel />
    </>,
  )
}

beforeEach(() => {
  st().setView('water')
  st().resetDocument(doc())
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().showNotice(null)
})

describe('ViewSwitch', () => {
  it('has Water and Airside buttons with aria-pressed; Water is pressed first', () => {
    mount()
    expect(pressed('Water')).toBe('true')
    expect(pressed('Airside')).toBe('false')
  })

  it('clicking Airside shows the Airside view, and back', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    expect(st().view).toBe('airside')
    expect(pressed('Airside')).toBe('true')
    expect(pressed('Water')).toBe('false')
    await userEvent.click(screen.getByRole('button', { name: 'Water' }))
    expect(st().view).toBe('water')
    expect(pressed('Water')).toBe('true')
  })

  it('sits in the toolbar before Calculate, and has no keyboard shortcut', () => {
    render(<App />)
    const header = screen.getByRole('banner')
    const names = within(header)
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(names.indexOf('Water')).toBeGreaterThanOrEqual(0)
    expect(names.indexOf('Water')).toBeLessThan(names.indexOf('Calculate'))
    expect(names.indexOf('Airside')).toBe(names.indexOf('Water') + 1)
    fireEvent.keyDown(canvas(), { key: 'a', altKey: true })
    fireEvent.keyDown(canvas(), { key: 'Tab' })
    expect(st().view).toBe('water')
  })

  it('does not touch the document or the history', async () => {
    mount()
    const { doc: d, history } = st()
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    expect(st().doc).toBe(d)
    expect(st().history).toBe(history)
  })
})

describe('Palette per view', () => {
  const names = () =>
    within(screen.getByRole('navigation', { name: 'Palette' }))
      .getAllByRole('button')
      .map((b) => b.textContent)

  it('Water: Boiler, Chiller, Coil, Junction, Pipe', () => {
    mount()
    expect(names()).toEqual(['Boiler', 'Chiller', 'Coil', 'Junction', 'Pipe'])
  })

  it('Airside: Room, Coil, Duct junction, Duct', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    expect(names()).toEqual(['Room', 'Coil', 'Duct junction', 'Duct'])
  })

  it('switching views cancels the tool the palette had armed', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Coil' }))
    expect(st().tool).toEqual({ kind: 'place', object: 'coil' })
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    expect(st().tool).toEqual({ kind: 'select' })
  })
})

describe('what each view draws', () => {
  it('Water: boiler and coil, no room', () => {
    mount()
    expect(screen.getByTestId('node-B1')).toBeInTheDocument()
    expect(screen.getByTestId('node-C1')).toBeInTheDocument()
    expect(screen.queryByTestId('node-R1')).toBeNull()
  })

  it('Airside: the room and the coil, no boiler', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    expect(screen.getByTestId('node-R1')).toBeInTheDocument()
    expect(screen.getByTestId('node-C1')).toBeInTheDocument()
    expect(screen.queryByTestId('node-B1')).toBeNull()
    expect(screen.getByTestId('node-R1').className).toContain('room')
  })
})

describe('placing in the Airside view', () => {
  it('Room then a click places R1; Duct junction places DJ1', async () => {
    st().resetDocument({ ...doc(), rooms: [] })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    await userEvent.click(screen.getByRole('button', { name: 'Room' }))
    expect(screen.getByRole('button', { name: 'Room' })).toHaveAttribute('aria-pressed', 'true')
    click(40, 40)
    expect(st().doc.rooms.map((r) => r.id)).toEqual(['R1'])
    expect(st().doc.rooms[0].position).toEqual({ x: 40, y: 40 })
    await userEvent.click(screen.getByRole('button', { name: 'Duct junction' }))
    click(20, 50)
    expect(st().doc.duct_nodes.map((j) => j.id)).toEqual(['DJ1'])
    expect(st().doc.nodes).toEqual([])
    expect(screen.getByTestId('node-R1')).toBeInTheDocument()
    expect(screen.getByTestId('node-DJ1')).toBeInTheDocument()
  })

  it('draws a duct with the Duct tool: coil out to room in makes D1', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    await userEvent.click(screen.getByRole('button', { name: 'Duct' }))
    click(12, 30)
    click(28, 30)
    expect(st().doc.ducts.map((d) => d.id)).toEqual(['D1'])
    expect(st().doc.ducts[0]).toMatchObject({ a: { id: 'C1', port: 'out' }, b: { id: 'R1', port: 'in' } })
    expect(st().doc.pipes).toEqual([])
  })

  it('one Ctrl+Z from the Water view undoes the room placed in the Airside view', async () => {
    st().resetDocument({ ...doc(), rooms: [] })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    await userEvent.click(screen.getByRole('button', { name: 'Room' }))
    click(40, 40)
    await userEvent.click(screen.getByRole('button', { name: 'Water' }))
    fireEvent.keyDown(canvas(), { key: 'z', ctrlKey: true })
    expect(st().doc.rooms).toEqual([])
  })
})

describe('Issues panel switches views', () => {
  const RESULT: CalculationResult = {
    version: 3,
    status: 'invalid',
    results: {},
    errors: [
      { code: 'room_dt_too_small', message: 'Room R1 setpoint is too close to the supply air.', object_id: 'R1', field: null, related_ids: [] },
      { code: 'no_source', message: 'Boiler B1 is missing.', object_id: 'B1', field: null, related_ids: [] },
      { code: 'invalid_parameter', message: 'Coil C1 load.', object_id: 'C1', field: null, related_ids: [] },
    ],
    warnings: [],
  }

  it('clicking an issue on a room in the Water view switches to Airside and selects it', async () => {
    mount()
    act(() => st().setResult(RESULT))
    expect(st().view).toBe('water')
    await userEvent.click(screen.getByRole('button', { name: /Room R1 setpoint/ }))
    expect(st().view).toBe('airside')
    expect(st().selection).toEqual(['R1'])
  })

  it('an issue on a boiler in the Airside view switches back to Water', async () => {
    mount()
    act(() => st().setResult(RESULT))
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    await userEvent.click(screen.getByRole('button', { name: /Boiler B1 is missing/ }))
    expect(st().view).toBe('water')
    expect(st().selection).toEqual(['B1'])
  })

  it('an issue on a coil stays in the current view', async () => {
    mount()
    act(() => st().setResult(RESULT))
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    await userEvent.click(screen.getByRole('button', { name: /Coil C1 load/ }))
    expect(st().view).toBe('airside')
    expect(st().selection).toEqual(['C1'])
  })
})

describe('the whole app in the Airside view', () => {
  it('shows a selected room and a selected coil without errors', async () => {
    render(<App />)
    act(() => st().resetDocument(doc()))
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    act(() => st().setSelection(['R1']))
    expect(screen.getByTestId('node-R1').className).toContain('selected')
    act(() => st().setSelection(['C1']))
    expect(screen.getByTestId('node-C1').className).toContain('selected')
    act(() => st().setSelection(['R1', 'C1']))
    await userEvent.click(screen.getByRole('button', { name: 'Water' }))
    expect(st().selection).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Airside' }))
    expect(st().selection).toEqual(['R1', 'C1'])
  })
})
