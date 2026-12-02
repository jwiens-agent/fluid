import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Inspector } from './Inspector'
import { useFluidStore } from '../store'
import { serialize, type CoilNode } from '../model/serialize'

const validateSchema = new Ajv2020({ strict: true, allErrors: true }).compile(
  JSON.parse(readFileSync(`${process.cwd()}/../schema/system-description.v1.schema.json`, 'utf8')),
)

function coil(id: string): CoilNode {
  const n = useFluidStore.getState().nodes.find((x) => x.id === id)
  if (!n || n.type !== 'coil') throw new Error('no coil')
  return n
}

let coilId = ''
let boilerId = ''

beforeEach(() => {
  const s = useFluidStore.getState()
  s.clearDrawing()
  coilId = s.addComponent('coil', { x: 0, y: 0 })
  boilerId = s.addComponent('boiler', { x: 100, y: 0 })
})

describe('Inspector', () => {
  it('shows a hint when nothing is selected', () => {
    render(<Inspector />)
    expect(screen.getByText('Select a component, junction or pipe to edit it.')).toBeInTheDocument()
  })

  it('shows id and name for the selected object and commits name edits', async () => {
    const user = userEvent.setup()
    act(() => useFluidStore.getState().select(coilId))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-id')).toHaveTextContent(coilId)
    await user.type(screen.getByLabelText('Name'), 'AHU')
    expect(coil(coilId).data.name).toBe('AHU')
  })

  it('never stores a name longer than 64 characters and stays schema-valid', async () => {
    const user = userEvent.setup()
    act(() => useFluidStore.getState().select(coilId))
    render(<Inspector />)
    const input = screen.getByLabelText('Name')
    expect(input).toHaveAttribute('maxlength', '64')
    await user.clear(input)
    await user.click(input)
    await user.paste('a'.repeat(65))
    expect(Array.from(coil(coilId).data.name)).toHaveLength(64)
    // the onChange clamp holds even if maxLength is bypassed
    fireEvent.change(input, { target: { value: 'b'.repeat(65) } })
    expect(Array.from(coil(coilId).data.name)).toHaveLength(64)
    // code points, not UTF-16 units
    fireEvent.change(input, { target: { value: '😀'.repeat(65) } })
    expect(Array.from(coil(coilId).data.name)).toHaveLength(64)
    const doc = serialize(useFluidStore.getState().nodes, useFluidStore.getState().edges)
    expect(validateSchema(doc), JSON.stringify(validateSchema.errors)).toBe(true)
  })

  it('commits a valid value and clears the invalid entry once fixed', async () => {
    const user = userEvent.setup()
    act(() => useFluidStore.getState().select(coilId))
    render(<Inspector />)
    const load = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(load)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number.')
    expect(useFluidStore.getState().invalidFields).toHaveProperty(`${coilId}.load_btu_hr`)
    expect(coil(coilId).data.parameters.load_btu_hr).toBe(10000)
    await user.type(load, '25000')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(useFluidStore.getState().invalidFields).toEqual({})
    expect(coil(coilId).data.parameters.load_btu_hr).toBe(25000)
  })

  it.each([
    ['Load (BTU/hr)', '0', 'load_btu_hr'],
    ['Load (BTU/hr)', '-3', 'load_btu_hr'],
    ['Load (BTU/hr)', 'abc', 'load_btu_hr'],
    ['Design dT (F)', '0', 'dt_f'],
    ['Design dT (F)', '-2', 'dt_f'],
    ['Design dT (F)', 'x', 'dt_f'],
  ])('rejects %s = %s without committing', async (label, text, field) => {
    const user = userEvent.setup()
    act(() => useFluidStore.getState().select(coilId))
    render(<Inspector />)
    const before = { ...coil(coilId).data.parameters }
    const input = screen.getByLabelText(label)
    await user.clear(input)
    await user.type(input, text)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(useFluidStore.getState().invalidFields).toHaveProperty(`${coilId}.${field}`)
    expect(coil(coilId).data.parameters).toEqual(before)
  })

  it('validates supply temperature range on a boiler', async () => {
    const user = userEvent.setup()
    act(() => useFluidStore.getState().select(boilerId))
    render(<Inspector />)
    const input = screen.getByLabelText('Supply temperature (F)')
    await user.clear(input)
    await user.type(input, '300')
    expect(screen.getByRole('alert')).toHaveTextContent('between 32 and 250')
    expect(useFluidStore.getState().invalidFields).toHaveProperty(`${boilerId}.supply_temp_f`)
    await user.clear(input)
    await user.type(input, '200')
    expect(useFluidStore.getState().invalidFields).toEqual({})
    const b = useFluidStore.getState().nodes.find((n) => n.id === boilerId)
    expect(b?.type === 'boiler' && b.data.parameters.supply_temp_f).toBe(200)
  })

  it('commits mode changes', async () => {
    const user = userEvent.setup()
    act(() => useFluidStore.getState().select(coilId))
    render(<Inspector />)
    await user.selectOptions(screen.getByLabelText('Mode'), 'cooling')
    expect(coil(coilId).data.parameters.mode).toBe('cooling')
  })

  it('clears the invalid entry when selection moves away', async () => {
    const user = userEvent.setup()
    act(() => useFluidStore.getState().select(coilId))
    render(<Inspector />)
    await user.clear(screen.getByLabelText('Design dT (F)'))
    expect(Object.keys(useFluidStore.getState().invalidFields)).toHaveLength(1)
    act(() => useFluidStore.getState().select(boilerId))
    expect(useFluidStore.getState().invalidFields).toEqual({})
  })

  it('deletes the selected object', async () => {
    const user = userEvent.setup()
    act(() => useFluidStore.getState().select(coilId))
    render(<Inspector />)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(useFluidStore.getState().nodes.map((n) => n.id)).toEqual([boilerId])
    expect(screen.getByText(/Select a component/)).toBeInTheDocument()
  })
})
