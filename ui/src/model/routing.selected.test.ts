import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { portAnchor } from './geometry'
import { dragSegment, moveObjects, moveSelected, type SegmentRef } from './routing'
import type { GridPoint, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const seg = (pipeId: string, index: number): SegmentRef => ({ pipeId, index })
const route = (d: SystemDescription, id: string): GridPoint[] => d.pipes.find((p) => p.id === id)!.route

/** Junction-only drawing: `pipes` are [id, a, b, route]; a and b are junction ids or undefined (open). */
function junctions(
  nodes: Record<string, GridPoint>,
  pipes: [string, string | undefined, string | undefined, GridPoint[]][],
  components: SystemDescription['components'] = [],
): SystemDescription {
  return {
    version: 3,
    components,
    nodes: Object.entries(nodes).map(([id, position]) => ({ id, position })),
    pipes: pipes.map(([id, a, b, r]) => ({
      id,
      ...(a ? { a: { id: a } } : {}),
      ...(b ? { b: { id: b } } : {}),
      route: r,
    })),
    rooms: [],
    duct_nodes: [],
    ducts: [],
  } as unknown as SystemDescription
}
/** J1 (0,0) and J2 (10,10), route (0,0),(5,0),(5,10),(10,10), both ends fixed unless moved. */
const zig = (): SystemDescription =>
  junctions({ J1: P(0, 0), J2: P(10, 10) }, [['P', 'J1', 'J2', [P(0, 0), P(5, 0), P(5, 10), P(10, 10)]]])

describe('moveSelected: across and along (P3-2 logic)', () => {
  it('Right/Left move a vertical segment by one in x, a horizontal one is unchanged', () => {
    const d = zig()
    const right = moveSelected(d, [], [seg('P', 1)], P(1, 0))
    expect(right.refused).toBe(false)
    expect(route(right.doc, 'P')).toEqual([P(0, 0), P(6, 0), P(6, 10), P(10, 10)])
    expect(route(moveSelected(d, [], [seg('P', 1)], P(-1, 0)).doc, 'P')).toEqual([P(0, 0), P(4, 0), P(4, 10), P(10, 10)])
    const same = moveSelected(d, [], [seg('P', 0)], P(1, 0))
    expect(same.doc).toBe(d)
    expect(same.refused).toBe(false)
  })
  it('Up/Down move a horizontal segment by one in y, a vertical one is unchanged', () => {
    const d = zig()
    // R27 (L87): both ends are junctions, so they move with the end segments and no jog appears
    expect(route(moveSelected(d, [], [seg('P', 0)], P(0, 1)).doc, 'P')).toEqual([
      P(0, 1), P(5, 1), P(5, 10), P(10, 10),
    ])
    expect(route(moveSelected(d, [], [seg('P', 2)], P(0, -1)).doc, 'P')).toEqual([
      P(0, 0), P(5, 0), P(5, 9), P(10, 9),
    ])
    expect(moveSelected(d, [], [seg('P', 1)], P(0, 1)).doc).toBe(d)
  })
  it('d = (0,0) is a no-op returning the same doc and segments', () => {
    const d = zig()
    const segs = [seg('P', 1)]
    const r = moveSelected(d, ['J1'], segs, P(0, 0))
    expect(r.doc).toBe(d)
    expect(r.segments).toBe(segs)
    expect(r.refused).toBe(false)
  })
  it('does not mutate its inputs', () => {
    const d = zig()
    const before = clone(d)
    const segs = [seg('P', 1)]
    moveSelected(d, ['J1'], segs, P(2, 3))
    expect(d).toEqual(before)
    expect(segs).toEqual([seg('P', 1)])
  })
})

describe('moveSelected: combined rule, exact routes', () => {
  it('a segment on a pipe whose two ends both move is translated once', () => {
    const r = moveSelected(zig(), ['J1', 'J2'], [seg('P', 1)], P(1, 0))
    expect(route(r.doc, 'P')).toEqual([P(1, 0), P(6, 0), P(6, 10), P(11, 10)])
    expect(r.segments).toEqual([seg('P', 1)])
  })
  it('a pipe in ids with a selected segment and no fixed end is translated (no double move)', () => {
    const d = junctions({}, [['P', undefined, undefined, [P(0, 0), P(5, 0), P(5, 10), P(10, 10)]]])
    const r = moveSelected(d, ['P'], [seg('P', 1)], P(2, 3))
    expect(route(r.doc, 'P')).toEqual([P(2, 3), P(7, 3), P(7, 13), P(12, 13)])
    expect(r.segments).toEqual([seg('P', 1)])
  })
  it('a pipe translated by its ends plus the whole pipe in ids moves once', () => {
    const r = moveSelected(zig(), ['J1', 'J2', 'P'], [seg('P', 0), seg('P', 2)], P(-2, 4))
    expect(route(r.doc, 'P')).toEqual([P(-2, 4), P(3, 4), P(3, 14), P(8, 14)])
  })
  it('two selected junctions carry the section between them', () => {
    const d = junctions({ J1: P(0, 0), J2: P(10, 10), J3: P(0, 20) }, [
      ['P', 'J1', 'J2', [P(0, 0), P(5, 0), P(5, 10), P(10, 10)]],
      ['Q', 'J2', 'J3', [P(10, 10), P(10, 20), P(0, 20)]],
    ])
    const r = moveSelected(d, ['J1', 'J2'], [], P(1, 1))
    expect(route(r.doc, 'P')).toEqual([P(1, 1), P(6, 1), P(6, 11), P(11, 11)])
    expect(route(r.doc, 'Q')).toEqual(route(moveObjects(d, ['J1', 'J2'], P(1, 1)), 'Q'))
  })
  it('a moving end with its first segment selected shifts that segment once, not twice', () => {
    const d = junctions({ J1: P(0, 0), J2: P(10, 10) }, [['P', 'J1', 'J2', [P(0, 0), P(0, 5), P(10, 5), P(10, 10)]]])
    const r = moveSelected(d, ['J1'], [seg('P', 0)], P(2, 1))
    expect(route(r.doc, 'P')).toEqual([P(2, 1), P(2, 5), P(10, 5), P(10, 10)])
  })
  it('the 25.4 worked example (a junction end), and Phase 2 end follow without the selected segment', () => {
    const d = junctions({ J: P(16, 10), JB: P(6, 5) }, [['P', undefined, 'J', [P(6, 5), P(11, 5), P(11, 10), P(16, 10)]]])
    d.pipes[0].a = { id: 'JB' }
    const r = moveSelected(d, ['JB'], [seg('P', 1)], P(1, 1))
    expect(route(r.doc, 'P')).toEqual([P(7, 6), P(12, 6), P(12, 10), P(16, 10)])
    expect(r.segments).toEqual([seg('P', 1)])
    const without = moveSelected(d, ['JB'], [], P(1, 1))
    expect(route(without.doc, 'P')).toEqual([P(7, 6), P(11, 6), P(11, 10), P(16, 10)])
    expect(without.doc).toEqual(moveObjects(d, ['JB'], P(1, 1)))
  })
  it('a fixed end with its end segment selected gets a jog', () => {
    const r = moveSelected(zig(), [], [seg('P', 0)], P(3, 2))
    // R27 (L87): the ends are junctions, which move with the segment, so there is no jog
    expect(route(r.doc, 'P')).toEqual([P(0, 2), P(5, 2), P(5, 10), P(10, 10)])
    expect(r.segments).toEqual([seg('P', 0)])
    const b = moveSelected(zig(), [], [seg('P', 2)], P(3, -2))
    expect(route(b.doc, 'P')).toEqual([P(0, 0), P(5, 0), P(5, 8), P(10, 8)])
    expect(b.segments).toEqual([seg('P', 2)])
  })
  it('an open end with its end segment selected moves with the segment', () => {
    const d = junctions({ J1: P(0, 0) }, [['P', 'J1', undefined, [P(0, 0), P(5, 0), P(5, 10), P(10, 10)]]])
    const r = moveSelected(d, [], [seg('P', 2)], P(1, -3))
    expect(route(r.doc, 'P')).toEqual([P(0, 0), P(5, 0), P(5, 7), P(10, 7)])
    expect(r.segments).toEqual([seg('P', 2)])
    expect(r.doc.pipes[0].b).toBeUndefined()
  })
  it('two adjacent segments of one pipe', () => {
    const r = moveSelected(zig(), [], [seg('P', 0), seg('P', 1)], P(2, 3))
    expect(route(r.doc, 'P')).toEqual([P(0, 3), P(7, 3), P(7, 10), P(10, 10)])
    expect(r.segments).toEqual([seg('P', 0), seg('P', 1)])
  })
  it('two non-adjacent segments of one pipe', () => {
    const d = junctions({ J1: P(0, 0), J2: P(12, 10) }, [
      ['P', 'J1', 'J2', [P(0, 0), P(5, 0), P(5, 5), P(8, 5), P(8, 10), P(12, 10)]],
    ])
    const r = moveSelected(d, [], [seg('P', 0), seg('P', 2)], P(1, 2))
    // R27 (L87): J1 moves with the first segment, so no jog; J2 is not on a moved segment
    expect(route(r.doc, 'P')).toEqual([P(0, 2), P(5, 2), P(5, 7), P(8, 7), P(8, 10), P(12, 10)])
    expect(r.segments).toEqual([seg('P', 0), seg('P', 2)])
  })
  it('segments on two pipes together with a component and a junction', () => {
    const d = junctions(
      { JB: P(6, 5), J3: P(11, 10), J4: P(30, 30), J1: P(0, 20), J2: P(10, 30) },
      [
        ['P1', undefined, 'J3', [P(6, 5), P(11, 5), P(11, 10)]],
        ['P2', 'J1', 'J2', [P(0, 20), P(5, 20), P(5, 30), P(10, 30)]],
      ],

    )
    d.pipes[0].a = { id: 'JB' }
    const r = moveSelected(d, ['JB', 'J4'], [seg('P1', 1), seg('P2', 1)], P(2, 1))
    expect(r.refused).toBe(false)
    expect(r.doc.nodes.find((n) => n.id === 'JB')!.position).toEqual(P(8, 6))
    expect(r.doc.nodes.find((n) => n.id === 'J4')!.position).toEqual(P(32, 31))
    expect(r.doc.nodes.find((n) => n.id === 'J3')!.position).toEqual(P(13, 10)) // R27 (L87): J3 moves with the moved end segment
    expect(route(r.doc, 'P1')).toEqual([P(8, 6), P(13, 6), P(13, 10)])
    expect(route(r.doc, 'P2')).toEqual([P(0, 20), P(7, 20), P(7, 30), P(10, 30)])
    expect(r.segments).toEqual([seg('P1', 1), seg('P2', 1)])
  })
  it('the single-segment case becomes [p0+d, p1+s0, p1]; without the segment it is the Phase 2 route', () => {
    const d = junctions({ J: P(12, 5), JB: P(6, 5) }, [['P', undefined, 'J', [P(6, 5), P(12, 5)]]])
    d.pipes[0].a = { id: 'JB' }
    const r = moveSelected(d, ['JB'], [seg('P', 0)], P(1, 2))
    // R27 (L87): J (the b end) moves with the segment too, so there is no jog back to (12,5)
    expect(route(r.doc, 'P')).toEqual([P(7, 7), P(12, 7)])
    expect(r.segments).toEqual([seg('P', 0)])
    expect(route(moveSelected(d, ['JB'], [], P(1, 2)).doc, 'P')).toEqual(route(moveObjects(d, ['JB'], P(1, 2)), 'P'))
  })
  it('returns refs in selection insertion order, not document pipe order (25.1)', () => {
    const d = junctions({}, [
      ['P', undefined, undefined, [P(0, 0), P(0, 5)]],
      ['Q', undefined, undefined, [P(10, 0), P(10, 5)]],
    ])
    const r = moveSelected(d, [], [seg('Q', 0), seg('P', 0)], P(1, 0))
    expect(r.refused).toBe(false)
    expect(route(r.doc, 'P')).toEqual([P(1, 0), P(1, 5)])
    expect(route(r.doc, 'Q')).toEqual([P(11, 0), P(11, 5)])
    expect(r.segments).toEqual([seg('Q', 0), seg('P', 0)])
  })
  it('keeps selection order with a case-3 pipe selected before a case-1 pipe that comes first in the document', () => {
    const d = junctions(
      { J1: P(0, 0), J2: P(10, 10) },
      [
        ['Q', undefined, undefined, [P(20, 0), P(20, 5)]],
        ['P', 'J1', 'J2', [P(0, 0), P(5, 0), P(5, 10), P(10, 10)]],
      ],
    )
    // P:0 is case 3 (fixed ends, jog shifts it to index 1); Q is case 1 (selected pipe with no fixed end)
    const r = moveSelected(d, ['Q'], [seg('P', 0), seg('Q', 0)], P(1, 2))
    expect(r.refused).toBe(false)
    expect(route(r.doc, 'P')).toEqual([P(0, 2), P(5, 2), P(5, 10), P(10, 10)]) // R27 (L87): J1 moves, no jog
    expect(route(r.doc, 'Q')).toEqual([P(21, 2), P(21, 7)])
    expect(r.segments).toEqual([seg('P', 0), seg('Q', 0)])
  })
  it('a full route collapse uses the 1x1 detour, keeps no segments and stays valid', () => {
    const d = junctions({}, [['E', undefined, undefined, [P(0, 0), P(2, 0), P(2, 2)]]])
    const r = moveSelected(d, [], [seg('E', 0), seg('E', 1)], P(-2, 2))
    expect(r.refused).toBe(false)
    expect(route(r.doc, 'E')).toEqual([P(0, 2), P(1, 2), P(1, 3), P(0, 3), P(0, 2)])
    expect(r.segments).toEqual([])
    expect(parseDrawing(clone(r.doc)).ok).toBe(true)
  })
  it('ignores refs to unknown pipes and bad indexes', () => {
    const d = zig()
    const r = moveSelected(d, [], [seg('NOPE', 0), seg('P', 9), seg('P', -1), seg('P', 1)], P(1, 0))
    expect(route(r.doc, 'P')).toEqual([P(0, 0), P(6, 0), P(6, 10), P(10, 10)])
    expect(r.segments).toEqual([seg('P', 1)])
    expect(moveSelected(d, [], [seg('NOPE', 0)], P(1, 0)).doc).toBe(d)
  })
  it('a segment that collapses (double-back removed) is dropped', () => {
    // moving segment 2 onto the level of segment 0 turns the route back on itself
    const d = junctions({ J1: P(0, 0) }, [['P', 'J1', undefined, [P(0, 0), P(5, 0), P(5, 3), P(2, 3), P(2, 8)]]])
    const r = moveSelected(d, [], [seg('P', 2)], P(0, -3))
    expect(r.refused).toBe(false)
    expect(r.segments).toEqual([])
    expect(parseDrawing(clone(r.doc)).ok).toBe(true)
  })
})

describe('moveSelected: R-VALID boundary', () => {
  const at = (x: number): SystemDescription => junctions({ J: P(x, 0), K: P(0, 10) }, [])
  it('a move ending exactly at +/-1,000,000 is accepted, 1,000,001 is refused unclamped', () => {
    const d = at(999_999)
    const ok = moveSelected(d, ['J'], [], P(1, 0))
    expect(ok.refused).toBe(false)
    expect(ok.doc.nodes[0].position).toEqual(P(1_000_000, 0))
    const bad = moveSelected(d, ['J'], [], P(2, 0))
    expect(bad.refused).toBe(true)
    expect(bad.doc).toBe(d)
    const dn = at(-999_999)
    expect(moveSelected(dn, ['J'], [], P(-1, 0)).refused).toBe(false)
    expect(moveSelected(dn, ['J'], [], P(-2, 0)).doc).toBe(dn)
  })
  it('a segment shift reaching the boundary: accepted at 1,000,000, refused at 1,000,001 with the input segments', () => {
    const d = zig()
    const segs = [seg('P', 1)]
    const ok = moveSelected(d, [], segs, P(999_995, 0))
    expect(ok.refused).toBe(false)
    expect(route(ok.doc, 'P')[1].x).toBe(1_000_000)
    const bad = moveSelected(d, [], segs, P(999_996, 0))
    expect(bad.refused).toBe(true)
    expect(bad.doc).toBe(d)
    expect(bad.segments).toBe(segs)
  })
  it('a mixed move where only the segment part overflows refuses the whole edit', () => {
    const d = junctions({ J1: P(0, 0), J2: P(10, 10), K: P(0, 50) }, [
      ['P', 'J1', 'J2', [P(0, 0), P(5, 0), P(5, 10), P(10, 10)]],
    ])
    const r = moveSelected(d, ['K'], [seg('P', 1)], P(999_996, 0))
    expect(r.refused).toBe(true)
    expect(r.doc).toBe(d)
  })
})

/* ---- randomized ---- */

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const DIR = `${process.cwd()}/../schema/examples/v2/valid`
const fixtures = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as SystemDescription)

/** Random junction-and-pipe drawing: alternating orthogonal routes, ends attached to new junctions or open. */
function generated(rand: () => number): SystemDescription {
  const int = (lo: number, hi: number): number => lo + Math.floor(rand() * (hi - lo + 1))
  const nodes: { id: string; position: GridPoint }[] = []
  const pipes: SystemDescription['pipes'] = []
  const count = int(1, 4)
  for (let i = 0; i < count; i++) {
    let cur = P(int(-20, 20), int(-20, 20))
    const r = [cur]
    let horizontal = rand() < 0.5
    for (let k = int(1, 5); k > 0; k--) {
      const len = int(1, 8) * (rand() < 0.5 ? -1 : 1)
      cur = horizontal ? P(cur.x + len, cur.y) : P(cur.x, cur.y + len)
      r.push(cur)
      horizontal = !horizontal
    }
    const pipe: SystemDescription['pipes'][number] = { id: `P${i}`, route: r }
    if (rand() < 0.7) {
      nodes.push({ id: `A${i}`, position: r[0] })
      pipe.a = { id: `A${i}` }
    }
    if (rand() < 0.7) {
      nodes.push({ id: `B${i}`, position: r[r.length - 1] })
      pipe.b = { id: `B${i}` }
    }
    pipes.push(pipe)
  }
  return { version: 3, components: [], nodes, pipes, rooms: [], duct_nodes: [], ducts: [] } as unknown as SystemDescription
}

function randomCase(rand: () => number, doc: SystemDescription) {
  const objects = [...doc.components.map((c) => c.id), ...doc.nodes.map((n) => n.id), ...doc.pipes.map((p) => p.id)]
  const ids = objects.filter(() => rand() < 0.3)
  const refs: SegmentRef[] = []
  for (const p of doc.pipes) {
    for (let i = 0; i + 1 < p.route.length; i++) if (rand() < 0.3) refs.push(seg(p.id, i))
  }
  const d = P(Math.floor(rand() * 11) - 5, Math.floor(rand() * 11) - 5)
  return { ids, refs, d }
}

const docs = (rand: () => number, n: number): SystemDescription[] =>
  Array.from({ length: n }, (_, i) => (i % 2 === 0 ? fixtures[(i / 2) % fixtures.length] : generated(rand)))

describe('moveSelected: randomized (fixed seeds)', () => {
  it('equivalence with moveObjects and dragSegment (2,000 cases)', () => {
    const rand = rng(20261203)
    let none = 0
    let single = 0
    // draw until 2,000 comparisons of each kind have run (fixtures and generated docs alternate)
    for (const doc of docs(rand, 6000)) {
      if (none >= 2000 && single >= 2000) break
      const { ids, d } = randomCase(rand, doc)
      if (none < 2000) {
        expect(moveSelected(doc, ids, [], d).doc).toEqual(moveObjects(doc, ids, d))
        none++
      }
      const all: SegmentRef[] = doc.pipes.flatMap((p) => p.route.slice(1).map((_, i) => seg(p.id, i)))
      if (single < 2000 && all.length > 0) {
        const ref = all[Math.floor(rand() * all.length)]
        const pipe = doc.pipes.find((p) => p.id === ref.pipeId)!
        const horizontal = pipe.route[ref.index].y === pipe.route[ref.index + 1].y
        const t = horizontal ? d.y : d.x
        expect(moveSelected(doc, [], [ref], d).doc).toEqual(dragSegment(doc, ref, t))
        single++
      }
    }
    expect(none).toBeGreaterThanOrEqual(2000)
    expect(single).toBeGreaterThanOrEqual(2000)
  }, 60_000)

  it('invariants over 1,200 random selections', () => {
    const rand = rng(77)
    let checked = 0
    for (const doc of docs(rand, 1200)) {
      const { ids, refs, d } = randomCase(rand, doc)
      const r = moveSelected(doc, ids, refs, d)
      if (r.refused) {
        expect(r.doc).toBe(doc)
        continue
      }
      expect(parseDrawing(clone(r.doc)).ok).toBe(true)
      expect(r.doc.pipes.length).toBe(doc.pipes.length)
      const sel = new Set(ids)
      const withRefs = new Set(refs.map((x) => x.pipeId))
      doc.pipes.forEach((p, i) => {
        const out = r.doc.pipes[i]
        // R30: an end is only ever opened (its component moved away, or two objects share its point) or
        // connected where it now lies on a connector; it never switches to another object.
        const crowded = (at: GridPoint): boolean => {
          const ports = r.doc.components.flatMap((c) => [portAnchor(c, 'in'), portAnchor(c, 'out')])
          const here = [...r.doc.nodes.map((n) => n.position), ...ports].filter((q) => q.x === at.x && q.y === at.y)
          return here.length > 1 // two objects on one point: the end stays open (R30.4)
        }
        for (const [o, e, at] of [
          [out.a, p.a, out.route[0]],
          [out.b, p.b, out.route[out.route.length - 1]],
        ] as const) {
          if (o && e && !sel.has(p.id) && !(sel.has(e.id) && doc.components.some((c) => c.id === e.id))) expect(o).toEqual(e)
          if (e && !o && !crowded(at)) expect(sel.has(p.id) || (doc.components.some((c) => c.id === e.id) && sel.has(e.id))).toBe(true)
        }
        const state = (e: typeof p.a): string =>
          !e ? 'open' : sel.has(e.id) && (sel.has(p.id) || !doc.components.some((c) => c.id === e.id)) ? 'moving' : 'fixed'
        const a = state(p.a)
        const b = state(p.b)
        const case1 = a !== 'fixed' && b !== 'fixed' && (a === 'moving' || b === 'moving' || sel.has(p.id))
        if (case1 || sel.has(p.id) || !withRefs.has(p.id)) return
        for (const q of out.route) {
          const hit = p.route.some((o) =>
            [0, 1].some((ex) => [0, 1].some((ey) => o.x + ex * d.x === q.x && o.y + ey * d.y === q.y)),
          )
          expect(hit).toBe(true)
        }
        checked++
      })
      // every returned ref is unique and points at a real segment
      const keys = new Set(r.segments.map((s) => `${s.pipeId}/${s.index}`))
      expect(keys.size).toBe(r.segments.length)
      for (const s of r.segments) {
        const route = r.doc.pipes.find((p) => p.id === s.pipeId)!.route
        expect(s.index).toBeGreaterThanOrEqual(0)
        expect(s.index + 1).toBeLessThan(route.length)
      }
    }
    expect(checked).toBeGreaterThan(300)
  }, 30_000)
})

describe('moveSelected: a whole pipe selected together with one of its segments (T9 r3/r4, routing.ts sel.has branch)', () => {
  it('component-to-junction pipe: every vertex moves once, the component end opens, the junction end stays, the ref keeps its index', () => {
    // B1 (unselected) out is (12,10); J1 (selected) at (22,20); P is bent: (12,10),(17,10),(17,20),(22,20)
    const boiler = { id: 'B1', type: 'boiler', position: P(10, 10), parameters: { supply_temp_f: 180 } }
    const d = junctions({ J1: P(22, 20) }, [['P', undefined, 'J1', [P(12, 10), P(17, 10), P(17, 20), P(22, 20)]]], [
      boiler as unknown as SystemDescription['components'][number],
    ])
    d.pipes[0] = { ...d.pipes[0], a: { id: 'B1', port: 'out' } }
    expect(portAnchor(d.components[0], 'out')).toEqual(P(12, 10))
    const r = moveSelected(d, ['P', 'J1'], [seg('P', 1)], P(1, 0))
    expect(r.refused).toBe(false)
    expect(route(r.doc, 'P')).toEqual([P(13, 10), P(18, 10), P(18, 20), P(23, 20)])
    const p = r.doc.pipes.find((x) => x.id === 'P')!
    expect(p.a).toBeUndefined()
    expect(p.b).toEqual({ id: 'J1' })
    expect(r.doc.nodes.find((n) => n.id === 'J1')!.position).toEqual(P(23, 20))
    expect(r.segments).toEqual([seg('P', 1)])
  })
})
