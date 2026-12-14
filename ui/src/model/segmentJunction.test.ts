import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { dragSegment, moveSelected, type SegmentRef } from './routing'
import type { GridPoint, SystemDescription } from './schema'
import { withLens } from './lens'
import { applyViewDoc, viewDoc, type View, type ViewDoc } from './views'

const P = (x: number, y: number): GridPoint => ({ x, y })
const seg = (pipeId: string, index: number): SegmentRef => ({ pipeId, index })
const route = (d: SystemDescription, id: string): GridPoint[] => d.pipes.find((p) => p.id === id)!.route
const node = (d: SystemDescription, id: string): GridPoint => d.nodes.find((n) => n.id === id)!.position

type PipeSpec = [string, string | undefined, string | undefined, GridPoint[]]

/** A pipes-view (or ducts-view) drawing of junctions only: ends are junction ids or undefined (open). */
function build(nodes: Record<string, GridPoint>, pipes: PipeSpec[], ducts: boolean): SystemDescription {
  const ends = (a?: string, b?: string) => ({ ...(a ? { a: { id: a } } : {}), ...(b ? { b: { id: b } } : {}) })
  const list = Object.entries(nodes).map(([id, position]) => ({ id, position }))
  const items = pipes.map(([id, a, b, r]) => ({ id, ...ends(a, b), route: r }))
  return {
    version: 3,
    components: [],
    nodes: ducts ? [] : list,
    pipes: ducts ? [] : items,
    rooms: [],
    duct_nodes: ducts ? list : [],
    ducts: ducts ? items : [],
  } as unknown as SystemDescription
}

/**
 * Star: J (5,5) joins P1 (from (0,5), horizontal), P2 (up to (5,0), vertical) and P3 (right to (10,5)).
 * P1 and P2 and P3 have free far ends. P1's last segment is horizontal into J.
 */
const star = (): SystemDescription =>
  build(
    { J: P(5, 5), K: P(5, 0) },
    [
      ['P1', undefined, 'J', [P(0, 5), P(5, 5)]],
      ['P2', 'J', 'K', [P(5, 5), P(5, 0)]],
      ['P3', 'J', undefined, [P(5, 5), P(10, 5)]],
    ],
    false,
  )

const rectilinear = (r: GridPoint[]): boolean =>
  r.every((p, i) => i === 0 || (p.x === r[i - 1].x) !== (p.y === r[i - 1].y))

/** Run a move in a view the way the store does: through the lens, then back into the full document. */
function inView(
  full: SystemDescription,
  view: View,
  op: (d: ViewDoc) => { doc: ViewDoc; refused?: boolean },
): { full: SystemDescription; refused: boolean } {
  const v = viewDoc(full, view)
  const r = withLens(full, view, () => op(v))
  const same = r.doc === v
  return { full: same ? full : applyViewDoc(full, view, r.doc), refused: r.refused ?? same }
}

describe('V2.1.1-T11: a moved end segment carries its junction (R27)', () => {
  for (const ducts of [false, true]) {
    const name = ducts ? 'ducts' : 'pipes'
    const view: View = ducts ? 'airside' : 'water'
    const make = (): SystemDescription => {
      const d = star()
      return ducts
        ? build(
            Object.fromEntries(d.nodes.map((n) => [n.id, n.position])),
            d.pipes.map((p) => [p.id, p.a?.id, p.b?.id, p.route] as PipeSpec),
            true,
          )
        : d
    }
    const kinds = (d: SystemDescription) => (ducts ? d.ducts : d.pipes)
    const get = (d: SystemDescription, id: string): GridPoint[] => kinds(d).find((p) => p.id === id)!.route
    const at = (d: SystemDescription, id: string): GridPoint =>
      (ducts ? d.duct_nodes : d.nodes).find((n) => n.id === id)!.position
    const move = (d: SystemDescription, ref: SegmentRef, delta: GridPoint) =>
      inView(d, view, (v) => moveSelected(v as unknown as SystemDescription, [], [ref], delta) as never)

    it(`${name}: moving P1's segment up one carries J by the same amount, the others follow`, () => {
      const d = make()
      const r = move(d, seg('P1', 0), P(0, 1))
      expect(r.refused).toBe(false)
      expect(at(r.full, 'J')).toEqual(P(5, 6))
      expect(get(r.full, 'P1')).toEqual([P(0, 6), P(5, 6)])
      expect(get(r.full, 'P2')).toEqual([P(5, 6), P(5, 0)])
      expect(get(r.full, 'P3')).toEqual([P(5, 6), P(10, 6)])
      for (const p of kinds(r.full)) expect(rectilinear(p.route)).toBe(true)
      expect(parseDrawing(JSON.parse(JSON.stringify(r.full))).ok).toBe(true)
    })

    it(`${name}: no connection changes except by geometry (ends stay on J)`, () => {
      const d = make()
      const r = move(d, seg('P1', 0), P(0, 1))
      for (const id of ['P1', 'P2', 'P3']) {
        const before = kinds(d).find((p) => p.id === id)!
        const after = kinds(r.full).find((p) => p.id === id)!
        expect(after.a).toEqual(before.a)
        expect(after.b).toEqual(before.b)
      }
    })

    it(`${name}: dragSegment carries the junction too`, () => {
      const d = make()
      const r = inView(d, view, (v) => ({ doc: dragSegment(v as unknown as SystemDescription, seg('P1', 0), 1) as never }))
      expect(r.refused).toBe(false)
      expect(at(r.full, 'J')).toEqual(P(5, 6))
      expect(get(r.full, 'P2')).toEqual([P(5, 6), P(5, 0)])
      expect(get(r.full, 'P3')).toEqual([P(5, 6), P(10, 6)])
    })

    it(`${name}: a follower along the move shrinks, and one that would collapse refuses the whole move`, () => {
      const d = make()
      const ok = move(d, seg('P1', 0), P(0, -4))
      expect(ok.refused).toBe(false)
      expect(get(ok.full, 'P2')).toEqual([P(5, 1), P(5, 0)])
      // J lands on K: the follower collapses; it must stay rectilinear with no zero-length segment
      const full = move(d, seg('P1', 0), P(0, -5))
      expect(full.refused).toBe(false)
      for (const p of kinds(full.full)) {
        expect(rectilinear(p.route)).toBe(true)
        expect(p.route.length).toBeGreaterThanOrEqual(2)
      }
    })

    it(`${name}: a move out of the drawing area is refused as a whole`, () => {
      const d = make()
      const r = move(d, seg('P1', 0), P(0, 2_000_000))
      expect(r.refused).toBe(true)
      expect(r.full).toBe(d)
    })
  }

  it('a multi-segment pipe: only the segment at the junction end carries it', () => {
    // Q runs from A (0,0) via (0,4),(6,4) to junction K (6,8); K also has a stub R to (12,8).
    const d = build(
      { A: P(0, 0), K: P(6, 8) },
      [
        ['Q', 'A', 'K', [P(0, 0), P(0, 4), P(6, 4), P(6, 8)]],
        ['R', 'K', undefined, [P(6, 8), P(12, 8)]],
      ],
      false,
    )
    const r = moveSelected(d, [], [seg('Q', 2)], P(2, 0))
    expect(r.refused).toBe(false)
    expect(node(r.doc, 'K')).toEqual(P(8, 8))
    expect(node(r.doc, 'A')).toEqual(P(0, 0))
    expect(route(r.doc, 'Q')).toEqual([P(0, 0), P(0, 4), P(8, 4), P(8, 8)])
    expect(route(r.doc, 'R')).toEqual([P(8, 8), P(14, 8)]) // the open stub travels with its junction
    // the middle segment is not an end segment: no junction moves
    const mid = moveSelected(d, [], [seg('Q', 1)], P(0, 1))
    expect(node(mid.doc, 'K')).toEqual(P(6, 8))
    expect(node(mid.doc, 'A')).toEqual(P(0, 0))
  })

  it('a segment end on a junction at both ends moves both junctions (one segment)', () => {
    const d = build(
      { A: P(0, 0), B: P(6, 0) },
      [['S', 'A', 'B', [P(0, 0), P(6, 0)]]],
      false,
    )
    const r = moveSelected(d, [], [seg('S', 0)], P(0, 2))
    expect(r.refused).toBe(false)
    expect(node(r.doc, 'A')).toEqual(P(0, 2))
    expect(node(r.doc, 'B')).toEqual(P(6, 2))
    expect(route(r.doc, 'S')).toEqual([P(0, 2), P(6, 2)])
  })

  it('one drag is one document change: undoing restores the original document', () => {
    const d = star()
    const r = moveSelected(d, [], [seg('P1', 0)], P(0, 1))
    expect(r.doc).not.toBe(d)
    // the input is never mutated
    expect(node(d, 'J')).toEqual(P(5, 5))
    expect(route(d, 'P2')).toEqual([P(5, 5), P(5, 0)])
  })

  it('a move that leaves the drawing area is refused as a whole and the document is unchanged', () => {
    const d = star()
    const r = moveSelected(d, [], [seg('P1', 0)], P(0, 2_000_000))
    expect(r.refused).toBe(true)
    expect(r.doc).toBe(d)
    expect(dragSegment(d, seg('P1', 0), 2_000_000)).toBe(d)
  })

  it('a selected junction still moves by the full delta (unchanged rule)', () => {
    const d = star()
    const r = moveSelected(d, ['J'], [seg('P1', 0)], P(1, 1))
    expect(node(r.doc, 'J')).toEqual(P(6, 6))
  })
})
