import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { dragSegment, moveObjects } from './routing'
import type { GridPoint, SystemDescription } from './schema'

/** Independent tester tests for the R-VALID gate in P2-T7 (the four reviewer reproductions). */
const P = (x: number, y: number): GridPoint => ({ x, y })
const M = 1_000_000
const reopens = (d: SystemDescription): boolean => parseDrawing(JSON.parse(JSON.stringify(d))).ok

const junctionDoc = (x: number, y: number): SystemDescription => ({
  version: 3,
  components: [],
  nodes: [{ id: 'J1', position: P(x, y) }],
  pipes: [{ id: 'P1', a: { id: 'J1' }, route: [P(x, y), P(x, y - 3)] }],
  rooms: [],
  duct_nodes: [],
  ducts: [],
})
const boilerDoc = (x: number): SystemDescription => ({
  version: 3,
  components: [{ id: 'B1', type: 'boiler', position: P(x, 10), parameters: { supply_temp_f: 180 } }],
  nodes: [{ id: 'J1', position: P(x + 10, 10) }],
  pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [P(x + 2, 10), P(x + 10, 10)] }],
  rooms: [],
  duct_nodes: [],
  ducts: [],
})
const openDoc = (y: number): SystemDescription => ({
  version: 3,
  components: [],
  nodes: [],
  pipes: [{ id: 'P1', route: [P(0, y), P(2, y)] }],
  rooms: [],
  duct_nodes: [],
  ducts: [],
})
const coincident = (x0: number): SystemDescription => ({
  version: 3,
  components: [],
  nodes: [
    { id: 'JL', position: P(x0, 0) },
    { id: 'JR', position: P(x0 + 1, 0) },
  ],
  pipes: [{ id: 'P1', a: { id: 'JL' }, b: { id: 'JR' }, route: [P(x0, 0), P(x0 + 1, 0)] }],
  rooms: [],
  duct_nodes: [],
  ducts: [],
})

describe('R-VALID reproductions (refused => same reference, no change)', () => {
  it('fixtures are valid', () => {
    for (const d of [junctionDoc(M, 10), boilerDoc(M - 2 - 10), openDoc(M), coincident(M - 1), coincident(0)]) expect(reopens(d)).toBe(true)
  })

  it('1. junction at 1,000,000 nudged +1 refused; -1 control accepted', () => {
    const d = junctionDoc(M, 10)
    expect(moveObjects(d, ['J1'], P(1, 0))).toBe(d)
    const ok = moveObjects(d, ['J1'], P(-1, 0))
    expect(ok).not.toBe(d)
    expect(reopens(ok)).toBe(true)
    expect(ok.nodes[0].position).toEqual(P(M - 1, 10))
  })

  it('2. boiler centre in range, out-port anchor past 1,000,000: moves alone, the pipe stays and opens (L87)', () => {
    const d = boilerDoc(M - 12)
    const d2: SystemDescription = {
      ...d,
      components: [{ ...d.components[0], position: P(M - 2, 10) }],
      nodes: [],
      pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, route: [P(M, 10), P(M, 5)] }],
    }
    expect(reopens(d2)).toBe(true)
    const moved = moveObjects(d2, ['B1'], P(1, 0))
    expect(moved).not.toBe(d2)
    expect(moved.pipes[0].route).toEqual(d2.pipes[0].route)
    expect(reopens(moved)).toBe(true)
    const ok = moveObjects(d2, ['B1'], P(-1, 0))
    expect(ok).not.toBe(d2)
    expect(reopens(ok)).toBe(true)
  })

  it('3. open-segment drag at y=1,000,000: +1 refused, -1 accepted', () => {
    const d = openDoc(M)
    expect(dragSegment(d, { pipeId: 'P1', index: 0 }, 1)).toBe(d)
    const ok = dragSegment(d, { pipeId: 'P1', index: 0 }, -1)
    expect(ok).not.toBe(d)
    expect(reopens(ok)).toBe(true)
    expect(ok.pipes[0].route.every((p) => p.y === M - 1)).toBe(true)
  })

  it('4. coincident-end detour: left junction nudged +1 near the edge refused; mirrored away accepted', () => {
    const edge = coincident(M - 1)
    expect(moveObjects(edge, ['JL'], P(1, 0))).toBe(edge)
    const far = coincident(0)
    const ok = moveObjects(far, ['JL'], P(1, 0))
    expect(ok).not.toBe(far)
    expect(reopens(ok)).toBe(true)
    expect(ok.nodes.find((n) => n.id === 'JL')!.position).toEqual(P(1, 0))
  })

  it('refusal never mutates the input and never partially applies a mixed selection', () => {
    const d = coincident(M - 1)
    const snap = JSON.stringify(d)
    const r = moveObjects(d, ['JL', 'JR'], P(1, 0)) // JR would be at 1,000,001
    expect(r).toBe(d)
    expect(JSON.stringify(d)).toBe(snap)
  })

  it('ordinary junction nudges in all four directions away from the edge still work', () => {
    const d = junctionDoc(5, 5)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const r = moveObjects(d, ['J1'], P(dx, dy))
      expect(r).not.toBe(d)
      expect(reopens(r)).toBe(true)
      expect(r.nodes[0].position).toEqual(P(5 + dx, 5 + dy))
    }
  })
})
