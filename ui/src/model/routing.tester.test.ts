// Independent tester cases for P3-T3 (card t_c59ecf82). Expected values are
// hand-computed from PLAN 25.3 to 25.6, not taken from the implementation.
import { describe, expect, it } from 'vitest'
import { moveSelected, type SegmentRef } from './routing'
import type { GridPoint, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const seg = (pipeId: string, index: number): SegmentRef => ({ pipeId, index })
const route = (d: SystemDescription, id: string): GridPoint[] => d.pipes.find((p) => p.id === id)!.route
const BOILER = { id: 'B1', type: 'boiler', position: P(4, 5), parameters: { supply_temp_f: 180 } }

type PipeSpec = [string, { id: string; port?: string } | undefined, { id: string; port?: string } | undefined, GridPoint[]]
function doc(nodes: Record<string, GridPoint>, pipes: PipeSpec[], components: unknown[] = []): SystemDescription {
  return {
    version: 3,
    components,
    nodes: Object.entries(nodes).map(([id, position]) => ({ id, position })),
    pipes: pipes.map(([id, a, b, r]) => ({ id, ...(a ? { a } : {}), ...(b ? { b } : {}), route: r })),
    rooms: [],
    duct_nodes: [],
    ducts: [],
  } as unknown as SystemDescription
}
/** Open pipe with five segments: H y0, V x4, H y3, V x8, H y6. */
const five = (): SystemDescription =>
  doc({}, [['P', undefined, undefined, [P(0, 0), P(4, 0), P(4, 3), P(8, 3), P(8, 6), P(12, 6)]]])

describe('tester: several segments on one pipe', () => {
  it('two vertical segments, Right by 1 and 2 up: only x levels shift, both refs stay', () => {
    const r = moveSelected(five(), [], [seg('P', 1), seg('P', 3)], P(1, 2))
    expect(r.refused).toBe(false)
    expect(route(r.doc, 'P')).toEqual([P(0, 0), P(5, 0), P(5, 3), P(9, 3), P(9, 6), P(12, 6)])
    expect(r.segments).toEqual([seg('P', 1), seg('P', 3)])
  })
  it('three horizontal segments move by dy; open ends travel with their segments', () => {
    const r = moveSelected(five(), [], [seg('P', 0), seg('P', 2), seg('P', 4)], P(1, 2))
    expect(route(r.doc, 'P')).toEqual([P(0, 2), P(4, 2), P(4, 5), P(8, 5), P(8, 8), P(12, 8)])
    expect(r.segments).toEqual([seg('P', 0), seg('P', 2), seg('P', 4)])
  })
  it('a horizontal and a vertical selected together: Right moves only the vertical one', () => {
    const r = moveSelected(five(), [], [seg('P', 0), seg('P', 1)], P(1, 0))
    expect(route(r.doc, 'P')).toEqual([P(0, 0), P(5, 0), P(5, 3), P(8, 3), P(8, 6), P(12, 6)])
  })
  it('selection order and duplicate refs do not matter', () => {
    const a = moveSelected(five(), [], [seg('P', 3), seg('P', 1), seg('P', 3)], P(1, 0))
    const b = moveSelected(five(), [], [seg('P', 1), seg('P', 3)], P(1, 0))
    expect(route(a.doc, 'P')).toEqual(route(b.doc, 'P'))
    expect(a.segments).toHaveLength(2)
  })
})

describe('tester: segments on different pipes', () => {
  const two = (): SystemDescription =>
    doc({}, [
      ['P', undefined, undefined, [P(0, 0), P(4, 0), P(4, 3)]],
      ['Q', undefined, undefined, [P(0, 10), P(0, 14), P(6, 14)]],
    ])
  it('each pipe gets its own across shift in one move', () => {
    const r = moveSelected(two(), [], [seg('P', 1), seg('Q', 0)], P(2, 1))
    expect(route(r.doc, 'P')).toEqual([P(0, 0), P(6, 0), P(6, 3)])
    expect(route(r.doc, 'Q')).toEqual([P(2, 10), P(2, 14), P(6, 14)])
    expect(r.segments).toEqual([seg('P', 1), seg('Q', 0)])
  })
  it('an untouched pipe keeps its object reference', () => {
    const d = two()
    const r = moveSelected(d, [], [seg('P', 1)], P(2, 1))
    expect(r.doc.pipes[1]).toBe(d.pipes[1])
  })
})

describe('tester: mixed selections of segments, components and junctions', () => {
  const mixed = (): SystemDescription => {
    const d = doc(
      { J: P(16, 10), K: P(0, 20) },
      [
        ['P1', { id: 'B1', port: 'out' }, { id: 'J' }, [P(6, 5), P(11, 5), P(11, 10), P(16, 10)]],
        ['Q', { id: 'K' }, undefined, [P(0, 20), P(0, 25), P(10, 25)]],
        ['R', undefined, undefined, [P(20, 0), P(24, 0), P(24, 4)]],
      ],
      [BOILER],
    )
    return d
  }
  it('component and junction move by d, fixed-end pipe uses the level pass, open-ended R shifts its segment', () => {
    const r = moveSelected(mixed(), ['B1', 'K'], [seg('P1', 1), seg('Q', 0), seg('R', 1)], P(1, 1))
    expect(r.refused).toBe(false)
    expect(r.doc.components[0].position).toEqual(P(5, 6))
    expect(r.doc.nodes.find((n) => n.id === 'K')!.position).toEqual(P(1, 21))
    expect(route(r.doc, 'P1')).toEqual([P(6, 5), P(12, 5), P(12, 10), P(16, 10)]) // R30: B1 moved alone, so the fixed a end keeps (6,5) and the level pass shifts the segment
    expect(route(r.doc, 'Q')).toEqual([P(1, 21), P(1, 26), P(11, 26)]) // case 1: translated once
    expect(route(r.doc, 'R')).toEqual([P(20, 0), P(25, 0), P(25, 4)]) // case 3, open ends: vertical seg shifts by dx
    expect(r.segments).toContainEqual(seg('P1', 1))
    expect(r.segments).toContainEqual(seg('Q', 0))
    expect(r.segments).toContainEqual(seg('R', 1))
  })
  it('junction alone moving with a segment of another pipe selected', () => {
    const r = moveSelected(mixed(), ['K'], [seg('R', 1)], P(1, 1))
    expect(route(r.doc, 'Q')).toEqual([P(1, 21), P(1, 26), P(11, 26)])
    expect(route(r.doc, 'R')).toEqual([P(20, 0), P(25, 0), P(25, 4)])
    expect(r.doc.components[0].position).toEqual(P(4, 5))
  })
})

describe('tester: arrow keys along and across', () => {
  const dirs: [string, GridPoint][] = [['Right', P(1, 0)], ['Left', P(-1, 0)], ['Down', P(0, 1)], ['Up', P(0, -1)]]
  it('on a horizontal segment only Up/Down change the drawing; Left/Right return the same doc', () => {
    const d = doc({}, [['P', undefined, undefined, [P(0, 0), P(5, 0), P(5, 5)]]])
    for (const [name, v] of dirs) {
      const r = moveSelected(d, [], [seg('P', 0)], v)
      if (v.x !== 0) {
        expect(r.doc, name).toBe(d)
        expect(r.segments, name).toEqual([seg('P', 0)])
      } else {
        expect(route(r.doc, 'P'), name).toEqual([P(0, v.y), P(5, v.y), P(5, 5)])
      }
      expect(r.refused).toBe(false)
    }
  })
  it('on a vertical segment only Left/Right change the drawing; Up/Down return the same doc', () => {
    const d = doc({}, [['P', undefined, undefined, [P(0, 0), P(5, 0), P(5, 5)]]])
    for (const [name, v] of dirs) {
      const r = moveSelected(d, [], [seg('P', 1)], v)
      if (v.y !== 0) expect(r.doc, name).toBe(d)
      else expect(route(r.doc, 'P'), name).toEqual([P(0, 0), P(5 + v.x, 0), P(5 + v.x, 5)])
    }
  })
  it('with a fixed end, a nudge across the first segment inserts a jog at the end', () => {
    // R27 (L87): the end is on a junction now, so the junction moves with the segment and no jog is made.
    const d = doc({ J: P(0, 0) }, [['P', { id: 'J' }, undefined, [P(0, 0), P(5, 0), P(5, 5)]]])
    const r = moveSelected(d, [], [seg('P', 0)], P(0, 1))
    expect(route(r.doc, 'P')).toEqual([P(0, 1), P(5, 1), P(5, 5)])
    expect(r.doc.nodes.find((n) => n.id === 'J')!.position).toEqual(P(0, 1))
    expect(r.segments).toEqual([seg('P', 0)])
  })
})

describe('tester: pipe translated by its ends plus a selected segment', () => {
  const zig = (): SystemDescription =>
    doc({ J1: P(0, 0), J2: P(10, 10) }, [['P', { id: 'J1' }, { id: 'J2' }, [P(0, 0), P(5, 0), P(5, 10), P(10, 10)]]])
  it('both ends moving, each selected segment: every point moves by d exactly once', () => {
    for (const refs of [[seg('P', 0)], [seg('P', 1)], [seg('P', 0), seg('P', 1), seg('P', 2)]]) {
      const r = moveSelected(zig(), ['J1', 'J2'], refs, P(3, -2))
      expect(route(r.doc, 'P')).toEqual([P(3, -2), P(8, -2), P(8, 8), P(13, 8)])
      expect(r.segments).toEqual(refs)
    }
  })
  it('pipe listed in ids with all ends open or moving is translated once, refs kept', () => {
    const d = doc({}, [['P', undefined, undefined, [P(0, 0), P(5, 0), P(5, 10)]]])
    const r = moveSelected(d, ['P'], [seg('P', 1)], P(2, 3))
    expect(route(r.doc, 'P')).toEqual([P(2, 3), P(7, 3), P(7, 13)])
    expect(r.segments).toEqual([seg('P', 1)])
  })
  it('one end moving and the other fixed is NOT a translation: level pass shifts the segment once', () => {
    const r = moveSelected(zig(), ['J1'], [seg('P', 1)], P(1, 0))
    // s0 = moving end (across of horizontal d=(1,0) is 0), s1 = (1,0): bends (6,0),(6,10); a moves to (1,0)
    expect(route(r.doc, 'P')).toEqual([P(1, 0), P(6, 0), P(6, 10), P(10, 10)])
  })
})

describe('tester: refusals at the 1,000,000 boundary', () => {
  const L = 1_000_000
  it('junction ends exactly at +/-1,000,000 are accepted, one more is refused with the input doc', () => {
    for (const s of [1, -1]) {
      const d = doc({ J: P(s * (L - 1), 0) }, [])
      const ok = moveSelected(d, ['J'], [], P(s, 0))
      expect(ok.refused).toBe(false)
      expect(ok.doc.nodes[0].position).toEqual(P(s * L, 0))
      const bad = moveSelected(d, ['J'], [], P(2 * s, 0))
      expect(bad.refused).toBe(true)
      expect(bad.doc).toBe(d)
      const dy = doc({ J: P(0, s * (L - 1)) }, [])
      expect(moveSelected(dy, ['J'], [], P(0, s)).refused).toBe(false)
      expect(moveSelected(dy, ['J'], [], P(0, 2 * s)).refused).toBe(true)
    }
  })
  it('a shifted segment landing on +/-1,000,000 is accepted and at 1,000,001 refused, doc and refs unchanged', () => {
    for (const s of [1, -1]) {
      const d = doc({}, [['P', undefined, undefined, [P(0, 0), P(s * (L - 1), 0), P(s * (L - 1), 5)]]])
      const refs = [seg('P', 1)]
      const ok = moveSelected(d, [], refs, P(s, 0))
      expect(ok.refused).toBe(false)
      expect(route(ok.doc, 'P')[1]).toEqual(P(s * L, 0))
      const bad = moveSelected(d, [], refs, P(2 * s, 0))
      expect(bad.refused).toBe(true)
      expect(bad.doc).toBe(d)
      expect(bad.segments).toBe(refs)
      expect(route(bad.doc, 'P')[1]).toEqual(P(s * (L - 1), 0)) // not clamped
    }
  })
  it('a huge delta is refused whole, not clamped, even when other objects would be fine', () => {
    const d = doc({ J: P(0, 0), K: P(5, 5) }, [['P', undefined, undefined, [P(0, 0), P(0, 5), P(3, 5)]]])
    const refs = [seg('P', 1)]
    const r = moveSelected(d, ['J'], refs, P(2_000_000, 0))
    expect(r.refused).toBe(true)
    expect(r.doc).toBe(d)
    expect(r.doc.nodes[0].position).toEqual(P(0, 0))
    expect(r.segments).toBe(refs)
  })
  it('mixed move refused if only the segment part overflows', () => {
    const d = doc({ J: P(0, 0) }, [['P', undefined, undefined, [P(10, 10), P(L - 1, 10), P(L - 1, 20)]]])
    const r = moveSelected(d, ['J'], [seg('P', 1)], P(2, 0))
    expect(r.refused).toBe(true)
    expect(r.doc).toBe(d)
  })
})

describe('tester (round 1): returned refs keep selection insertion order (PLAN 25.1)', () => {
  const pq = (): SystemDescription =>
    doc({}, [
      ['P', undefined, undefined, [P(0, 0), P(0, 4)]],
      ['Q', undefined, undefined, [P(5, 0), P(5, 4)]],
    ])
  it('pipes [P,Q], refs [Q:0,P:0], Right: routes shifted and refs [Q:0,P:0] in that order', () => {
    const r = moveSelected(pq(), [], [seg('Q', 0), seg('P', 0)], P(1, 0))
    expect(r.refused).toBe(false)
    expect(route(r.doc, 'P')).toEqual([P(1, 0), P(1, 4)])
    expect(route(r.doc, 'Q')).toEqual([P(6, 0), P(6, 4)])
    expect(r.segments).toEqual([seg('Q', 0), seg('P', 0)])
  })
  it('document order selection stays in that order, and duplicates collapse to first occurrence', () => {
    const r = moveSelected(pq(), [], [seg('P', 0), seg('Q', 0)], P(1, 0))
    expect(r.segments).toEqual([seg('P', 0), seg('Q', 0)])
    const d = moveSelected(pq(), [], [seg('Q', 0), seg('P', 0), seg('Q', 0)], P(1, 0))
    expect(d.segments).toEqual([seg('Q', 0), seg('P', 0)])
  })
  it('case-1 pipe (whole translate) listed before a case-3 pipe in the selection, opposite to document order', () => {
    const d = doc({}, [
      ['P', undefined, undefined, [P(0, 0), P(4, 0), P(4, 3)]],
      ['R', undefined, undefined, [P(10, 0), P(10, 4)]],
    ])
    const r = moveSelected(d, ['R'], [seg('R', 0), seg('P', 1)], P(1, 0))
    expect(r.refused).toBe(false)
    expect(route(r.doc, 'P')).toEqual([P(0, 0), P(5, 0), P(5, 3)])
    expect(route(r.doc, 'R')).toEqual([P(11, 0), P(11, 4)])
    expect(r.segments).toEqual([seg('R', 0), seg('P', 1)])
  })
})

describe('tester (round 1): total collapse detour', () => {
  it('open elbow (0,0)-(2,0)-(2,2), both segments, d=(-2,2): detour route, no refs, not refused', () => {
    const d = doc({}, [['E', undefined, undefined, [P(0, 0), P(2, 0), P(2, 2)]]])
    const r = moveSelected(d, [], [seg('E', 0), seg('E', 1)], P(-2, 2))
    expect(r.refused).toBe(false)
    expect(route(r.doc, 'E')).toEqual([P(0, 2), P(1, 2), P(1, 3), P(0, 3), P(0, 2)])
    expect(r.segments).toEqual([])
  })
})
