import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { migrateV2 } from './migrate'
import { parseDrawing } from './checkDrawing'
import { anchorOf } from './geometry'
import { dragSegment, moveObjects, moveSelected } from './routing'
import type { GridPoint, SystemDescription } from './schema'

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const ac5 = (): SystemDescription =>
  migrateV2(JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/ac5-bent.json`, 'utf8')) as never)
const P = (x: number, y: number): GridPoint => ({ x, y })
const route = (d: SystemDescription, id: string): GridPoint[] => d.pipes.find((p) => p.id === id)!.route

/** G1 to G3 plus the P2-T5 checkDrawing (parseDrawing) with no change from normalization. */
function invariant(d: SystemDescription): void {
  for (const pipe of d.pipes) {
    const r = pipe.route
    expect(r.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < r.length; i++) {
      expect(r[i].x === r[i - 1].x || r[i].y === r[i - 1].y).toBe(true) // orthogonal
      expect(r[i].x === r[i - 1].x && r[i].y === r[i - 1].y).toBe(false) // non-zero
    }
    for (let i = 2; i < r.length; i++) {
      const h1 = r[i - 1].y === r[i - 2].y
      const h2 = r[i].y === r[i - 1].y
      expect(h1).not.toBe(h2) // G2 alternation
    }
    if (pipe.a) expect(r[0]).toEqual(anchorOf(d, pipe.a))
    if (pipe.b) expect(r[r.length - 1]).toEqual(anchorOf(d, pipe.b))
    for (const p of r) {
      expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true)
      expect(Object.is(p.x, -0) || Object.is(p.y, -0)).toBe(false)
    }
  }
  const parsed = parseDrawing(clone(d))
  expect(parsed.ok).toBe(true)
  if (parsed.ok) expect(parsed.doc).toEqual(d)
}

/** Small drawing: B1 (4,5) out(6,5) -> P1 -> C1 in (10,5) at C1 (12,5); open pipe P2. */
function small(): SystemDescription {
  return {
    version: 3,
    components: [
      { id: 'B1', type: 'boiler', position: P(4, 5), parameters: { supply_temp_f: 180 } },
      { id: 'C1', type: 'coil', position: P(12, 5), airside: { position: P(12, 5) }, parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' } },
    ],
    nodes: [{ id: 'J1', position: P(8, 9) }],
    pipes: [
      { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [P(6, 5), P(10, 5)] },
      { id: 'P2', a: { id: 'J1' }, route: [P(8, 9), P(8, 12), P(11, 12)] },
    ],
    rooms: [],
    duct_nodes: [],
    ducts: [],
  }
}

describe('moveObjects: positions', () => {
  it('moves components and junctions exactly by delta, leaves others and does not mutate', () => {
    const d = ac5()
    const before = clone(d)
    const m = moveObjects(d, ['C1', 'J1'], P(-3, 2))
    expect(d).toEqual(before)
    expect(m.components.find((c) => c.id === 'C1')!.position).toEqual(P(19, 13))
    expect(m.nodes.find((n) => n.id === 'J1')!.position).toEqual(P(10, 12))
    expect(m.components.find((c) => c.id === 'C2')!.position).toEqual(P(22, 15))
    invariant(m)
  })
  it('a zero delta returns the document unchanged', () => {
    const d = ac5()
    expect(moveObjects(d, ['C1'], P(0, 0))).toBe(d)
  })
})

// L87: the component end-follow assertions are replaced by R30.2 / 70.3.3: a component moves alone.
describe('moveObjects: components move alone, junctions carry (R30)', () => {
  it('a moved component leaves its pipes in place, with the end it left open', () => {
    const d = small()
    const m = moveObjects(d, ['B1'], P(0, 3))
    expect(route(m, 'P1')).toEqual(route(d, 'P1'))
    expect(m.pipes.find((p) => p.id === 'P1')!.a).toBeUndefined()
    expect(m.pipes.find((p) => p.id === 'P1')!.b).toEqual({ id: 'C1', port: 'in' })
    invariant(m)
  })
  it('every pipe of a moved component stays (ac5-bent)', () => {
    const d = ac5()
    for (const delta of [P(0, 2), P(2, 0), P(1, 0)]) {
      const m = moveObjects(d, ['B1'], delta)
      for (const p of d.pipes) expect(route(m, p.id)).toEqual(p.route)
      expect(m.components.find((c) => c.id === 'B1')!.position).toEqual(P(7 + delta.x, 11 + delta.y))
      invariant(m)
    }
  })
  it('moving a component away and back reconnects', () => {
    const d = small()
    const away = moveObjects(d, ['B1'], P(0, 3))
    const back = moveObjects(away, ['B1'], P(0, -3))
    expect(back.pipes).toEqual(d.pipes)
    invariant(back)
  })
  it('moving a junction reshapes its pipes at the end (junction drags carry, R30.3)', () => {
    const m = moveObjects(ac5(), ['J1'], P(0, 2))
    expect(route(m, 'P2')[0]).toEqual(P(13, 12))
    expect(m.pipes.find((p) => p.id === 'P2')!.a).toEqual({ id: 'J1' })
    invariant(m)
  })
  it('a junction end follows as well', () => {
    const m = moveObjects(ac5(), ['J1'], P(0, -2))
    expect(route(m, 'P2')[0]).toEqual(P(13, 8))
    expect(route(m, 'P3')[0]).toEqual(P(13, 8))
    invariant(m)
  })
  it('a pipe between a moved component and a moved junction follows only the junction', () => {
    const d = ac5()
    const m = moveObjects(d, ['B1', 'J1'], P(1, 1))
    expect(m.pipes.find((p) => p.id === 'P1')!.b).toEqual({ id: 'J1' })
    expect(m.pipes.find((p) => p.id === 'P1')!.a).toBeUndefined()
    expect(route(m, 'P1')[0]).toEqual(route(d, 'P1')[0])
    invariant(m)
  })
  it('a selected pipe travels with its selected component and stays connected', () => {
    const d = small()
    const m = moveObjects(d, ['B1', 'P1', 'C1'], P(0, 3))
    expect(route(m, 'P1')).toEqual(route(d, 'P1').map((p) => P(p.x, p.y + 3)))
    expect(m.pipes.find((p) => p.id === 'P1')!.a).toEqual({ id: 'B1', port: 'out' })
    invariant(m)
  })
  it('a pipe between a moving end and an open end translates', () => {
    const d = small()
    const m = moveObjects(d, ['J1'], P(2, -1))
    expect(route(m, 'P2')).toEqual([P(10, 8), P(10, 11), P(13, 11)])
    invariant(m)
  })
  it('a selected open pipe translates; a selected pipe between unselected components translates whole and opens both ends (70.3.3)', () => {
    const d = small()
    d.pipes.push({ id: 'P3', route: [P(0, 0), P(0, 3)] })
    const m = moveObjects(d, ['P3', 'P1'], P(1, 1))
    expect(route(m, 'P3')).toEqual([P(1, 1), P(1, 4)])
    expect(route(m, 'P1')).toEqual([P(7, 6), P(11, 6)])
    expect(m.pipes.find((p) => p.id === 'P1')!.a).toBeUndefined()
    expect(m.pipes.find((p) => p.id === 'P1')!.b).toBeUndefined()
    invariant(m)
  })
  it('regression: a selected pipe moves whole when one attachment is outside the group (70.3.3)', () => {
    const d = small()
    const m = moveObjects(d, ['B1', 'P1'], P(0, 3))
    expect(route(m, 'P1')).toEqual([P(6, 8), P(10, 8)])
    expect(m.pipes.find((p) => p.id === 'P1')!.a).toEqual({ id: 'B1', port: 'out' })
    expect(m.pipes.find((p) => p.id === 'P1')!.b).toBeUndefined()
    invariant(m)
    const s = moveSelected(d, ['B1', 'P1'], [], P(0, 3))
    expect(s.refused).toBe(false)
    expect(s.doc).toEqual(m)
  })
  it('a selected pipe with one end on an unselected junction translates and that end opens', () => {
    const d = small()
    const m = moveObjects(d, ['P2'], P(2, 0))
    expect(route(m, 'P2')).toEqual([P(10, 9), P(10, 12), P(13, 12)])
    expect(m.pipes.find((p) => p.id === 'P2')!.a).toBeUndefined()
    expect(moveSelected(d, ['P2'], [], P(2, 0)).doc).toEqual(m)
    invariant(m)
  })
  it('a selected pipe with both ends on unselected components translates and opens both ends (both APIs)', () => {
    const d = small()
    const m = moveObjects(d, ['P1'], P(0, 2))
    expect(route(m, 'P1')).toEqual([P(6, 7), P(10, 7)])
    expect(m.pipes[0].a).toBeUndefined()
    expect(m.pipes[0].b).toBeUndefined()
    expect(moveSelected(d, ['P1'], [], P(0, 2)).doc).toEqual(m)
  })
  it('unrelated pipes are untouched (same object)', () => {
    const d = ac5()
    const m = moveObjects(d, ['C3'], P(2, 2))
    expect(m.pipes.find((p) => p.id === 'P1')).toBe(d.pipes.find((p) => p.id === 'P1'))
  })
})

describe('moveObjects: nudge', () => {
  it('100 mixed +-1 moves of components and junctions move each exactly by the sum, incl. negatives', () => {
    let d = ac5()
    const sel = ['B1', 'C2', 'J1', 'J2']
    const start = new Map<string, GridPoint>()
    for (const c of d.components) start.set(c.id, c.position)
    for (const n of d.nodes) start.set(n.id, n.position)
    let sx = 0
    let sy = 0
    let seed = 7
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    for (let i = 0; i < 100; i++) {
      const dir = Math.floor(rnd() * 4)
      const delta = [P(1, 0), P(-1, 0), P(0, 1), P(0, -1)][dir]
      // bias towards left/up so coordinates go negative
      const dd = i < 60 ? P(-Math.abs(delta.x), -Math.abs(delta.y)) : delta
      d = moveObjects(d, sel, dd)
      sx += dd.x
      sy += dd.y
      invariant(d)
    }
    expect(Math.min(...d.nodes.map((n) => n.position.x), ...d.components.map((c) => c.position.x))).toBeLessThan(0)
    for (const id of sel) {
      const o = [...d.components, ...d.nodes].find((x) => x.id === id)!
      expect(o.position).toEqual(P(start.get(id)!.x + sx + 0, start.get(id)!.y + sy + 0))
    }
    for (const id of ['C1', 'C3']) {
      expect(d.components.find((c) => c.id === id)!.position).toEqual(start.get(id))
    }
  })
  it('a junction alone nudges one step in every direction (nudge bug regression)', () => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const m = moveObjects(ac5(), ['J1'], P(dx, dy))
      expect(m.nodes.find((n) => n.id === 'J1')!.position).toEqual(P(13 + dx, 10 + dy))
      invariant(m)
    }
  })
  it('junctions mixed with components keep their relative placement', () => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const m = moveObjects(ac5(), ['B1', 'J1', 'J2', 'C1'], P(dx, dy))
      expect(m.components.find((c) => c.id === 'B1')!.position).toEqual(P(7 + dx, 11 + dy))
      expect(m.nodes.find((n) => n.id === 'J2')!.position).toEqual(P(13 + dx, 20 + dy))
      invariant(m)
    }
  })
})

describe('dragSegment', () => {
  it('shifts an interior segment and stretches its neighbours', () => {
    // P1: (9,11)(10,11)(10,8)(13,8)(13,10); segment 2 is (10,8)->(13,8), horizontal.
    const m = dragSegment(ac5(), { pipeId: 'P1', index: 2 }, -2)
    expect(route(m, 'P1')).toEqual([P(9, 11), P(10, 11), P(10, 6), P(13, 6), P(13, 10)])
    invariant(m)
  })
  it('a vertical interior segment moves in x', () => {
    const m = dragSegment(ac5(), { pipeId: 'P1', index: 1 }, 1)
    expect(route(m, 'P1')).toEqual([P(9, 11), P(11, 11), P(11, 8), P(13, 8), P(13, 10)])
    invariant(m)
  })
  it('an end segment attached to a connector gets a jog and the end stays fixed', () => {
    const m = dragSegment(ac5(), { pipeId: 'P1', index: 0 }, 2)
    expect(route(m, 'P1')).toEqual([P(9, 11), P(9, 13), P(10, 13), P(10, 8), P(13, 8), P(13, 10)])
    invariant(m)
  })
  it('an end segment attached to a junction gets a jog at the b end', () => {
    const m = dragSegment(ac5(), { pipeId: 'P1', index: 3 }, 1)
    // R27: the last segment (13,8)->(13,10) is vertical and its end is on junction J1, which moves with it.
    expect(route(m, 'P1')).toEqual([P(9, 11), P(10, 11), P(10, 8), P(14, 8), P(14, 10)])
    expect(m.nodes.find((n) => n.id === 'J1')!.position).toEqual(P(14, 10))
    invariant(m)
  })
  it('a single-segment pipe attached at both ends gets a jog at both', () => {
    const m = dragSegment(small(), { pipeId: 'P1', index: 0 }, 2)
    expect(route(m, 'P1')).toEqual([P(6, 5), P(6, 7), P(10, 7), P(10, 5)])
    invariant(m)
  })
  it('an open end moves with the segment', () => {
    const m = dragSegment(small(), { pipeId: 'P2', index: 1 }, -1)
    expect(route(m, 'P2')).toEqual([P(8, 9), P(8, 11), P(11, 11)])
    invariant(m)
    const m2 = dragSegment(small(), { pipeId: 'P2', index: 1 }, 2)
    expect(route(m2, 'P2')).toEqual([P(8, 9), P(8, 14), P(11, 14)])
    const m3 = dragSegment(small(), { pipeId: 'P2', index: 0 }, 1)
    // R27: the a end is on junction J1; segment 0 is vertical, moves in x, and J1 moves with it.
    expect(route(m3, 'P2')).toEqual([P(9, 9), P(9, 12), P(11, 12)])
    expect(m3.nodes.find((n) => n.id === 'J1')!.position).toEqual(P(9, 9))
    invariant(m3)
  })
  it('an open first end moves with its segment', () => {
    const d = small()
    d.pipes[1] = { id: 'P2', b: { id: 'C1', port: 'in' }, route: [P(8, 9), P(8, 5), P(10, 5)] }
    const m = dragSegment(d, { pipeId: 'P2', index: 0 }, 2)
    expect(route(m, 'P2')).toEqual([P(10, 9), P(10, 5)])
    invariant(m)
  })
  it('removes zero-length segments and merges collinear runs', () => {
    // Drag P1 segment 2 (10,8)->(13,8) down 3 to y=11: collinear with the first segment.
    const m = dragSegment(ac5(), { pipeId: 'P1', index: 2 }, 3)
    expect(route(m, 'P1')).toEqual([P(9, 11), P(13, 11), P(13, 10)])
    invariant(m)
  })
  it('never changes a or b, and leaves other pipes untouched', () => {
    const d = ac5()
    const m = dragSegment(d, { pipeId: 'P5', index: 2 }, 3)
    const p = m.pipes.find((x) => x.id === 'P5')!
    expect(p.a).toEqual(d.pipes[4].a)
    expect(p.b).toEqual(d.pipes[4].b)
    expect(m.pipes.filter((x) => x.id !== 'P5')).toEqual(d.pipes.filter((x) => x.id !== 'P5'))
    invariant(m)
  })
  it('offset 0, unknown pipe and bad index return the document unchanged', () => {
    const d = ac5()
    expect(dragSegment(d, { pipeId: 'P1', index: 1 }, 0)).toBe(d)
    expect(dragSegment(d, { pipeId: 'nope', index: 0 }, 1)).toBe(d)
    expect(dragSegment(d, { pipeId: 'P1', index: 9 }, 1)).toBe(d)
    expect(dragSegment(d, { pipeId: 'P1', index: -1 }, 1)).toBe(d)
  })
})

describe('randomized: 500 moves and drags over ac5-bent (fixed seed)', () => {
  it('keeps G1 to G3 and passes checkDrawing every time', () => {
    let seed = 20261202
    const rnd = (): number => {
      seed = (seed + 0x6d2b79f5) >>> 0
      let t = seed
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    let d = ac5()
    let drags = 0
    let moves = 0
    for (let i = 0; i < 500; i++) {
      if (rnd() < 0.5) {
        const ids = [...d.components.map((c) => c.id), ...d.nodes.map((n) => n.id), ...d.pipes.map((p) => p.id)]
        const sel = ids.filter(() => rnd() < 0.3)
        d = moveObjects(d, sel, P(int(-4, 4), int(-4, 4)))
        moves++
      } else {
        const pipe = d.pipes[int(0, d.pipes.length - 1)]
        d = dragSegment(d, { pipeId: pipe.id, index: int(0, pipe.route.length - 2) }, int(-4, 4))
        drags++
      }
      invariant(d)
    }
    expect(moves + drags).toBe(500)
    expect(moves).toBeGreaterThan(100)
    expect(drags).toBeGreaterThan(100)
  })
})

/** R-VALID (PLAN 14.1 range): edits that would leave +-1,000,000 are refused whole and return the input reference. */
describe('boundary: unrepresentable edits are refused (R-VALID)', () => {
  const M = 1_000_000
  const nodeDoc = (positions: Record<string, GridPoint>, pipes: SystemDescription['pipes'] = []): SystemDescription => ({
    version: 3,
    components: [],
    nodes: Object.entries(positions).map(([id, position]) => ({ id, position })),
    pipes,
    rooms: [],
    duct_nodes: [],
    ducts: [],
  })
  const nodePos = (d: SystemDescription, id: string): GridPoint => d.nodes.find((n) => n.id === id)!.position
  const valid = (d: SystemDescription): boolean => parseDrawing(clone(d)).ok

  it.each([
    ['x', P(M, 10), P(1, 0), P(-1, 0)],
    ['y', P(10, M), P(0, 1), P(0, -1)],
    ['-x', P(-M, 10), P(-1, 0), P(1, 0)],
    ['-y', P(10, -M), P(0, -1), P(0, 1)],
  ])('junction at the %s limit: outward refused, inward accepted', (_n, start, out, inn) => {
    const d = nodeDoc({ J1: start })
    expect(valid(d)).toBe(true)
    const before = clone(d)
    expect(moveObjects(d, ['J1'], out)).toBe(d)
    const ok = moveObjects(d, ['J1'], inn)
    expect(ok).not.toBe(d)
    expect(valid(ok)).toBe(true)
    expect(nodePos(ok, 'J1')).toEqual(P(start.x + inn.x, start.y + inn.y))
    expect(d).toEqual(before)
  })

  function boilerDoc(x: number): SystemDescription {
    return {
      version: 3,
      components: [{ id: 'B1', type: 'boiler', position: P(x, 0), parameters: { supply_temp_f: 180 } }],
      nodes: [{ id: 'J1', position: P(x - 10, 0) }],
      pipes: [
        { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [P(x + 2, 0), P(x + 2, 3), P(x - 10, 3), P(x - 10, 0)] },
      ],
      rooms: [],
      duct_nodes: [],
      ducts: [],
    }
  }

  it('a component whose port anchor passes the limit still moves alone (L87: it no longer drags the pipe end past the limit)', () => {
    const d = boilerDoc(M - 2) // out anchor at x = M
    expect(valid(d)).toBe(true)
    const m = moveObjects(d, ['B1'], P(1, 0)) // centre M-1; anchor M+1 is not a route end, so it is allowed
    expect(m).not.toBe(d)
    expect(m.pipes[0].route).toEqual(d.pipes[0].route)
    expect(m.pipes[0].a).toBeUndefined()
    expect(valid(m)).toBe(true)
  })

  it('coincident-end detour at the limit is refused; the mirrored layout away from the edge is accepted', () => {
    const edge = nodeDoc({ J1: P(M - 1, 0), J2: P(M, 0) }, [
      { id: 'P1', a: { id: 'J1' }, b: { id: 'J2' }, route: [P(M - 1, 0), P(M, 0)] },
    ])
    expect(valid(edge)).toBe(true)
    expect(moveObjects(edge, ['J1'], P(1, 0))).toBe(edge) // fixed +1 detour would reach x = M + 1
    const mirrored = nodeDoc({ J1: P(0, 0), J2: P(1, 0) }, [
      { id: 'P1', a: { id: 'J1' }, b: { id: 'J2' }, route: [P(0, 0), P(1, 0)] },
    ])
    const ok = moveObjects(mirrored, ['J1'], P(1, 0))
    expect(ok).not.toBe(mirrored)
    expect(valid(ok)).toBe(true)
    expect(nodePos(ok, 'J1')).toEqual(P(1, 0))
    expect(ok.pipes[0].route.length).toBeGreaterThan(2) // normal detour
  })

  it('dragSegment at the limit: +1 refused, -1 accepted', () => {
    const d = nodeDoc({ J1: P(0, M) }, [{ id: 'P1', a: { id: 'J1' }, route: [P(0, M), P(2, M)] }])
    expect(valid(d)).toBe(true)
    expect(dragSegment(d, { pipeId: 'P1', index: 0 }, 1)).toBe(d)
    const ok = dragSegment(d, { pipeId: 'P1', index: 0 }, -1)
    expect(ok).not.toBe(d)
    expect(valid(ok)).toBe(true)
    expect(ok.pipes[0].route.some((p) => p.y === M - 1)).toBe(true)
  })

  it('dragSegment that jogs two attached ends out of range is refused; inward is accepted', () => {
    const d = nodeDoc({ J1: P(0, M), J2: P(5, M) }, [
      { id: 'P1', a: { id: 'J1' }, b: { id: 'J2' }, route: [P(0, M), P(5, M)] },
    ])
    expect(valid(d)).toBe(true)
    expect(dragSegment(d, { pipeId: 'P1', index: 0 }, 1)).toBe(d)
    const ok = dragSegment(d, { pipeId: 'P1', index: 0 }, -1)
    expect(ok).not.toBe(d)
    expect(valid(ok)).toBe(true)
    expect(ok.pipes[0].a).toEqual(d.pipes[0].a)
    expect(ok.pipes[0].b).toEqual(d.pipes[0].b)
  })

  it('mixed selection where only one object would leave the range: nothing moves', () => {
    const d = nodeDoc({ J1: P(M, 0), J2: P(0, 0) })
    expect(moveObjects(d, ['J1', 'J2'], P(1, 0))).toBe(d)
    const ok = moveObjects(d, ['J1', 'J2'], P(-1, 0))
    expect(nodePos(ok, 'J1')).toEqual(P(M - 1, 0))
    expect(nodePos(ok, 'J2')).toEqual(P(-1, 0))
  })
})
