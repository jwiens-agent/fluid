import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { JsonView } from './JsonView'
import { serialize } from '../model/serialize'
import { useFluidStore } from '../store'

function expected(): string {
  const { nodes, edges } = useFluidStore.getState()
  return JSON.stringify(serialize(nodes, edges), null, 2)
}

beforeEach(() => {
  useFluidStore.getState().clearDrawing()
})

describe('JsonView', () => {
  it('renders serialize() of an empty drawing', () => {
    render(<JsonView />)
    expect(screen.getByTestId('json-output').textContent).toBe(expected())
  })

  it('renders the store state and updates after store actions', () => {
    const s = useFluidStore.getState()
    const boiler = s.addComponent('boiler', { x: 0, y: 0 })
    const coil = s.addComponent('coil', { x: 200, y: 0 })
    render(<JsonView />)
    expect(screen.getByTestId('json-output').textContent).toBe(expected())
    act(() => {
      useFluidStore.getState().updateParameters(coil, { load_btu_hr: 42000 })
    })
    expect(screen.getByTestId('json-output').textContent).toContain('42000')
    expect(screen.getByTestId('json-output').textContent).toBe(expected())
    act(() => {
      useFluidStore.getState().onConnect({
        source: boiler,
        target: coil,
        sourceHandle: 'out',
        targetHandle: 'in',
      })
      useFluidStore.getState().rename(coil, 'AHU-1')
    })
    expect(screen.getByTestId('json-output').textContent).toContain('AHU-1')
    expect(screen.getByTestId('json-output').textContent).toBe(expected())
    act(() => useFluidStore.getState().deleteObject(coil))
    expect(screen.getByTestId('json-output').textContent).toBe(expected())
  })

  it('copies the JSON text', async () => {
    const user = userEvent.setup()
    useFluidStore.getState().addComponent('chiller', { x: 0, y: 0 })
    render(<JsonView />)
    const spy = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(spy).toHaveBeenCalledWith(expected())
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
  })
})
