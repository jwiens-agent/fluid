import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Inspector } from './Inspector'
import { EMPTY_DOC, useFluidStore } from '../store'
import { SWATCHES } from '../theme/colors'
import type { CalculationResult, SystemDescription } from '../model/schema'

const st = () => useFluidStore.getState()
const RED = SWATCHES[0].value

let coilId = ''
let boilerId = ''

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  coilId = st().addObject('coil', { x: 0, y: 0 })
  st().setCoilType([coilId], 'direct_load') // V2.1.1-T1: a new coil is Air side (R25.1)
  boilerId = st().addObject('boiler', { x: 10, y: 0 })
  st().setSelection([])
  st().resetDocument(st().doc)
})

function withPipes(): string {
  const doc: SystemDescription = {
    ...st().doc,
    nodes: [{ id: 'J1', position: { x: 20, y: 0 } }],
    pipes: [
      {
        id: 'P1',
        a: { id: boilerId, port: 'out' },
        b: { id: 'J1' },
        route: [{ x: 12, y: 0 }, { x: 20, y: 0 }],
      },
      { id: 'P2', a: { id: 'J1' }, route: [{ x: 20, y: 0 }, { x: 25, y: 0 }] },
    ],
  }
  st().resetDocument(doc)
  return 'P1'
}

describe('Inspector colours', () => {
  it('single component: 8 swatches + Default; a swatch is one undo step', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    const row = screen.getByRole('group', { name: 'Colour' })
    expect(within(row).getAllByRole('button')).toHaveLength(9)
    await user.click(within(row).getByRole('button', { name: 'red' }))
    expect(st().doc.components.find((c) => c.id === coilId)?.color).toBe(RED)
    expect(st().history.past).toHaveLength(1)
    expect(within(row).getByRole('button', { name: 'red' })).toHaveAttribute('aria-pressed', 'true')
    act(() => st().undo())
    expect(st().doc.components.find((c) => c.id === coilId)?.color).toBeUndefined()
  })

  it('Default returns the object to the theme colour', async () => {
    const user = userEvent.setup()
    act(() => st().setColor([coilId], RED))
    act(() => st().select(coilId))
    render(<Inspector />)
    await user.click(screen.getByRole('button', { name: 'Default' }))
    expect('color' in st().doc.components.find((c) => c.id === coilId)! && st().doc.components.find((c) => c.id === coilId)!.color !== undefined).toBe(false)
  })

  it('multi-select: one swatch colours every component and pipe in one undo step', async () => {
    const user = userEvent.setup()
    withPipes()
    act(() => st().setSelection([coilId, boilerId, 'P1', 'J1']))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-multi')).toHaveTextContent('4 objects selected')
    await user.click(screen.getByRole('button', { name: 'red' }))
    const d = st().doc
    expect(d.components.map((c) => c.color)).toEqual([RED, RED])
    expect(d.pipes.find((p) => p.id === 'P1')?.color).toBe(RED)
    expect(d.pipes.find((p) => p.id === 'P2')?.color).toBeUndefined()
    expect(st().history.past).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Default' }))
    expect(st().doc.components.every((c) => c.color === undefined)).toBe(true)
  })

  it('a multi-select of only junctions has no colour row', () => {
    st().resetDocument({
      ...st().doc,
      nodes: [{ id: 'J1', position: { x: 1, y: 1 } }, { id: 'J2', position: { x: 2, y: 2 } }],
    })
    act(() => st().setSelection(['J1', 'J2']))
    render(<Inspector />)
    expect(screen.queryByRole('group', { name: 'Colour' })).not.toBeInTheDocument()
  })
})

describe('Inspector pipe view', () => {
  it('shows the ends line, "open" for an open end, and colours the pipe', async () => {
    const user = userEvent.setup()
    withPipes()
    act(() => st().select('P1'))
    const { unmount } = render(<Inspector />)
    expect(screen.getByTestId('inspector-ends')).toHaveTextContent(`${boilerId} out ↔ J1`)
    await user.click(screen.getByRole('button', { name: 'blue' }))
    expect(st().doc.pipes[0].color).toBe(SWATCHES[4].value)
    unmount()
    act(() => st().select('P2'))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-ends')).toHaveTextContent('J1 ↔ open')
  })

  it('shows the direction after Calculate', () => {
    withPipes()
    act(() => st().select('P1'))
    render(<Inspector />)
    expect(screen.queryByTestId('inspector-direction')).not.toBeInTheDocument()
    const result = {
      errors: [],
      warnings: [],
      results: { P1: { kind: 'pipe', direction: 'b_to_a', mass_flow_lb_hr: 1, gpm: 1, temp_f: 1 } },
    } as unknown as CalculationResult
    act(() => st().setResult(result))
    expect(screen.getByTestId('inspector-direction')).toHaveTextContent(`J1 → ${boilerId} out`)
  })
})

describe('Inspector drafts (R-VALID item 5) and revision re-sync', () => {
  it('an invalid value stays a draft, is never committed, and blocks Calculate', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    const before = JSON.stringify(st().doc)
    const field = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(field)
    await user.type(field, '-5')
    expect(field).toHaveValue('-5')
    expect(screen.getByRole('alert')).toHaveTextContent('Must be greater than 0.')
    expect(JSON.stringify(st().doc)).toBe(before)
    expect(Object.keys(st().invalidFields)).toHaveLength(1)
  })

  it('one committed edit is one undo step; undo resets the draft', async () => {
    const user = userEvent.setup()
    act(() => st().select(coilId))
    render(<Inspector />)
    const field = screen.getByLabelText('Load (BTU/hr)')
    const original = (field as HTMLInputElement).value
    await user.clear(field)
    await user.type(field, '12345')
    await user.tab()
    expect(st().history.past).toHaveLength(1)
    act(() => st().undo())
    expect(screen.getByLabelText('Load (BTU/hr)')).toHaveValue(original)
    // an invalid pending draft is also dropped by undo
    const f2 = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(f2)
    expect(Object.keys(st().invalidFields)).toHaveLength(1)
    act(() => st().redo())
    expect(screen.getByLabelText('Load (BTU/hr)')).toHaveValue('12345')
    expect(st().invalidFields).toEqual({})
  })
})
