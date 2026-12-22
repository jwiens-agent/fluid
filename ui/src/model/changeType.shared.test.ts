/** V2.1.1-T10 fix round 1: type changes on a grid point shared by several connectors (R26.4, L78, 70.3 rule B). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { parseDrawing } from './checkDrawing'
import { KINDS, type KindId } from './kinds'
import type { Pipe } from './schema'
import type { View } from './views'

const st = () => useFluidStore.getState()
beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
})
afterEach(() => vi.restoreAllMocks())

const routes = (view: View): Pipe[] => (view === 'water' ? st().doc.pipes : st().doc.ducts!)
function load(view: View, pipes: Pipe[]) {
  st().resetDocument({ ...st().doc, [view === 'water' ? 'pipes' : 'ducts']: pipes })
}

/** Change the type; check one history step, unchanged routes, a valid file, and exact undo and redo. */
function change(ids: string[], to: KindId) {
  const before = structuredClone(st().doc)
  const steps = st().history.past.length
  st().changeType(ids, to)
  const after = structuredClone(st().doc)
  expect(st().history.past).toHaveLength(steps + 1)
  for (const net of ['pipes', 'ducts'] as const) {
    expect(after[net]!.map((p) => [p.id, p.route])).toEqual(before[net]!.map((p) => [p.id, p.route]))
  }
  expect(parseDrawing(after)).toMatchObject({ ok: true, doc: after })
  st().undo()
  expect(st().doc).toEqual(before)
  st().redo()
  expect(st().doc).toEqual(after)
}

describe.each([
  { view: 'water', from: 'boiler', to: 'chiller', old: 'B', fresh: 'CH' },
  { view: 'water', from: 'coil', to: 'boiler', old: 'C', fresh: 'B' },
  { view: 'airside', from: 'room', to: 'coil', old: 'R', fresh: 'C' },
  { view: 'airside', from: 'coil', to: 'room', old: 'C', fresh: 'R' },
] as const)('$view: $from → $to on shared points', ({ view, from, to, old, fresh }) => {
  /** 1 at x=10 and 2 at x=14 share (12,10): 1.out and 2.in. 3 at x=30 and 4 at x=34 share (32,10). */
  function setup() {
    st().setView(view)
    for (const x of [10, 14, 30, 34]) st().addObject(from, { x, y: 10 })
    load(view, [{
      id: view === 'water' ? 'P1' : 'D1',
      a: { id: `${old}1`, port: 'out' },
      b: { id: `${old}4`, port: 'in' },
      route: [{ x: 12, y: 10 }, { x: 12, y: 4 }, { x: 32, y: 4 }, { x: 32, y: 10 }],
    }])
  }

  it('multi-select: both ends of one route follow their own component to its new id', () => {
    setup()
    change([`${old}1`, `${old}4`], to)
    expect(routes(view)[0].a).toEqual({ id: `${fresh}1`, port: 'out' })
    expect(routes(view)[0].b).toEqual({ id: `${fresh}2`, port: 'in' })
  })

  it('multi-select: every component changed, each end keeps its own side of the shared point', () => {
    setup()
    change([1, 2, 3, 4].map((n) => `${old}${n}`), to)
    expect(routes(view)[0].a).toEqual({ id: `${fresh}1`, port: 'out' })
    expect(routes(view)[0].b).toEqual({ id: `${fresh}4`, port: 'in' })
  })

  it('the other component on the point changes: the route stays on the unchanged one', () => {
    setup()
    change([`${old}2`, `${old}3`], to)
    expect(routes(view)[0].a).toEqual({ id: `${old}1`, port: 'out' })
    expect(routes(view)[0].b).toEqual({ id: `${old}4`, port: 'in' })
  })
})

describe('no matching connector after the change', () => {
  // Every real type has both connectors in its views, so this case narrows the registry entry.
  it('the new type lacks the port: a lone end opens, a shared end re-derives, no route is deleted', () => {
    st().addObject('boiler', { x: 10, y: 10 })
    st().addObject('boiler', { x: 30, y: 10 })
    st().addObject('boiler', { x: 34, y: 10 }) // B3.in on B2.out
    load('water', [
      { id: 'P1', a: { id: 'B1', port: 'out' }, route: [{ x: 12, y: 10 }, { x: 12, y: 4 }] },
      { id: 'P2', a: { id: 'B2', port: 'out' }, route: [{ x: 32, y: 10 }, { x: 32, y: 4 }] },
      { id: 'P3', a: { id: 'B1', port: 'in' }, route: [{ x: 8, y: 10 }, { x: 2, y: 10 }] },
    ])
    vi.spyOn(KINDS.chiller, 'connectors').mockImplementation((view) => (view === 'water' ? ['in'] : []))
    change(['B1', 'B2'], 'chiller')
    expect(st().doc.pipes.map((p) => p.a)).toEqual([undefined, { id: 'B3', port: 'in' }, { id: 'CH1', port: 'in' }])
  })

  it.each([
    { view: 'water', to: 'chiller', kept: 'CH1' },
    { view: 'airside', to: 'room', kept: 'R1' },
  ] as const)('a coil changed in $view leaves the other view: its ends there open or re-derive', ({ view, to, kept }) => {
    const [a, b] = [10, 14].map((x) => st().addObject('coil', { x, y: 10 })) // C1.out on C2.in
    st().setView('airside')
    st().placeCoil(a, { x: 10, y: 10 })
    st().placeCoil(b, { x: 14, y: 10 })
    const net = (p: string): Pipe[] => [
      { id: `${p}1`, a: { id: a, port: 'out' }, route: [{ x: 12, y: 10 }, { x: 12, y: 4 }] },
      { id: `${p}2`, a: { id: a, port: 'in' }, route: [{ x: 8, y: 10 }, { x: 2, y: 10 }] },
    ]
    st().resetDocument({ ...st().doc, pipes: net('P'), ducts: net('D') })
    st().setView(view)
    change([a], to)
    const other = view === 'water' ? 'airside' : 'water'
    expect(routes(view).map((p) => p.a)).toEqual([{ id: kept, port: 'out' }, { id: kept, port: 'in' }])
    expect(routes(other).map((p) => p.a)).toEqual([{ id: b, port: 'in' }, undefined])
  })
})
