// Tester cases for T11 fix round 1: per-axis carry, split follower, called on moveSelected directly.
import { describe, expect, it } from 'vitest'
import type { GridPoint, SystemDescription } from './schema'
import { moveSelected } from './routing'

const P = (x: number, y: number): GridPoint => ({ x, y })
const rect = (r: GridPoint[]) => r.every((p, i) => i === 0 || (p.x === r[i - 1].x) !== (p.y === r[i - 1].y))
const mk = (nodes: Record<string, GridPoint>, pipes: [string, string | undefined, string | undefined, GridPoint[]][]) =>
  ({
    version: 3,
    components: [],
    nodes: Object.entries(nodes).map(([id, position]) => ({ id, position })),
    pipes: pipes.map(([id, a, b, r]) => ({ id, ...(a ? { a: { id: a } } : {}), ...(b ? { b: { id: b } } : {}), route: r })),
    rooms: [],
    duct_nodes: [],
    ducts: [],
  }) as unknown as SystemDescription
const pos = (d: SystemDescription, id: string) => d.nodes.find((n) => n.id === id)!.position
const pp = (d: SystemDescription, id: string) => d.pipes.find((p) => p.id === id)!

describe('T11 round 1 tester', () => {
  it('two horizontal end segments on one junction, moved up (-1) and by (3,-2): once per axis', () => {
    const doc = mk({ J: P(13, 8) }, [
      ['L', undefined, 'J', [P(5, 8), P(13, 8)]],
      ['R', 'J', undefined, [P(13, 8), P(21, 8)]],
    ])
    const r = moveSelected(doc, [], [{ pipeId: 'L', index: 0 }, { pipeId: 'R', index: 0 }], P(3, -2))
    expect(r.refused).toBe(false)
    expect(pos(r.doc, 'J')).toEqual(P(13, 6)) // horizontal segments carry only dy
    expect(pp(r.doc, 'L').b).toEqual({ id: 'J' })
    expect(pp(r.doc, 'R').a).toEqual({ id: 'J' })
    for (const p of r.doc.pipes) expect(rect(p.route)).toBe(true)
  })
  it('a horizontal and a vertical end segment on one junction: J gets (dx,dy), once each', () => {
    const doc = mk({ J: P(13, 8) }, [
      ['H', undefined, 'J', [P(5, 8), P(13, 8)]],
      ['V', 'J', undefined, [P(13, 8), P(13, 20)]],
    ])
    const r = moveSelected(doc, [], [{ pipeId: 'H', index: 0 }, { pipeId: 'V', index: 0 }], P(1, 1))
    expect(r.refused).toBe(false)
    expect(pos(r.doc, 'J')).toEqual(P(14, 9))
    expect(pp(r.doc, 'H').b).toEqual({ id: 'J' })
    expect(pp(r.doc, 'V').a).toEqual({ id: 'J' })
  })
  it('split follower: A and B move by different deltas, F stays attached at both ends', () => {
    const doc = mk({ A: P(13, 8), B: P(23, 15) }, [
      ['SA', undefined, 'A', [P(5, 8), P(13, 8)]],
      ['SB', 'B', undefined, [P(23, 15), P(23, 25)]],
      ['F', 'A', 'B', [P(13, 8), P(23, 8), P(23, 15)]],
    ])
    const r = moveSelected(doc, [], [{ pipeId: 'SA', index: 0 }, { pipeId: 'SB', index: 0 }], P(2, 1))
    expect(r.refused).toBe(false)
    expect(pos(r.doc, 'A')).toEqual(P(13, 9))
    expect(pos(r.doc, 'B')).toEqual(P(25, 15))
    const f = pp(r.doc, 'F')
    expect(f.a).toEqual({ id: 'A' })
    expect(f.b).toEqual({ id: 'B' })
    expect(f.route[0]).toEqual(P(13, 9))
    expect(f.route[f.route.length - 1]).toEqual(P(25, 15))
    expect(rect(f.route)).toBe(true)
  })
  it('follower whose ends move by equal deltas still translates whole (unchanged rule)', () => {
    const doc = mk({ A: P(13, 8), B: P(23, 8) }, [
      ['SA', undefined, 'A', [P(5, 8), P(13, 8)]],
      ['SB', 'B', undefined, [P(23, 8), P(31, 8)]],
      ['F', 'A', 'B', [P(13, 8), P(23, 8)]],
    ])
    const r = moveSelected(doc, [], [{ pipeId: 'SA', index: 0 }, { pipeId: 'SB', index: 0 }], P(0, 1))
    expect(pp(r.doc, 'F').route).toEqual([P(13, 9), P(23, 9)])
    expect(pp(r.doc, 'F').a).toEqual({ id: 'A' })
    expect(pp(r.doc, 'F').b).toEqual({ id: 'B' })
  })
})
