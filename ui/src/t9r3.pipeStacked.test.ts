// V2.1.1-T9 fix round 3 (L90, rule B): the pipe and duct tool commits an end
// drawn onto a stacked point (two or more connectors or junctions) with no
// reference, at the start and at the finish, whatever the component order.
import { beforeEach, describe, expect, it } from 'vitest'
import { portAnchor } from './model/geometry'
import type { CoilComponent, GridPoint, SystemDescription } from './model/schema'
import { EMPTY_DOC, useFluidStore } from './store'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const P = (x: number, y: number): GridPoint => ({ x, y })

const boiler = (id: string, x: number, y: number) => ({ id, type: 'boiler', position: P(x, y), parameters: { supply_temp_f: 180 } })
const dcoil = (id: string, x: number, y: number) => ({
  id, type: 'coil', position: P(x, y), airside: { position: P(x, y + 100) },
  parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' },
})
const airCoil = (id: string, ax: number, ay: number) =>
  ({
    id, type: 'coil', position: P(ax, ay - 100), airside: { position: P(ax, ay) },
    parameters: { coil_type: 'air_side', mode: 'heating', leaving_air_temp_f: 100, nominal: { capacity_btu_hr: 60000, water_gpm: 12, air_cfm: 2500, entering_water_temp_f: 180, entering_air_temp_f: 60 }, configuration: 'counter_flow', r_nominal: 0.6666666666666666, n_w: 0.85, n_a: 0.8 },
  }) as unknown as CoilComponent
const doc = (over: Record<string, unknown>): SystemDescription =>
  ({ ...EMPTY_DOC, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [], ...over }) as unknown as SystemDescription

/** B1.out and B2.in are both on (12,10); B3.out is on (12,0). The two orders of the stacked pair. */
const orders: [string, () => unknown[]][] = [
  ['B3,B1,B2', () => [boiler('B3', 10, 0), boiler('B1', 10, 10), dcoil('B2', 14, 10)]],
  ['B3,B2,B1', () => [boiler('B3', 10, 0), dcoil('B2', 14, 10), boiler('B1', 10, 10)]],
]

beforeEach(() => {
  st().setView('water')
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
  st().setGesture(null)
  st().showNotice(null)
  st().setTool({ kind: 'pipe', draft: null })
})

describe.each(orders)('stacked point, water, components %s', (_name, comps) => {
  it('the anchors really coincide', () => {
    const c = comps() as SystemDescription['components']
    const b1 = c.find((x) => x.id === 'B1')!
    const b2 = c.find((x) => x.id === 'B2')!
    expect(portAnchor(b1, 'out')).toEqual(P(12, 10))
    expect(portAnchor(b2, 'in')).toEqual(P(12, 10))
  })

  it('finish: the end commits with b open, one undo step, the other end connected', () => {
    st().resetDocument(doc({ components: comps() }))
    const before = past()
    st().pipeClick(P(12, 0))
    st().pipeClick(P(12, 10))
    expect(past()).toBe(before + 1)
    const p = st().doc.pipes.at(-1)!
    expect(p.a).toEqual({ id: 'B3', port: 'out' })
    expect(p.b).toBeUndefined()
    expect(st().notice).toBeNull()
    st().undo()
    expect(st().doc.pipes).toHaveLength(0)
  })

  it('start: the end commits with a open', () => {
    st().resetDocument(doc({ components: comps() }))
    st().pipeClick(P(12, 10))
    st().pipeClick(P(12, 20))
    st().pipeEscape()
    const p = st().doc.pipes.at(-1)!
    expect(p.a).toBeUndefined()
    expect(p.b).toBeUndefined()
    expect(p.route[0]).toEqual(P(12, 10))
  })

  it('a stacked port already used by another pipe: still commits open, no refusal', () => {
    st().resetDocument(
      doc({ components: comps(), pipes: [{ id: 'P9', a: { id: 'B1', port: 'out' }, route: [P(12, 10), P(12, 4)] }] }),
    )
    // finish at the stacked point (the draft comes from the free B3.out)
    st().pipeClick(P(12, 0))
    st().pipeClick(P(12, 10))
    expect(st().notice).toBeNull()
    expect(st().doc.pipes.find((p) => p.id !== 'P9')!.b).toBeUndefined()
    // start at the stacked point
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick(P(12, 10))
    expect(st().notice).toBeNull()
    st().pipeClick(P(12, 20))
    st().pipeEscape()
    expect(st().doc.pipes.at(-1)!.a).toBeUndefined()
    expect(st().doc.pipes.find((p) => p.id === 'P9')!.a).toEqual({ id: 'B1', port: 'out' })
  })

})

describe('stacked point made of exactly one connector and one junction (T9 r4)', () => {
  // B1.out and J1 are both on (12,10); no B2. Fails when targetCountAt stops counting junctions.
  const one = () => doc({ components: [boiler('B3', 10, 0), boiler('B1', 10, 10)], nodes: [{ id: 'J1', position: P(12, 10) }] })

  it('finish: the end is open and nothing is split', () => {
    st().resetDocument(one())
    st().pipeClick(P(12, 0))
    st().pipeClick(P(12, 10))
    expect(st().notice).toBeNull()
    expect(st().doc.nodes).toHaveLength(1)
    expect(st().doc.pipes).toHaveLength(1)
    expect(st().doc.pipes[0].a).toEqual({ id: 'B3', port: 'out' })
    expect(st().doc.pipes[0].b).toBeUndefined()
  })

  it('start: the end is open and nothing is split', () => {
    st().resetDocument(one())
    st().pipeClick(P(12, 10))
    st().pipeClick(P(12, 20))
    st().pipeEscape()
    expect(st().doc.nodes).toHaveLength(1)
    expect(st().doc.pipes).toHaveLength(1)
    expect(st().doc.pipes[0].a).toBeUndefined()
    expect(st().doc.pipes[0].b).toBeUndefined()
  })
})

describe('stacked point, controls', () => {
  it('a single free connector still connects', () => {
    st().resetDocument(doc({ components: [boiler('B3', 10, 0), boiler('B1', 10, 10)] }))
    st().pipeClick(P(12, 0))
    st().pipeClick(P(12, 10))
    const p = st().doc.pipes.at(-1)!
    expect(p.a).toEqual({ id: 'B3', port: 'out' })
    expect(p.b).toEqual({ id: 'B1', port: 'out' })
  })

  it('a landing in the middle of a pipe still makes a junction', () => {
    st().resetDocument(
      doc({
        components: [boiler('B3', 10, 0), boiler('B1', 10, 10), dcoil('B2', 14, 10)],
        pipes: [{ id: 'P9', a: { id: 'B1', port: 'out' }, route: [P(12, 10), P(12, 30)] }],
      }),
    )
    st().pipeClick(P(12, 0))
    st().pipeClick(P(12, 20))
    expect(st().doc.nodes).toHaveLength(1)
    expect(st().doc.pipes.at(-1)!.b).toEqual({ id: st().doc.nodes[0].id })
  })
})

describe('stacked point, Airside duct', () => {
  // C1.out airside and C2.in airside are both on (12,130); C3.out airside is on (12,100)
  it.each([
    ['C3,C1,C2', () => [airCoil('C3', 10, 100), airCoil('C1', 10, 130), airCoil('C2', 14, 130)]],
    ['C3,C2,C1', () => [airCoil('C3', 10, 100), airCoil('C2', 14, 130), airCoil('C1', 10, 130)]],
  ] as [string, () => CoilComponent[]][])('finish and start of a duct are open, components %s', (_n, comps) => {
    st().resetDocument(doc({ components: comps() }))
    st().setView('airside')
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick(P(12, 100))
    st().pipeClick(P(12, 130))
    const d = st().doc.ducts!.at(-1)!
    expect(d.a).toEqual({ id: 'C3', port: 'out' })
    expect(d.b).toBeUndefined()
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick(P(12, 130))
    st().pipeClick(P(12, 150))
    st().pipeEscape()
    expect(st().doc.ducts!.at(-1)!.a).toBeUndefined()
  })
})
