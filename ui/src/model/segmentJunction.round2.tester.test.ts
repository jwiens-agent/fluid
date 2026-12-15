// T11 fix round 2 tester cases: independent symmetry sweep and a rotated (vertical) tight pair.
import { describe, expect, it } from 'vitest'
import type { GridPoint, SystemDescription } from './schema'
import { moveSelected } from './routing'

const P = (x: number, y: number): GridPoint => ({ x, y })
const rect = (r: GridPoint[]) => r.every((p, i) => i === 0 || (p.x === r[i - 1].x) !== (p.y === r[i - 1].y))
const mk = (nodes: Record<string, GridPoint>, pipes: [string, string, string, GridPoint[]][]) =>
  ({
    version: 4,
    components: [],
    nodes: Object.entries(nodes).map(([id, position]) => ({ id, position })),
    pipes: pipes.map(([id, a, b, r]) => ({ id, a: { id: a }, b: { id: b }, route: r })),
    rooms: [],
    duct_nodes: [],
    ducts: [],
  }) as unknown as SystemDescription
const pp = (d: SystemDescription, id: string) => d.pipes.find((p) => p.id === id)!

function build(fwd: boolean, f: GridPoint[], sa: GridPoint[], sb: GridPoint[]): SystemDescription {
  const A = f[0]
  const B = f[f.length - 1]
  const fp: [string, string, string, GridPoint[]] = fwd ? ['F', 'A', 'B', f] : ['F', 'B', 'A', [...f].reverse()]
  return mk({ A, B }, [['SA', 'X', 'A', sa], ['SB', 'B', 'Y', sb], fp].map((x) => x as [string, string, string, GridPoint[]]).map((x) => x))
}

describe('T11 round 2 tester', () => {
  it('transposed tight pair (exact transpose of tight(x)) commits in both storage orders', () => {
    // exact transpose of tight(x): SA vertical into A, SB horizontal out of B
    for (const x of [13, 1_000_000]) {
      const f = [P(8, x), P(9, x)]
      const sa = [P(8, x - 8), P(8, x)]
      const sb = [P(9, x), P(20, x)]
      for (const fwd of [true, false]) {
        const doc = build(fwd, f, sa, sb)
        doc.nodes.push({ id: 'X', position: sa[0] } as never, { id: 'Y', position: sb[1] } as never)
        const r = moveSelected(doc, [], [{ pipeId: 'SA', index: 0 }, { pipeId: 'SB', index: 0 }], P(1, -1))
        const tag = `x=${x} fwd=${fwd}`
        expect(r.refused, tag).toBe(false)
        const node = (id: string) => r.doc.nodes.find((n) => n.id === id)!.position
        expect(node('A'), tag).toEqual(P(9, x))
        expect(node('B'), tag).toEqual(P(9, x - 1))
        const F = pp(r.doc, 'F')
        const want = [P(9, x), P(9, x - 1)]
        expect(F.route, tag).toEqual(fwd ? want : [...want].reverse())
        expect(F.a.id, tag).toBe(fwd ? 'A' : 'B')
        expect(F.b.id, tag).toBe(fwd ? 'B' : 'A')
        expect(rect(F.route), tag).toBe(true)
      }
    }
  })
  it('sweep: every delta in -2..2 gives a reversed-identical result when F storage is reversed', () => {
    const f = [P(13, 8), P(23, 8), P(23, 15)]
    const sa = [P(5, 8), P(13, 8)]
    const sb = [P(23, 15), P(23, 25)]
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++) {
        const out = [true, false].map((fwd) => {
          const doc = build(fwd, f, sa, sb)
          doc.nodes.push({ id: 'X', position: sa[0] } as never, { id: 'Y', position: sb[1] } as never)
          return moveSelected(doc, [], [{ pipeId: 'SA', index: 0 }, { pipeId: 'SB', index: 0 }], P(dx, dy))
        })
        expect(out[0].refused, `d=${dx},${dy}`).toBe(out[1].refused)
        if (!out[0].refused) expect(pp(out[1].doc, 'F').route, `d=${dx},${dy}`).toEqual([...pp(out[0].doc, 'F').route].reverse())
      }
  })
})
