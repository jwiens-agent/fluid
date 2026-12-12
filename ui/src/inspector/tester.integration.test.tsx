import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { EMPTY_DOC, useFluidStore } from '../store'

// AC2 + AC3 through the real App shell (tabs), not components alone.
const st = () => useFluidStore.getState()
let coilId = ''
beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  coilId = ''
})

// App's usePersistence() resets the drawing when it mounts, so seed the
// coil after render.
function seedCoil() {
  act(() => {
    st().resetDocument(EMPTY_DOC)
    coilId = st().addObject('coil', { x: 0, y: 0 })
    st().setCoilType([coilId], 'direct_load') // V2.1.1-T1: a new coil is Air side (R25.1)
  })
}

const jsonText = () => screen.getByTestId('json-output').textContent
const expected = () => JSON.stringify(st().doc, null, 2)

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
    expect(Object.keys(st().invalidFields)).toEqual([`${coilId}.load_btu_hr`])
    expect(expected()).toBe(before)
    await user.clear(load)
    await user.type(load, '15000')
    expect(st().invalidFields).toEqual({})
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
    act(() => st().rename(coilId, 'Zone 1'))
    expect(jsonText()).toBe(expected())
    expect(jsonText()).toContain('Zone 1')
    act(() => {
      st().setSelection([coilId])
      st().deleteSelection()
    })
    expect(jsonText()).toBe(expected())
    expect(jsonText()).not.toContain('Zone 1')
  })

  it('hint shows with nothing selected', () => {
    act(() => st().select(null))
    render(<App />)
    expect(screen.getByText(/Select a component, junction or pipe/)).toBeInTheDocument()
  })
})
