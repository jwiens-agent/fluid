/** V2.1.1-T10 tester cases (R26.4, L77, L78, R25, R30, 70.3). */
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { parseDrawing } from './checkDrawing'
import { connectByGeometry } from './connect'
import { KINDS, type KindId } from './kinds'
import type { Pipe, SystemDescription } from './schema'
import { unplacedCoils, viewDoc, type View } from './views'

const st = () => useFluidStore.getState()
beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
})

const clone = () => structuredClone(st().doc)
const refs = (ps: Pipe[] | undefined) => (ps ?? []).flatMap((p) => [p.a?.id, p.b?.id]).filter(Boolean)

/** No pipe or duct names a component that has no place in that network's view (or no longer exists). */
function expectNoDanglingRefs(doc: SystemDescription) {
  const water = new Set([...viewDoc(doc, 'water').components.map((c) => c.id), ...doc.nodes.map((n) => n.id)])
  const air = new Set([...viewDoc(doc, 'airside').components.map((c) => c.id), ...(doc.duct_nodes ?? []).map((n) => n.id)])
  for (const id of refs(doc.pipes)) expect(water).toContain(id)
  for (const id of refs(doc.ducts)) expect(air).toContain(id)
}

/** One component at (10,10) in `view`, with a route on each of its two connectors. */
function setup(view: View, from: KindId) {
  st().setView(view)
  const id = st().addObject(from, { x: 10, y: 10 })
  st().rename(id, 'Keep me')
  st().setColor([id], '#0a0b0c')
  const routes: Pipe[] = [
    { id: view === 'water' ? 'P1' : 'D1', route: [{ x: 8, y: 10 }, { x: 2, y: 10 }] },
    { id: view === 'water' ? 'P2' : 'D2', route: [{ x: 12, y: 10 }, { x: 18, y: 10 }] },
  ]
  st().resetDocument(connectByGeometry({ ...st().doc, ...(view === 'water' ? { pipes: routes } : { ducts: routes }) }))
  return id
}

const PAIRS: [View, KindId, KindId][] = [
  ['water', 'boiler', 'chiller'], ['water', 'boiler', 'coil'],
  ['water', 'chiller', 'boiler'], ['water', 'chiller', 'coil'],
  ['water', 'coil', 'boiler'], ['water', 'coil', 'chiller'],
  ['airside', 'room', 'coil'], ['airside', 'coil', 'room'],
]

describe.each(PAIRS)('%s view: %s → %s', (view, from, to) => {
  it('gives a new prefixed id, L86 defaults, keeps identity and connections; undo/redo are exact', () => {
    const id = setup(view, from)
    const network = () => (view === 'water' ? st().doc.pipes : st().doc.ducts!)
    expect(refs(network())).toEqual([id, id])
    const ports = network().map((p) => p.a?.port)
    st().setSelection([id])
    const before = clone()
    const steps = st().history.past.length

    st().changeType([id], to)
    const fresh = `${KINDS[to].prefix}1`
    expect(st().selection).toEqual([fresh])
    expect(st().history.past).toHaveLength(steps + 1)
    const shown = viewDoc(st().doc, view).components
    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({ id: fresh, type: to, name: 'Keep me', color: '#0a0b0c', position: { x: 10, y: 10 } })
    expect(shown[0].parameters).toEqual(KINDS[to].defaults())
    expect(refs(network())).toEqual([fresh, fresh])
    expect(network().map((p) => p.a?.port)).toEqual(ports)
    const other: View = view === 'water' ? 'airside' : 'water'
    expect(unplacedCoils(st().doc, other).map((c) => c.id)).toEqual(to === 'coil' ? [fresh] : [])
    expect(viewDoc(st().doc, other).components).toEqual([])
    expectNoDanglingRefs(st().doc)
    expect(parseDrawing(st().doc).ok).toBe(true)

    const after = clone()
    st().undo()
    expect(st().doc).toEqual(before)
    expectNoDanglingRefs(st().doc)
    st().redo()
    expect(st().doc).toEqual(after)
    expectNoDanglingRefs(st().doc)
  })
})

describe('multi-select, id numbering and placement', () => {
  it('rooms → coils → unplaced in Water, one step, no pipes on them after undo and redo', () => {
    st().setView('airside')
    const rooms = [10, 30, 50].map((x) => st().addObject('room', { x, y: 10 }))
    st().resetDocument(st().doc)
    const before = clone()
    st().changeType(rooms, 'coil')
    expect(st().selection).toEqual(['C1', 'C2', 'C3'])
    expect(unplacedCoils(st().doc, 'water').map((c) => c.id)).toEqual(['C1', 'C2', 'C3'])
    expect(st().history.past).toHaveLength(1)
    const after = clone()
    st().undo()
    expect(st().doc).toEqual(before)
    st().redo()
    expect(st().doc).toEqual(after)
    expectNoDanglingRefs(st().doc)
    st().changeType(['C1', 'C2', 'C3'], 'room')
    expect(st().doc.components).toEqual([])
    expect(st().selection).toEqual(['R1', 'R2', 'R3'])
  })

  it('takes the next free number and does not renumber bystanders', () => {
    const a = st().addObject('chiller', { x: 10, y: 10 })
    const b = st().addObject('boiler', { x: 30, y: 10 })
    st().changeType([b], 'chiller')
    expect(st().doc.components.map((c) => c.id)).toEqual([a, 'CH2'])
  })

  it('a Direct load coil in Water can change type', () => {
    const c = st().addObject('coil', { x: 10, y: 10 })
    st().setCoilType([c], 'direct_load')
    st().changeType([c], 'boiler')
    expect(st().doc.components).toEqual([{ id: 'B1', type: 'boiler', position: { x: 10, y: 10 }, parameters: KINDS.boiler.defaults() }])
  })
})

/*
 * R26.4 / criterion 1: a pipe or duct stays on its connector when the new type has a connector at
 * the same grid point. 70.3 rule B allows a second target on that point (R30.5): the stored
 * reference says which one the section is on.
 */
describe('a type change keeps a connection on a point shared with a second connector (70.3 rule B)', () => {
  it('Water: boiler → chiller keeps P1 on the new id', () => {
    st().addObject('boiler', { x: 10, y: 10 })
    st().resetDocument({ ...st().doc, pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, route: [{ x: 12, y: 10 }, { x: 12, y: 4 }] }] })
    st().addObject('boiler', { x: 14, y: 10 }) // B2.in lands on B1.out
    expect(st().doc.pipes[0].a).toEqual({ id: 'B1', port: 'out' })
    st().changeType(['B1'], 'chiller')
    expect(st().doc.pipes[0].a).toEqual({ id: 'CH1', port: 'out' })
  })

  it('Airside: room → coil keeps D1 on the new id', () => {
    st().setView('airside')
    st().addObject('room', { x: 10, y: 10 })
    st().resetDocument({ ...st().doc, ducts: [{ id: 'D1', a: { id: 'R1', port: 'out' }, route: [{ x: 12, y: 10 }, { x: 12, y: 4 }] }] })
    st().addObject('room', { x: 14, y: 10 })
    expect(st().doc.ducts![0].a).toEqual({ id: 'R1', port: 'out' })
    st().changeType(['R1'], 'coil')
    expect(st().doc.ducts![0].a).toEqual({ id: 'C1', port: 'out' })
  })
})

describe('round 2: repeated type changes on a shared connector point (70.3 rule B)', () => {
  it.each([
    { view: 'water', from: 'boiler', chain: ['chiller', 'coil', 'boiler'] },
    { view: 'airside', from: 'room', chain: ['coil', 'room', 'coil'] },
  ] as const)('$view: the route stays on component 2 through $chain and every step undoes exactly', ({ view, from, chain }) => {
    st().setView(view)
    const first = st().addObject(from, { x: 10, y: 10 })
    const second = st().addObject(from, { x: 14, y: 10 }) // second.in on first.out
    const net = view === 'water' ? 'pipes' : 'ducts'
    const route: Pipe = { id: view === 'water' ? 'P1' : 'D1', a: { id: second, port: 'in' }, route: [{ x: 12, y: 10 }, { x: 12, y: 4 }] }
    st().resetDocument({ ...st().doc, [net]: [route] })
    const states = [clone()]
    let id: string = second
    for (const to of chain) {
      st().changeType([id], to)
      id = st().selection[0]
      expect(st().doc[net]![0].a).toEqual({ id, port: 'in' })
      expect(st().doc[net]![0].route).toEqual(route.route)
      expectNoDanglingRefs(st().doc)
      expect(viewDoc(st().doc, view).components.map((c) => c.id)).toContain(first)
      states.push(clone())
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      st().undo()
      expect(st().doc).toEqual(states[i])
    }
    for (let i = 1; i <= chain.length; i++) {
      st().redo()
      expect(st().doc).toEqual(states[i])
    }
  })
})
