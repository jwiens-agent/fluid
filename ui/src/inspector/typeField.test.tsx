import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Inspector } from './Inspector'
import { unplacedCoils } from '../model/views'

const st = () => useFluidStore.getState()
const typeField = () => screen.getByRole('combobox', { name: 'Type' })
beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
})

it('Water only offers boiler, chiller, coil; boiler → coil uses a new id and shows separate Coil type', async () => {
  const user = userEvent.setup()
  const id = st().addObject('boiler', { x: 10, y: 10 })
  st().setSelection([id])
  render(<Inspector />)
  expect(Array.from((typeField() as HTMLSelectElement).options, (o) => o.value)).toEqual(['boiler', 'chiller', 'coil'])
  await user.selectOptions(typeField(), 'coil')
  expect(screen.getByTestId('inspector-id')).toHaveTextContent('C1')
  expect(typeField()).toHaveValue('coil')
  expect(screen.getByLabelText('Coil type')).toHaveValue('air_side')
  expect(unplacedCoils(st().doc, 'airside').map((c) => c.id)).toEqual(['C1'])
})

it('Airside only offers room, coil; room → coil waits in Water, and coil → room removes Water placement', async () => {
  const user = userEvent.setup()
  st().setView('airside')
  const id = st().addObject('room', { x: 10, y: 10 })
  st().setSelection([id])
  render(<Inspector />)
  expect(Array.from((typeField() as HTMLSelectElement).options, (o) => o.value)).toEqual(['room', 'coil'])
  await user.selectOptions(typeField(), 'coil')
  expect(st().doc.components[0].id).toBe('C1')
  expect(unplacedCoils(st().doc, 'water').map((c) => c.id)).toEqual(['C1'])
  act(() => { st().setView('water'); st().placeCoil('C1', { x: 30, y: 30 }); st().setView('airside'); st().setSelection(['C1']) })
  await user.selectOptions(typeField(), 'room')
  expect(st().doc.components).toEqual([])
  expect(st().doc.rooms[0].id).toBe('R1')
})

it('three boilers change together in one undo step; a mixed selection has no Type', async () => {
  const user = userEvent.setup()
  const ids = [10, 20, 30].map((x) => st().addObject('boiler', { x, y: 10 }))
  st().resetDocument(st().doc)
  st().setSelection(ids)
  render(<Inspector />)
  await user.selectOptions(typeField(), 'chiller')
  expect(st().selection).toEqual(['CH1', 'CH2', 'CH3'])
  expect(st().history.past).toHaveLength(1)
  act(() => { st().addObject('coil', { x: 50, y: 10 }); st().setSelection(['CH1', 'C1']) })
  expect(screen.queryByRole('combobox', { name: 'Type' })).toBeNull()
})

it('homogeneous Air side and mixed-subtype coil selections offer Type without enabling multi-parameter edits', async () => {
  const user = userEvent.setup()
  const ids = [10, 20].map((x) => st().addObject('coil', { x, y: 10 }))
  st().setSelection(ids)
  render(<Inspector />)
  expect(typeField()).toHaveValue('coil')
  expect(screen.queryByLabelText('Leaving air temperature (F)')).toBeNull()
  act(() => st().setCoilType([ids[0]], 'direct_load'))
  expect(typeField()).toHaveValue('coil')
  await user.selectOptions(typeField(), 'chiller')
  expect(st().doc.components.map((c) => c.type)).toEqual(['chiller', 'chiller'])
})

it('Water coil → chiller keeps its pipe and opens its duct without deleting either route', async () => {
  const user = userEvent.setup()
  const coil = st().addObject('coil', { x: 10, y: 10 })
  st().setView('airside')
  st().placeCoil(coil, { x: 30, y: 20 })
  st().resetDocument({ ...st().doc,
    pipes: [{ id: 'P1', route: [{ x: 8, y: 10 }, { x: 2, y: 10 }] }],
    ducts: [{ id: 'D1', route: [{ x: 28, y: 20 }, { x: 22, y: 20 }] }],
  })
  st().setView('water')
  st().setSelection([coil])
  render(<Inspector />)
  await user.selectOptions(typeField(), 'chiller')
  expect(st().doc.pipes[0].a).toEqual({ id: 'CH1', port: 'in' })
  expect(st().doc.ducts).toEqual([{ id: 'D1', route: [{ x: 28, y: 20 }, { x: 22, y: 20 }] }])
  expect(st().doc.components[0].type).toBe('chiller')
})

it('unplaced coils, pipes and junctions have no Type dropdown', () => {
  st().addObject('coil', { x: 10, y: 10 })
  st().setView('airside')
  st().setSelection(['C1'])
  render(<Inspector />)
  expect(screen.queryByRole('combobox', { name: 'Type' })).toBeNull()
  act(() => { st().addObject('junction', { x: 30, y: 10 }) })
  expect(screen.queryByRole('combobox', { name: 'Type' })).toBeNull()
  act(() => {
    st().resetDocument({ ...st().doc, ducts: [{ id: 'D1', route: [{ x: 2, y: 2 }, { x: 8, y: 2 }] }] })
    st().setSelection(['D1'])
  })
  expect(screen.queryByRole('combobox', { name: 'Type' })).toBeNull()
})
