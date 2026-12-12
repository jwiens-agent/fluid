// V2.1.1-T5 tester cases: independent checks of AC1/AC2 beyond the developer's tests.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Inspector } from './Inspector'

const st = () => useFluidStore.getState()
const group = () => screen.getByRole('group', { name: 'Connectors' })

beforeEach(() => {
  window.localStorage.clear()
  st().setView('airside')
  st().resetDocument({
    ...EMPTY_DOC,
    rooms: [
      { id: 'R1', position: { x: 50, y: 30 }, parameters: { mode: 'cooling', load_btu_hr: 12000, setpoint_f: 75 } },
      { id: 'R2', position: { x: 80, y: 30 }, parameters: { mode: 'cooling', load_btu_hr: 6000, setpoint_f: 75 } },
    ],
  })
  st().setTool({ kind: 'select' })
})

describe('T5 tester: rooms and Connectors', () => {
  it('one room: Vertical then undo restores the document exactly (one step)', async () => {
    st().setSelection(['R1'])
    const before = JSON.stringify(st().doc)
    render(<Inspector />)
    await userEvent.click(within(group()).getByRole('radio', { name: 'Vertical' }))
    expect(st().doc.rooms!.find((r) => r.id === 'R1')!.connectors?.sides).toBe('top-bottom')
    expect(() => parseDrawing(JSON.parse(JSON.stringify(st().doc)))).not.toThrow()
    act(() => st().undo())
    expect(JSON.stringify(st().doc)).toBe(before)
  })

  it('two rooms selected: one click changes both; one undo restores both', async () => {
    st().setSelection(['R1', 'R2'])
    const before = JSON.stringify(st().doc)
    render(<Inspector />)
    await userEvent.click(within(group()).getByRole('radio', { name: 'Vertical' }))
    expect(st().doc.rooms!.map((r) => r.connectors?.sides)).toEqual(['top-bottom', 'top-bottom'])
    act(() => st().undo())
    expect(JSON.stringify(st().doc)).toBe(before)
  })
})
