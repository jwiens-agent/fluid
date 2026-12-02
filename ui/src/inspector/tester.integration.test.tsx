import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { useFluidStore } from '../store'
import { serialize } from '../model/serialize'

// Tester: AC2 + AC3 through the real App shell (tabs), not components alone.
let coilId = ''
beforeEach(() => {
  useFluidStore.getState().clearDrawing()
  coilId = ''
})

// App's usePersistence() resets/loads the drawing when it mounts, so seed
// the coil after render (works with or without persistence on main).
function seedCoil() {
  act(() => {
    const s = useFluidStore.getState()
    s.clearDrawing()
    coilId = s.addComponent('coil', { x: 0, y: 0 })
    s.select(coilId)
  })
}

const jsonText = () => screen.getByTestId('json-output').textContent
const expected = () => {
  const s = useFluidStore.getState()
  return JSON.stringify(serialize(s.nodes, s.edges), null, 2)
}

describe('tester: inspector + JSON in the App shell', () => {
  it('AC2: invalid load is not committed (JSON unchanged); valid edit shows in JSON tab', async () => {
    const user = userEvent.setup()
    render(<App />)
    seedCoil()
    const before = expected()
    const load = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(load)
    await user.type(load, '-7')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(Object.keys(useFluidStore.getState().invalidFields)).toEqual([`${coilId}.load_btu_hr`])
    expect(expected()).toBe(before)
    await user.clear(load)
    await user.type(load, '15000')
    expect(useFluidStore.getState().invalidFields).toEqual({})
    await user.click(screen.getByRole('tab', { name: 'JSON' }))
    expect(jsonText()).toBe(expected())
    expect(jsonText()).toContain('15000')
  })

  it('AC3: JSON tab follows store edits live, including delete', async () => {
    const user = userEvent.setup()
    render(<App />)
    seedCoil()
    await user.click(screen.getByRole('tab', { name: 'JSON' }))
    expect(jsonText()).toBe(expected())
    act(() => { useFluidStore.getState().rename(coilId, 'Zone 1') })
    expect(jsonText()).toBe(expected())
    expect(jsonText()).toContain('Zone 1')
    act(() => { useFluidStore.getState().deleteObject(coilId) })
    expect(jsonText()).toBe(expected())
    expect(jsonText()).not.toContain('Zone 1')
  })

  it('hint shows with nothing selected', () => {
    act(() => useFluidStore.getState().select(null))
    render(<App />)
    expect(screen.getByText(/Select a component, junction or pipe/)).toBeInTheDocument()
  })
})
