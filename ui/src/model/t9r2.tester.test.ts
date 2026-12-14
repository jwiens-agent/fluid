// T9 fix round 2 tester: independent checks of whole-route move (70.3.3) and rule B (tie-break).
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { connectByGeometry } from './connect'
import { portAnchor } from './geometry'
import { settle } from './lens'
import { moveObjects, moveSelected } from './routing'
import type { GridPoint, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const base = (over: Record<string, unknown>): SystemDescription =>
  ({ version: 3, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [], ...over }) as unknown as SystemDescription
const boiler = (id: string, x: number, y: number) => ({ id, type: 'boiler', position: P(x, y), parameters: { supply_temp_f: 180 } })
const dcoil = (id: string, x: number, y: number) => ({
  id, type: 'coil', position: P(x, y), airside: { position: P(x, y + 30) },
  parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' },
})
const pipe = (d: SystemDescription, id: string) => d.pipes.find((p) => p.id === id)!

describe('T9 r2 tester: 70.3.3 whole route', () => {
  const arch = () =>
    base({
      components: [boiler('B1', 10, 10), dcoil('C1', 30, 10)],
      pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [P(12, 10), P(28, 10)] }],
    })
  it("architect's repro: ['B1','P1'] by (0,3) gives a straight translated route, a kept, b open (both APIs)", () => {
    const d = arch()
    const m = moveObjects(d, ['B1', 'P1'], P(0, 3))
    expect(pipe(m, 'P1').route).toEqual([P(12, 13), P(28, 13)])
    expect(pipe(m, 'P1').a).toEqual({ id: 'B1', port: 'out' })
    expect(pipe(m, 'P1').b).toBeUndefined()
    const s = moveSelected(d, ['B1', 'P1'], [], P(0, 3))
    expect(s.refused).toBe(false)
    expect(s.doc).toEqual(m)
  })
  it('control: only the component selected leaves the pipe in place; a unselected-everything move is a no-op', () => {
    const d = arch()
    const m = moveObjects(d, ['B1'], P(0, 3))
    expect(pipe(m, 'P1').route[0]).toEqual(P(12, 10))
    expect(pipe(m, 'P1').a).toBeUndefined()
    expect(moveObjects(d, ['P1', 'B1', 'C1'], P(0, 3)).pipes[0].route).toEqual([P(12, 13), P(28, 13)])
    expect(moveObjects(d, ['P1', 'B1', 'C1'], P(0, 3)).pipes[0].a).toEqual({ id: 'B1', port: 'out' })
    expect(moveObjects(d, ['P1', 'B1', 'C1'], P(0, 3)).pipes[0].b).toEqual({ id: 'C1', port: 'in' })
  })
  it('selected pipe alone, both ends on unselected components: translates, both ends open', () => {
    const m = moveObjects(arch(), ['P1'], P(2, 0))
    expect(pipe(m, 'P1').route).toEqual([P(14, 10), P(30, 10)])
    expect(pipe(m, 'P1').a).toBeUndefined()
    expect(pipe(m, 'P1').b).toBeUndefined()
  })
})

describe('T9 r2 tester: rule B', () => {
  const stacked = (pipes: unknown[]) =>
    base({ components: [boiler('B1', 10, 10), dcoil('B2', 14, 10)], pipes })
  const repro = () =>
    stacked([
      { id: 'P1', a: { id: 'B1', port: 'out' }, route: [P(12, 10), P(12, 4)] },
      { id: 'P2', b: { id: 'B2', port: 'in' }, route: [P(20, 10), P(12, 10)] },
    ])
  it('reviewer repro keeps both references on load (JSON round-trip) and after commits', () => {
    const r = parseDrawing(JSON.parse(JSON.stringify(repro())))
    expect(r.ok ? '' : JSON.stringify(r)).toBe('')
    if (!r.ok) return
    expect(pipe(r.doc, 'P1').a).toEqual({ id: 'B1', port: 'out' })
    expect(pipe(r.doc, 'P2').b).toEqual({ id: 'B2', port: 'in' })
    const e = settle({ ...r.doc, nodes: [{ id: 'J9', position: P(60, 60) }] })
    expect(pipe(e, 'P1').a).toEqual({ id: 'B1', port: 'out' })
    expect(pipe(e, 'P2').b).toEqual({ id: 'B2', port: 'in' })
    const mv = moveObjects(e, ['J9'], P(1, 1)) // J9 exists in e only: a real, unrelated edit
    expect(mv).not.toEqual(e)
    expect(mv.nodes.find((n) => n.id === 'J9')!.position).toEqual(P(61, 61))
    expect(pipe(mv, 'P1').a).toEqual({ id: 'B1', port: 'out' })
    expect(pipe(mv, 'P2').b).toEqual({ id: 'B2', port: 'in' })
  })
  it('an unreferenced end on the stacked point stays open (AC4)', () => {
    const d = stacked([{ id: 'P1', route: [P(12, 10), P(12, 4)] }])
    expect(connectByGeometry(d).pipes[0].a).toBeUndefined()
    const r = parseDrawing(JSON.parse(JSON.stringify(d)))
    expect(r.ok && r.doc.pipes[0].a).toBeUndefined()
  })
  it('D1: a reference to a connector not on the point is opened (stacked) or re-derived (single)', () => {
    const open = base({ components: [boiler('B1', 10, 10), boiler('B2', 10, 10), boiler('B3', 40, 40)], pipes: [{ id: 'P1', a: { id: 'B3', port: 'out' }, route: [P(12, 10), P(12, 4)] }] })
    expect(connectByGeometry(open).pipes[0].a).toBeUndefined()
    const one = base({ components: [boiler('B1', 10, 10), boiler('B3', 40, 40)], pipes: [{ id: 'P1', a: { id: 'B3', port: 'out' }, route: [P(12, 10), P(12, 4)] }] })
    expect(connectByGeometry(one).pipes[0].a).toEqual({ id: 'B1', port: 'out' })
  })
  it('a component dragged onto a connected end leaves the end on its old reference', () => {
    const d = base({
      components: [boiler('B1', 10, 10), boiler('B2', 30, 30)],
      pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, route: [P(12, 10), P(12, 4)] }],
    })
    const m = moveObjects(d, ['B2'], P(-16, -20)) // B2 at (14,10): its in port lands on (12,10)
    expect(portAnchor(m.components.find((c) => c.id === 'B2')!, 'in')).toEqual(P(12, 10))
    expect(pipe(m, 'P1').a).toEqual({ id: 'B1', port: 'out' })
  })
})
