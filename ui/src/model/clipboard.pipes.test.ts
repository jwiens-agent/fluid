/** V2.1.1-T13: copy, cut and paste with pipes, ducts and junctions (R29, R30.1, 70.5.3), criteria 1, 2 and 5. */
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC, NOTICE_NO_ROOM, useFluidStore } from '../store'
import { parseDrawing } from './checkDrawing'
import { pasteComponents } from './clipboard'
import { defaultAirSideParameters } from './defaults'
import type { GridPoint, Pipe, PipeEnd, SystemDescription } from './schema'
import { viewDoc, type View, type ViewDoc } from './views'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const P = (x: number, y: number): GridPoint => ({ x, y })
const shown = (): ViewDoc => viewDoc(st().doc, st().view)
const obj = (id: string) => shown().components.find((c) => c.id === id)!
const line = (id: string): Pipe => shown().pipes.find((p) => p.id === id)!

/** The id prefixes of each view: a source or room (`S`), a junction (`J`) and a pipe or duct (`P`). */
const NAMES = {
  water: { S: 'B', J: 'J', P: 'P' },
  airside: { S: 'R', J: 'DJ', P: 'D' },
} as const

interface Parts {
  sources?: [number, number][]
  coils?: [number, number][]
  nodes?: [number, number][]
  pipes?: Omit<Pipe, 'id'>[]
}

/** Load a drawing of one view. Ids count from 1 per kind. Every component has `in` at x-2 and `out` at x+2. */
function load(view: View, { sources = [], coils = [], nodes = [], pipes = [] }: Parts): void {
  const n = NAMES[view]
  const water = view === 'water'
  const src = sources.map(([x, y], i) => ({
    id: `${n.S}${i + 1}`,
    ...(water
      ? { type: 'boiler', position: P(x, y), parameters: { supply_temp_f: 170 } }
      : { position: P(x, y), parameters: { load_btu_hr: 9000, setpoint_f: 75 } }),
  }))
  const cs = coils.map(([x, y], i) => ({
    id: `C${i + 1}`,
    type: 'coil',
    ...(water ? { position: P(x, y) } : { airside: { position: P(x, y) } }),
    parameters: defaultAirSideParameters(),
  }))
  const js = nodes.map(([x, y], i) => ({ id: `${n.J}${i + 1}`, position: P(x, y) }))
  const ps = pipes.map((p, i) => ({ id: `${n.P}${i + 1}`, ...p }))
  const doc = {
    ...EMPTY_DOC,
    components: water ? [...src, ...cs] : cs,
    ...(water ? { nodes: js, pipes: ps } : { rooms: src, duct_nodes: js, ducts: ps }),
  } as unknown as SystemDescription
  const r = parseDrawing(JSON.parse(JSON.stringify(doc)))
  if (!r.ok) throw new Error((r as { message: string }).message)
  expect(r.doc).toEqual(doc) // the test drawing is settled
  st().setView('water')
  st().resetDocument(r.doc)
  st().setView(view)
}

/** The document reopens unchanged, and no unplaced coil has a pipe or duct in the view it is missing from. */
function settled(): void {
  const doc = st().doc
  expect(parseDrawing(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true, doc })
  const without = (at: 'position' | 'airside') => new Set(doc.components.filter((c) => !(at in c)).map((c) => c.id))
  const ends = (ps: Pipe[]) => ps.flatMap((p) => [p.a?.id, p.b?.id])
  expect(ends(doc.pipes).filter((id) => without('position').has(id!))).toEqual([])
  expect(ends(doc.ducts).filter((id) => without('airside').has(id!))).toEqual([])
}

/** Run `act`: exactly one undo step, exact undo and redo, every state settled. */
function oneStep(act: () => void): void {
  const before = structuredClone(st().doc)
  const n = past()
  act()
  const after = structuredClone(st().doc)
  expect(past()).toBe(n + 1)
  settled()
  st().undo()
  expect(st().doc).toEqual(before)
  settled()
  st().redo()
  expect(st().doc).toEqual(after)
  settled()
}

beforeEach(() => {
  st().setView('water')
  st().resetDocument(EMPTY_DOC)
  useFluidStore.setState({ clipboard: null, clipboardView: null, notice: null })
})

describe.each(['water', 'airside'] as const)('%s view', (view) => {
  const n = NAMES[view]
  const S = (i: number, port: 'in' | 'out'): PipeEnd => ({ id: `${n.S}${i}`, port })
  const C = (i: number, port: 'in' | 'out'): PipeEnd => ({ id: `C${i}`, port })
  const J = (i: number): PipeEnd => ({ id: `${n.J}${i}` })
  const L = (i: number) => `${n.P}${i}`

  /** S1 → J1 → C1 → C2, all at y = 10. C2 is the outside component. The third line has a name and a colour. */
  const group = () =>
    load(view, {
      sources: [[10, 10]],
      coils: [[30, 10], [50, 10]],
      nodes: [[20, 10]],
      pipes: [
        { a: S(1, 'out'), b: J(1), route: [P(12, 10), P(20, 10)] },
        { a: J(1), b: C(1, 'in'), route: [P(20, 10), P(28, 10)] },
        { name: 'Out', color: '#0090ff', a: C(1, 'out'), b: C(2, 'in'), route: [P(32, 10), P(32, 14), P(48, 14), P(48, 10)] },
      ],
    })
  const picked = [`${n.S}1`, 'C1', `${n.J}1`, L(1), L(2), L(3)]

  describe('criterion 1: a group with internal lines and one that leaves the group', () => {
    it('pastes copies with new ids, internal lines connected, the outside line open, at the pointer, selected', () => {
      group()
      const original = structuredClone(shown())
      st().setSelection(picked)
      st().copy()
      expect(past()).toBe(0)
      // the group spans x 10..48, y 10..14: centre (29, 12) lands on (60, 52), so the offset is (31, 40)
      st().paste(P(60, 52))
      expect(st().selection).toEqual([`${n.S}2`, 'C3', `${n.J}2`, L(4), L(5), L(6)])
      expect(st().segments).toEqual([])
      expect(obj(`${n.S}2`).position).toEqual(P(41, 50))
      expect(obj('C3').position).toEqual(P(61, 50))
      expect(shown().nodes.at(-1)).toEqual({ id: `${n.J}2`, position: P(51, 50) })
      expect(shown().pipes.slice(3)).toEqual([
        { id: L(4), a: S(2, 'out'), b: J(2), route: [P(43, 50), P(51, 50)] },
        { id: L(5), a: J(2), b: C(3, 'in'), route: [P(51, 50), P(59, 50)] },
        { id: L(6), name: 'Out', color: '#0090ff', a: C(3, 'out'), route: [P(63, 50), P(63, 54), P(79, 54), P(79, 50)] },
      ])
      // the originals are untouched
      expect(shown().nodes.slice(0, 1)).toEqual(original.nodes)
      expect(shown().pipes.slice(0, 3)).toEqual(original.pipes)
      expect(st().notice).toBeNull()
    })

    it('is one undo step', () => {
      group()
      st().setSelection(picked)
      st().copy()
      oneStep(() => st().paste(P(60, 52)))
    })

    it('a line selected by a click on one of its segments is copied whole', () => {
      group()
      st().selectSegment({ pipeId: L(3), index: 1 })
      st().copy()
      st().paste(P(60, 52))
      expect(st().selection).toEqual([L(4)])
      expect(st().segments).toEqual([])
      expect(line(L(4)).route).toEqual([P(52, 50), P(52, 54), P(68, 54), P(68, 50)])
      expect([line(L(4)).a, line(L(4)).b]).toEqual([undefined, undefined])
    })

    it('a line between two copied objects that is not itself selected is not copied', () => {
      group()
      st().setSelection([`${n.S}1`, `${n.J}1`])
      st().copy()
      st().paste(P(60, 52))
      expect(shown().pipes).toHaveLength(3)
      expect(st().selection).toEqual([`${n.S}2`, `${n.J}2`])
    })

    it('repeated pastes are separate groups with continuing ids', () => {
      group()
      st().setSelection(picked)
      st().copy()
      st().paste(P(60, 52))
      st().paste(P(60, 82))
      expect(st().selection).toEqual([`${n.S}3`, 'C4', `${n.J}3`, L(7), L(8), L(9)])
      expect([line(L(7)).a, line(L(8)).b, line(L(9)).a]).toEqual([S(3, 'out'), C(4, 'in'), C(4, 'out')])
      settled()
    })

    it('a paste that would push a route outside the drawing area is refused whole', () => {
      group()
      st().setSelection([L(3)])
      st().copy()
      const doc = st().doc
      st().paste(P(999_995, 0))
      expect(st().doc).toBe(doc)
      expect(past()).toBe(0)
      expect(st().notice).toBe(NOTICE_NO_ROOM)
    })

    it('later edits of the originals do not change the clipboard', () => {
      group()
      st().setSelection(picked)
      st().copy()
      const clip = structuredClone(st().clipboard)
      st().moveSelection(P(0, 7))
      st().paste(P(60, 52))
      expect(st().clipboard).toEqual(clip)
      expect(line(L(4)).route).toEqual([P(43, 50), P(51, 50)])
    })
  })

  describe('criterion 2: cut', () => {
    it('cut then paste gives the same group, and the cut is one undo step', () => {
      group()
      st().setSelection(picked)
      oneStep(() => st().cut())
      expect(shown().components.map((c) => c.id)).toEqual(['C2'])
      expect([shown().nodes, shown().pipes, st().selection]).toEqual([[], [], []])
      oneStep(() => st().paste(P(60, 52)))
      expect(shown().pipes).toEqual([
        { id: L(1), a: S(1, 'out'), b: J(1), route: [P(43, 50), P(51, 50)] },
        { id: L(2), a: J(1), b: C(3, 'in'), route: [P(51, 50), P(59, 50)] },
        { id: L(3), name: 'Out', color: '#0090ff', a: C(3, 'out'), route: [P(63, 50), P(63, 54), P(79, 54), P(79, 50)] },
      ])
      expect(obj('C3').position).toEqual(P(61, 50))
    })

    it('cut removes what Delete removes; an unselected line on a cut object is not on the clipboard', () => {
      group()
      const objects = [`${n.S}1`, 'C1']
      st().setSelection(objects)
      st().deleteSelection()
      const deleted = st().doc
      st().undo()
      st().setSelection(objects)
      st().cut()
      expect(st().doc).toEqual(deleted)
      expect(st().clipboard!.map((o) => o.id)).toEqual(objects)
    })

    it('a junction alone is cut, with the lines that end on it', () => {
      group()
      st().setSelection([`${n.J}1`])
      oneStep(() => st().cut())
      expect(st().clipboard!.map((o) => o.id)).toEqual([`${n.J}1`])
      expect(shown().nodes).toEqual([])
      expect(shown().pipes.map((p) => p.id)).toEqual([L(3)])
    })

    it('a line alone, by segment click, is cut alone', () => {
      group()
      st().selectSegment({ pipeId: L(2), index: 0 })
      oneStep(() => st().cut())
      expect(shown().pipes.map((p) => p.id)).toEqual([L(1), L(3)])
      expect(st().segments).toEqual([])
    })
  })

  describe('criterion 5: the geometric pass after a paste', () => {
    it('a pasted open end that lands on an existing connector connects', () => {
      load(view, { sources: [[60, 40]], pipes: [{ route: [P(0, 0), P(10, 0)] }] })
      st().setSelection([L(1)])
      st().copy()
      oneStep(() => st().paste(P(53, 40))) // (48,40) to (58,40), which is S1's `in`
      expect(line(L(2))).toEqual({ id: L(2), b: S(1, 'in'), route: [P(48, 40), P(58, 40)] })
    })

    it('a pasted open end that lands on an existing junction connects', () => {
      load(view, { nodes: [[58, 40]], pipes: [{ route: [P(0, 0), P(10, 0)] }] })
      st().setSelection([L(1)])
      st().copy()
      st().paste(P(53, 40))
      expect(line(L(2)).b).toEqual(J(1))
    })

    it('an existing open end connects to a pasted component whose connector lands on it', () => {
      load(view, { sources: [[60, 40]], pipes: [{ route: [P(0, 0), P(10, 0)] }] })
      st().setSelection([`${n.S}1`])
      st().copy()
      st().paste(P(12, 0))
      expect(line(L(1)).b).toEqual(S(2, 'in'))
    })
  })

  describe('points shared by several connectors (70.3 rule B)', () => {
    it('a pasted open end that lands on a shared point stays open', () => {
      // S1.out and C1.in are both at (62, 40)
      load(view, { sources: [[60, 40]], coils: [[64, 40]], pipes: [{ route: [P(0, 0), P(10, 0)] }] })
      st().setSelection([L(1)])
      st().copy()
      oneStep(() => st().paste(P(57, 40)))
      expect(line(L(2))).toEqual({ id: L(2), route: [P(52, 40), P(62, 40)] })
    })

    /** S1.out and C1.in share (12, 10). L1 is on S1.out, L2 on C1.in, L3 is open there. */
    const stacked = () =>
      load(view, {
        sources: [[10, 10]],
        coils: [[14, 10]],
        pipes: [
          { a: S(1, 'out'), route: [P(12, 10), P(12, 0)] },
          { a: C(1, 'in'), route: [P(12, 10), P(12, 20)] },
          { route: [P(12, 10), P(12, 30)] },
        ],
      })

    it('a copied group that holds a shared point keeps each line on its own copy, and an open end open', () => {
      stacked()
      st().setSelection([`${n.S}1`, 'C1', L(1), L(2), L(3)])
      st().copy()
      oneStep(() => st().paste(P(60, 60)))
      expect([line(L(4)).a, line(L(5)).a, line(L(6)).a]).toEqual([S(2, 'out'), C(2, 'in'), undefined])
      expect([line(L(1)).a, line(L(2)).a, line(L(3)).a]).toEqual([S(1, 'out'), C(1, 'in'), undefined])
    })

    it('with one of the two objects copied, the point is no longer shared, so every end there is on that copy', () => {
      stacked()
      st().setSelection([`${n.S}1`, L(1), L(2), L(3)])
      st().copy()
      st().paste(P(60, 60))
      expect([line(L(4)).a, line(L(5)).a, line(L(6)).a]).toEqual([S(2, 'out'), S(2, 'out'), S(2, 'out')])
      settled()
    })

    it('a group pasted exactly on top of its original: every line keeps its own object', () => {
      group()
      st().setSelection(picked)
      st().copy()
      oneStep(() => st().paste(P(29, 12)))
      expect(shown().pipes.map((p) => [p.a, p.b])).toEqual([
        [S(1, 'out'), J(1)],
        [J(1), C(1, 'in')],
        [C(1, 'out'), C(2, 'in')],
        [S(2, 'out'), J(2)],
        [J(2), C(3, 'in')],
        [C(3, 'out'), C(2, 'in')], // one connector there: the open end connects
      ])
    })
  })

  // 71.4: paste remapping has a property test.
  it('property: random groups paste as exact translated copies and the originals keep their connections', () => {
    let s = view === 'water' ? 11 : 12
    const rnd = (k: number) => (s = (s * 48271) % 2147483647) % k
    let pasted = 0
    for (let round = 0; round < 60; round++) {
      // a small grid, so shared points and lucky landings are common
      const at = (): [number, number] => [4 * rnd(6), 4 * rnd(4)]
      const many = (k: number) => Array.from({ length: 1 + rnd(k) }, at)
      load(view, { sources: many(3), coils: many(3), nodes: many(3).map(([x, y]): [number, number] => [x + 2, y]) })
      const targets = (p: GridPoint): PipeEnd[] => [
        ...shown().components.flatMap((c) => [
          ...(c.position!.x - 2 === p.x && c.position!.y === p.y ? [{ id: c.id, port: 'in' as const }] : []),
          ...(c.position!.x + 2 === p.x && c.position!.y === p.y ? [{ id: c.id, port: 'out' as const }] : []),
        ]),
        ...shown().nodes.filter((j) => j.position.x === p.x && j.position.y === p.y).map((j) => ({ id: j.id })),
      ]
      // a random stored reference (or none) on a shared point, as older files can have
      const pick = (p: GridPoint): PipeEnd | undefined => {
        const t = targets(p)
        return t.length === 1 ? t[0] : t[rnd(t.length + 1)]
      }
      const drawn = Array.from({ length: 6 }, (_, i) => {
        const [x, y] = at()
        const route = [P(x + 2, y), P(x + 2 + 4 * (1 + rnd(3)), y)]
        const [a, b] = route.map(pick)
        return { id: L(i + 1), ...(a ? { a } : {}), ...(b ? { b } : {}), route }
      })
      st().resetDocument({ ...st().doc, [view === 'water' ? 'pipes' : 'ducts']: drawn })
      settled()

      const before = structuredClone(shown())
      const all = [...before.components, ...before.nodes, ...before.pipes]
      const sel = all.filter(() => rnd(3) > 0)
      if (sel.length === 0) continue
      st().setSelection(sel.map((o) => o.id))
      st().copy()
      let newIds: string[] = [] // read before oneStep's undo, which drops them from the selection
      oneStep(() => {
        st().paste(P(4 * rnd(12), 4 * rnd(8)))
        newIds = st().selection
      })
      pasted++

      const ids = new Map(sel.map((o, i) => [o.id, newIds[i]]))
      expect(newIds).toHaveLength(sel.length)
      const now = [...shown().components, ...shown().nodes, ...shown().pipes]
      const points = (o: (typeof all)[number]) => ('route' in o ? o.route : [o.position!])
      const copyOf = (o: (typeof all)[number]) => now.find((x) => x.id === ids.get(o.id))!
      const [from, to] = [points(sel[0])[0], points(copyOf(sel[0]))[0]]
      for (const o of sel) {
        const c = copyOf(o)
        expect(all.some((x) => x.id === c.id)).toBe(false)
        expect(points(c)).toEqual(points(o).map((p) => P(p.x + to.x - from.x, p.y + to.y - from.y)))
        if (!('route' in o) || !('route' in c)) continue
        for (const e of ['a', 'b'] as const) {
          // an end on a copied object is on that object's copy
          const end = o[e]
          if (end && ids.has(end.id)) expect(c[e]).toEqual({ ...end, id: ids.get(end.id) })
        }
      }
      // connected ends of the originals never change
      for (const p of before.pipes) for (const e of ['a', 'b'] as const) if (p[e]) expect(line(p.id)[e]).toEqual(p[e])
    }
    expect(pasted).toBeGreaterThan(50)
  })
})

it('pasteComponents is pure: the inputs are not changed or shared', () => {
  const doc: SystemDescription = {
    ...EMPTY_DOC,
    nodes: [{ id: 'J1', position: P(0, 0) }],
    pipes: [{ id: 'P1', a: { id: 'J1' }, route: [P(0, 0), P(4, 0)] }],
  }
  const clip = [...doc.nodes, ...doc.pipes]
  const before = JSON.stringify([doc, clip])
  const r = pasteComponents(doc, clip, P(2, 10))!
  expect(r).toMatchObject({ ids: ['J2', 'P2'], skipped: 0 })
  expect(r.doc.pipes[1]).toEqual({ id: 'P2', a: { id: 'J2' }, route: [P(0, 10), P(4, 10)] })
  r.doc.pipes[1].route[0].x = 99
  expect(JSON.stringify([doc, clip])).toBe(before)
})
