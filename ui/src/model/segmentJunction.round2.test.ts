// T11 fix round 2: a split follower is routed from both final anchors at once,
// so the result does not depend on which end is stored as `a` (R27.2, 70.3.3).
import { describe, expect, it } from 'vitest'
import type { GridPoint, SystemDescription } from './schema'
import { moveSelected } from './routing'

const P = (x: number, y: number): GridPoint => ({ x, y })
const mk = (nodes: Record<string, GridPoint>, pipes: [string, string | undefined, string | undefined, GridPoint[]][]) =>
  ({
    version: 4,
    components: [],
    nodes: Object.entries(nodes).map(([id, position]) => ({ id, position })),
    pipes: pipes.map(([id, a, b, r]) => ({ id, ...(a ? { a: { id: a } } : {}), ...(b ? { b: { id: b } } : {}), route: r })),
    rooms: [],
    duct_nodes: [],
    ducts: [],
  }) as unknown as SystemDescription
const pos = (d: SystemDescription, id: string) => d.nodes.find((n) => n.id === id)!.position
const pp = (d: SystemDescription, id: string) => d.pipes.find((p) => p.id === id)!
const rev = (r: GridPoint[]) => [...r].reverse()

interface Case {
  name: string
  nodes: Record<string, GridPoint>
  sa: GridPoint[]
  sb: GridPoint[]
  f: GridPoint[] // route of F from A to B
  delta: GridPoint
}

const tight = (x: number): Case => ({
  name: `tight pair x=${x}`,
  nodes: { A: P(x, 8), B: P(x, 9) },
  sa: [P(x - 8, 8), P(x, 8)],
  sb: [P(x, 9), P(x, 20)],
  f: [P(x, 8), P(x, 9)],
  delta: P(-1, 1),
})
const cases: Case[] = [
  tight(13),
  tight(1_000_000),
  {
    name: 'three-point follower',
    nodes: { A: P(13, 8), B: P(23, 15) },
    sa: [P(5, 8), P(13, 8)],
    sb: [P(23, 15), P(23, 25)],
    f: [P(13, 8), P(23, 8), P(23, 15)],
    delta: P(2, 1),
  },
  {
    name: 'F2 follower',
    nodes: { A: P(13, 8), B: P(25, 15) },
    sa: [P(5, 8), P(13, 8)],
    sb: [P(25, 15), P(25, 25)],
    f: [P(13, 8), P(25, 8), P(25, 15)],
    delta: P(0, 1),
  },
  {
    name: 'four-point follower',
    nodes: { A: P(13, 8), B: P(23, 15) },
    sa: [P(5, 8), P(13, 8)],
    sb: [P(23, 15), P(23, 25)],
    f: [P(13, 8), P(18, 8), P(18, 15), P(23, 15)],
    delta: P(2, 1),
  },
]

const run = (c: Case, reversed: boolean) => {
  const f: [string, string, string, GridPoint[]] = reversed ? ['F', 'B', 'A', rev(c.f)] : ['F', 'A', 'B', c.f]
  const doc = mk(c.nodes, [
    ['SA', undefined, 'A', c.sa],
    ['SB', 'B', undefined, c.sb],
    f,
  ])
  return moveSelected(doc, [], [{ pipeId: 'SA', index: 0 }, { pipeId: 'SB', index: 0 }], c.delta)
}

describe('T11 round 2: split follower from both final anchors', () => {
  for (const x of [13, 1_000_000]) {
    for (const reversed of [false, true]) {
      it(`x=${x}, F stored ${reversed ? 'b to a' : 'a to b'}: commits, straight two-point F`, () => {
        const r = run(tight(x), reversed)
        expect(r.refused).toBe(false)
        expect(pos(r.doc, 'A')).toEqual(P(x, 9))
        expect(pos(r.doc, 'B')).toEqual(P(x - 1, 9))
        const f = pp(r.doc, 'F')
        expect(f.route).toEqual(reversed ? [P(x - 1, 9), P(x, 9)] : [P(x, 9), P(x - 1, 9)])
        expect(f.a).toEqual({ id: reversed ? 'B' : 'A' })
        expect(f.b).toEqual({ id: reversed ? 'A' : 'B' })
      })
    }
  }

  for (const c of cases) {
    it(`direction symmetry: ${c.name}`, () => {
      const fwd = run(c, false)
      const bwd = run(c, true)
      expect(fwd.refused).toBe(false)
      expect(bwd.refused).toBe(false)
      expect(pp(bwd.doc, 'F').route).toEqual(rev(pp(fwd.doc, 'F').route))
      expect(pp(fwd.doc, 'F').a).toEqual({ id: 'A' })
      expect(pp(bwd.doc, 'F').a).toEqual({ id: 'B' })
    })
  }

  it('collapsed follower: detour oriented by end ids, both storage orders', () => {
    const c: Case = {
      name: 'collapsed',
      nodes: { A: P(13, 8), B: P(14, 9) },
      sa: [P(5, 8), P(13, 8)],
      sb: [P(14, 9), P(14, 20)],
      f: [P(13, 8), P(14, 8), P(14, 9)],
      delta: P(-1, 1),
    }
    const detour = [P(13, 9), P(14, 9), P(14, 10), P(13, 10), P(13, 9)]
    const fwd = run(c, false)
    const bwd = run(c, true)
    for (const r of [fwd, bwd]) {
      expect(r.refused).toBe(false)
      expect(pos(r.doc, 'A')).toEqual(P(13, 9))
      expect(pos(r.doc, 'B')).toEqual(P(13, 9))
    }
    expect(pp(fwd.doc, 'F').route).toEqual(detour)
    expect(pp(bwd.doc, 'F').route).toEqual(rev(detour))
    expect(pp(fwd.doc, 'F').a).toEqual({ id: 'A' })
    expect(pp(fwd.doc, 'F').b).toEqual({ id: 'B' })
    expect(pp(bwd.doc, 'F').a).toEqual({ id: 'B' })
    expect(pp(bwd.doc, 'F').b).toEqual({ id: 'A' })
  })

  it('F2 follower keeps its expected route', () => {
    const r = run(cases[3], false)
    expect(pp(r.doc, 'F').route).toEqual([P(13, 9), P(25, 9), P(25, 15)])
  })
})
