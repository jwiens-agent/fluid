/** V2.1.1-T10 tester cases for the Inspector (criteria 3 and 5). */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Inspector } from './Inspector'

const st = () => useFluidStore.getState()
const typeField = () => screen.getByRole('combobox', { name: 'Type' }) as HTMLSelectElement
const offered = () => Array.from(typeField().options, (o) => o.value)
beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
})

it('every placed type, single and multi, offers only the types of the current view', () => {
  const water = ['boiler', 'chiller', 'coil'] as const
  render(<Inspector />)
  water.forEach((type, i) => {
    let ids: string[] = []
    act(() => {
      ids = [0, 20].map((x) => st().addObject(type, { x: x + 10, y: 10 + i * 10 }))
      st().setSelection([ids[0]])
    })
    expect(offered()).toEqual(water)
    act(() => st().setSelection(ids))
    expect(offered()).toEqual(water)
  })
  act(() => st().setView('airside'))
  for (const [type, y] of [['room', 60], ['coil', 70]] as const) {
    act(() => st().setSelection([st().addObject(type, { x: 10, y })]))
    expect(offered()).toEqual(['room', 'coil'])
  }
})

it('a component selected with a pipe has no Type dropdown', () => {
  const id = st().addObject('boiler', { x: 10, y: 10 })
  st().resetDocument({ ...st().doc, pipes: [{ id: 'P1', route: [{ x: 2, y: 2 }, { x: 8, y: 2 }] }] })
  st().setSelection([id, 'P1'])
  render(<Inspector />)
  expect(screen.queryByRole('combobox', { name: 'Type' })).toBeNull()
})

it('an invalid draft does not carry over to the new type', async () => {
  const user = userEvent.setup()
  st().setSelection([st().addObject('boiler', { x: 10, y: 10 })])
  render(<Inspector />)
  const supply = screen.getByLabelText(/supply temperature/i)
  await user.clear(supply)
  await user.type(supply, '9999')
  await user.tab()
  await user.selectOptions(typeField(), 'chiller')
  expect(screen.getByLabelText(/supply temperature/i)).toHaveValue('44')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('a name typed just before the change is kept on the new component', async () => {
  const user = userEvent.setup()
  st().setSelection([st().addObject('boiler', { x: 10, y: 10 })])
  render(<Inspector />)
  await user.type(screen.getByLabelText('Name'), 'Lead')
  await user.selectOptions(typeField(), 'chiller')
  expect(st().doc.components[0]).toMatchObject({ id: 'CH1', name: 'Lead' })
})
