import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Inspector } from './Inspector'
import { EMPTY_DOC, useFluidStore } from '../store'
import { parseDrawing } from '../model/checkDrawing'
import type { CoilComponent, DirectLoadParameters } from '../model/schema'

const st = () => useFluidStore.getState()

function coil(id: string): CoilComponent & { parameters: DirectLoadParameters } {
  const c = st().doc.components.find((x) => x.id === id)
  if (!c || c.type !== 'coil') throw new Error('no coil')
  return c as CoilComponent & { parameters: DirectLoadParameters }
}

let coilId = ''
let boilerId = ''

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  coilId = st().addObject('coil', { x: 0, y: 0 })
  st().setCoilType([coilId], 'direct_load') // V2.1.1-T1: a new coil is Air side (R25.1); these tests need Direct load
  st().updateParameters(coilId, { mode: 'heating' }) // the old Direct load default mode
  boilerId = st().addObject('boiler', { x: 10, y: 0 })
  st().setSelection([])
  st().resetDocument(st().doc) // no history from the setup
})

describe('Inspector', () => {
  it('shows a hint when nothing is selected', () => {
    render(<Inspector />)
    expect(screen.getByText('Select a component, junction or pipe to edit it.')).toBeInTheDocument()
  })

  it('shows "N objects selected" for a multiple selection', () => {
    act(() => st().setSelection([coilId, boilerId]))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-multi')).toHaveTextContent('2 objects selected')
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
  })

  it('Delete in the multi view deletes the whole selection in one step', async () => {
    const user = userEvent.setup()
    act(() => st().setSelection([coilId, boilerId]))
    render(<Inspector />)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(st().doc.components).toEqual([])
    expect(st().history.past).toHaveLength(1)
  })

  it('shows id and name for the selected object and commits name edits', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-id')).toHaveTextContent(coilId)
    await user.type(screen.getByLabelText('Name'), 'AHU')
    expect(coil(coilId).name).toBeUndefined() // a draft until Enter or blur
    await user.tab()
    expect(coil(coilId).name).toBe('AHU')
  })

  it('a name typed letter by letter is one undo step', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    await user.type(screen.getByLabelText('Name'), 'AHU')
    await user.tab()
    expect(st().history.past).toHaveLength(1)
    act(() => st().undo())
    expect(coil(coilId).name).toBeUndefined()
  })

  it('shows a pipe, a junction and their kind in the title', () => {
    act(() => {
      st().resetDocument({
        version: 3,
        components: [],
        nodes: [{ id: 'J1', position: { x: 0, y: 0 } }],
        pipes: [{ id: 'P1', route: [{ x: 0, y: 0 }, { x: 3, y: 0 }] }],
        rooms: [],
        duct_nodes: [],
        ducts: [],
      })
      st().select('J1')
    })
    const { unmount } = render(<Inspector />)
    expect(screen.getByRole('heading', { name: 'junction' })).toBeInTheDocument()
    unmount()
    act(() => st().select('P1'))
    render(<Inspector />)
    expect(screen.getByRole('heading', { name: 'pipe' })).toBeInTheDocument()
  })

  it('never stores a name longer than 64 characters and stays valid', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    const input = screen.getByLabelText('Name')
    expect(input).toHaveAttribute('maxlength', '64')
    await user.clear(input)
    await user.click(input)
    await user.paste('a'.repeat(65))
    await user.tab()
    expect(Array.from(coil(coilId).name ?? '')).toHaveLength(64)
    // the clamp holds even if maxLength is bypassed
    fireEvent.change(input, { target: { value: 'b'.repeat(65) } })
    fireEvent.blur(input)
    expect(Array.from(coil(coilId).name ?? '')).toHaveLength(64)
    // code points, not UTF-16 units
    fireEvent.change(input, { target: { value: '😀'.repeat(65) } })
    fireEvent.blur(input)
    expect(Array.from(coil(coilId).name ?? '')).toHaveLength(64)
    expect(parseDrawing(JSON.parse(JSON.stringify(st().doc))).ok).toBe(true)
  })

  it('commits a valid value and clears the invalid entry once fixed', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    const load = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(load)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number.')
    expect(st().invalidFields).toHaveProperty(`${coilId}.load_btu_hr`)
    expect(coil(coilId).parameters.load_btu_hr).toBe(10000)
    await user.type(load, '25000')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(st().invalidFields).toEqual({})
    expect(coil(coilId).parameters.load_btu_hr).toBe(10000) // still a draft
    await user.tab()
    expect(coil(coilId).parameters.load_btu_hr).toBe(25000)
  })

  it.each([
    ['Load (BTU/hr)', '0', 'load_btu_hr'],
    ['Load (BTU/hr)', '-3', 'load_btu_hr'],
    ['Load (BTU/hr)', 'abc', 'load_btu_hr'],
    ['Load (BTU/hr)', 'Infinity', 'load_btu_hr'],
    ['Design dT (F)', '0', 'dt_f'],
    ['Design dT (F)', '-2', 'dt_f'],
    ['Design dT (F)', 'x', 'dt_f'],
  ])('rejects %s = %s without committing (R-VALID item 5)', async (label, text, field) => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    const before = st().doc
    const input = screen.getByLabelText(label)
    await user.clear(input)
    await user.type(input, text)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(st().invalidFields).toHaveProperty(`${coilId}.${field}`)
    expect(st().doc).toBe(before)
    expect(st().history.past).toHaveLength(0)
  })

  it('validates supply temperature range on a boiler', async () => {
    const user = userEvent.setup()
    act(() => st().select(boilerId))
    render(<Inspector />)
    const input = screen.getByLabelText('Supply temperature (F)')
    await user.clear(input)
    await user.type(input, '300')
    expect(screen.getByRole('alert')).toHaveTextContent('between 32 and 250')
    expect(st().invalidFields).toHaveProperty(`${boilerId}.supply_temp_f`)
    await user.clear(input)
    await user.type(input, '200')
    await user.tab()
    expect(st().invalidFields).toEqual({})
    const b = st().doc.components.find((n) => n.id === boilerId)
    expect(b?.type === 'boiler' && b.parameters.supply_temp_f).toBe(200)
  })

  it('commits mode changes as one undo step', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    await user.selectOptions(screen.getByLabelText('Mode'), 'cooling')
    expect(coil(coilId).parameters.mode).toBe('cooling')
    expect(st().history.past).toHaveLength(1)
  })

  it('typing a new load is one undo step; undo restores the old value in the field', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    const load = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(load)
    await user.type(load, '25000')
    await user.tab()
    expect(st().history.past).toHaveLength(1)
    expect(coil(coilId).parameters.load_btu_hr).toBe(25000)
    act(() => st().undo())
    expect(coil(coilId).parameters.load_btu_hr).toBe(10000)
    expect(screen.getByLabelText('Load (BTU/hr)')).toHaveValue('10000')
  })

  it('blur ends the edit session: the next edit is a new undo step', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    const load = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(load)
    await user.type(load, '2')
    await user.tab()
    await user.clear(load)
    await user.type(load, '3')
    await user.tab()
    expect(st().history.past).toHaveLength(2)
  })

  it('clears the invalid entry when selection moves away', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    await user.clear(screen.getByLabelText('Design dT (F)'))
    expect(Object.keys(st().invalidFields)).toHaveLength(1)
    act(() => st().select(boilerId))
    expect(st().invalidFields).toEqual({})
  })

  it('deletes the selected object', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(st().doc.components.map((n) => n.id)).toEqual([boilerId])
    expect(screen.getByText(/Select a component/)).toBeInTheDocument()
  })
})

describe('Inspector colour of several ducts (V2.1.1-T12)', () => {
  it('colours both selected ducts in the Airside view, and no water pipe', () => {
    const r = (y: number) => [
      { x: 0, y },
      { x: 10, y },
    ]
    st().resetDocument({
      ...EMPTY_DOC,
      pipes: [{ id: 'W1', route: r(30) }],
      ducts: [
        { id: 'D1', route: r(0) },
        { id: 'D2', route: r(10) },
      ],
    })
    st().setView('airside')
    act(() => st().setSelection(['D1', 'D2']))
    render(<Inspector />)
    fireEvent.click(screen.getByRole('button', { name: 'red' }))
    const d = st().doc.ducts!
    expect(d[0].color).toBe('#e5484d')
    expect(d[1].color).toBe('#e5484d')
    expect(st().doc.pipes[0].color).toBeUndefined()
  })
})
