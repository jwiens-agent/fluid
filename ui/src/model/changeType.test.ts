import { beforeEach, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { KINDS } from './kinds'
import { parseDrawing } from './checkDrawing'
import { changeType } from './ops'
import { unplacedCoils, viewDoc } from './views'

const st = () => useFluidStore.getState()
beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
})

it('boiler → coil preserves identity fields and matching geometry, uses defaults and undoes exactly', () => {
  const id = st().addObject('boiler', { x: 10, y: 10 })
  st().rename(id, 'Named source')
  st().setColor([id], '#123456')
  st().setConnectorLayout([id], { switched: true })
  const old = st().doc.components[0]
  st().resetDocument({ ...st().doc, pipes: [
    { id: 'P1', route: [{ x: 8, y: 10 }, { x: 2, y: 10 }] },
    { id: 'P2', route: [{ x: 10, y: 8 }, { x: 10, y: 2 }] },
  ] })
  const before = structuredClone(st().doc)
  st().changeType([id], 'coil')
  expect(st().selection).toEqual(['C1'])
  expect(st().doc.components[0]).toEqual({ ...old, id: 'C1', type: 'coil', parameters: KINDS.coil.defaults() })
  expect(unplacedCoils(st().doc, 'airside').map((c) => c.id)).toEqual(['C1'])
  expect(st().doc.pipes).toHaveLength(2)
  expect(st().doc.pipes[0].a).toEqual({ id: 'C1', port: 'out' })
  expect(st().doc.pipes[1].a).toBeUndefined()
  expect(st().history.past).toHaveLength(1)
  const after = structuredClone(st().doc)
  expect(parseDrawing(after).ok).toBe(true)
  st().undo()
  expect(st().doc).toEqual(before)
  st().redo()
  expect(st().doc).toEqual(after)
})

for (const view of ['water', 'airside'] as const) {
  it(`coil leaves ${view}'s opposite view with open routes, and undo/redo restores snapshots`, () => {
    const coil = st().addObject('coil', { x: 10, y: 10 })
    st().setView('airside')
    st().placeCoil(coil, { x: 30, y: 20 })
    st().setConnectorLayout([coil], { sides: 'top-bottom' })
    st().setConnectorLayout([coil], { switched: true })
    st().resetDocument({ ...st().doc,
      pipes: [{ id: 'P1', route: [{ x: 8, y: 10 }, { x: 2, y: 10 }] }],
      ducts: [{ id: 'D1', route: [{ x: 30, y: 19 }, { x: 30, y: 12 }] }],
    })
    st().setView(view)
    const before = structuredClone(st().doc)
    st().changeType([coil], view === 'water' ? 'chiller' : 'room')
    const after = structuredClone(st().doc)
    expect(after.components.some((c) => c.type === 'coil')).toBe(false)
    expect(after.pipes).toHaveLength(1)
    expect(after.ducts).toHaveLength(1)
    expect(after.pipes[0].route).toEqual(before.pipes[0].route)
    expect(after.ducts[0].route).toEqual(before.ducts[0].route)
    const retained = view === 'water' ? after.pipes[0] : after.ducts[0]
    const opened = view === 'water' ? after.ducts[0] : after.pipes[0]
    expect(retained.a).toEqual({ id: view === 'water' ? 'CH1' : 'R1', port: view === 'water' ? 'in' : 'out' })
    expect(opened.a).toBeUndefined()
    expect(viewDoc(after, view).components[0].parameters).toEqual(KINDS[view === 'water' ? 'chiller' : 'room'].defaults())
    expect(parseDrawing(after).ok).toBe(true)
    st().undo()
    expect(st().doc).toEqual(before)
    st().redo()
    expect(st().doc).toEqual(after)
  })
}

it('Airside room → coil keeps air layout but is unplaced in Water, reserving ids across all arrays', () => {
  st().addObject('coil', { x: 50, y: 40 })
  st().setView('airside')
  const room = st().addObject('room', { x: 10, y: 10 })
  st().rename(room, 'Study')
  st().setColor([room], '#abcdef')
  st().setConnectorLayout([room], { sides: 'top' })
  st().setConnectorLayout([room], { switched: true })
  const before = structuredClone(st().doc)
  const pure = changeType(before, 'airside', [room], 'coil')
  expect(before).toEqual(st().doc)
  expect(pure.ids).toEqual(['C2'])
  st().changeType([room], 'coil')
  const coil = st().doc.components.find((c) => c.id === 'C2')!
  expect(coil).toEqual({ id: 'C2', type: 'coil', name: 'Study', color: '#abcdef',
    airside: { position: { x: 10, y: 10 }, connectors: { sides: 'top', switched: true } },
    parameters: KINDS.coil.defaults(),
  })
  expect(unplacedCoils(st().doc, 'water').map((c) => c.id)).toEqual(['C2'])
  expect(st().doc.pipes.some((p) => p.a?.id === 'C2' || p.b?.id === 'C2')).toBe(false)
  expect(st().doc.rooms).toEqual([])
  st().undo()
  expect(st().doc).toEqual(before)
})

it('three boilers → chillers is one undo step, with exact whole-document restoration', () => {
  const ids = [10, 20, 30].map((x) => st().addObject('boiler', { x, y: 10 }))
  ids.forEach((id, i) => {
    st().rename(id, `Boiler ${i}`)
    st().updateParameters(id, { supply_temp_f: 120 + i })
  })
  st().resetDocument(st().doc)
  const before = structuredClone(st().doc)
  st().changeType(ids, 'chiller')
  expect(st().selection).toEqual(['CH1', 'CH2', 'CH3'])
  expect(st().doc.components.map((c) => c.parameters)).toEqual(ids.map(() => KINDS.chiller.defaults()))
  expect(st().history.past).toHaveLength(1)
  const after = structuredClone(st().doc)
  st().undo()
  expect(st().doc).toEqual(before)
  st().redo()
  expect(st().doc).toEqual(after)
})

it('same type, mixed selection, unknown or duplicate ids, wrong-view and unplaced requests are no-ops', () => {
  const boiler = st().addObject('boiler', { x: 10, y: 10 })
  const coil = st().addObject('coil', { x: 30, y: 10 })
  const before = st().doc
  for (const [ids, type, view] of [
    [[boiler], 'boiler', 'water'], [[boiler, coil], 'chiller', 'water'],
    [['missing'], 'chiller', 'water'], [[boiler, boiler], 'chiller', 'water'],
    [[boiler], 'room', 'water'], [[coil], 'room', 'airside'], [[], 'coil', 'water'],
  ] as const) {
    expect(changeType(before, view, ids, type).doc).toBe(before)
  }
})
