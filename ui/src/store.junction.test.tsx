// V2.1.1-T11 fix round 1: carry moves through the store (history, refusal) and the two reviewer repros.
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from './model/checkDrawing'
import type { GridPoint, SystemDescription } from './model/schema'
import { NOTICE_MOVE_REFUSED, useFluidStore } from './store'

const P = (x: number, y: number): GridPoint => ({ x, y })
const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const ref = (pipeId: string, index: number) => ({ pipeId, index })
const route = (id: string) => st().doc.pipes.find((p) => p.id === id)!.route
const pipe = (id: string) => st().doc.pipes.find((p) => p.id === id)!
const node = (id: string) => st().doc.nodes.find((n) => n.id === id)!.position
const rectilinear = (r: GridPoint[]): boolean => r.every((p, i) => i === 0 || (p.x === r[i - 1].x) !== (p.y === r[i - 1].y))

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

/** F1 repro: L ends on J, R starts on J; both selected segments are index 0 / horizontal. */
const shared = () =>
  mk({ J: P(13, 8) }, [
    ['L', undefined, 'J', [P(5, 8), P(13, 8)]],
    ['R', 'J', undefined, [P(13, 8), P(21, 8)]],
  ])

/** F2 repro: follower F joins A and B, which move by different deltas. */
const pair = () =>
  mk({ A: P(13, 8), B: P(23, 15) }, [
    ['SA', undefined, 'A', [P(5, 8), P(13, 8)]],
    ['SB', 'B', undefined, [P(23, 15), P(23, 25)]],
    ['F', 'A', 'B', [P(13, 8), P(23, 8), P(23, 15)]],
  ])

beforeEach(() => {
  st().resetDocument(shared())
  st().setResult(null)
  st().setGesture(null)
  st().showNotice(null)
})

describe('T11 through the store', () => {
  it('F1: two selected end segments sharing a junction, one nudge: J moves one square, one undo step', () => {
    const start = shared()
    st().resetDocument(start)
    st().setSelection([], [ref('L', 0), ref('R', 0)])
    st().moveSelection(P(0, 1))
    expect(st().notice).toBeNull()
    expect(node('J')).toEqual(P(13, 9))
    expect(pipe('L').b).toEqual({ id: 'J' })
    expect(pipe('R').a).toEqual({ id: 'J' })
    expect(route('L')).toEqual([P(5, 9), P(13, 9)])
    expect(route('R')).toEqual([P(13, 9), P(21, 9)])
    for (const p of st().doc.pipes) expect(rectilinear(p.route)).toBe(true)
    expect(parseDrawing(JSON.parse(JSON.stringify(st().doc))).ok).toBe(true)
    expect(past()).toBe(1)
    st().undo()
    expect(st().doc).toEqual(start)
    expect(past()).toBe(0)
  })

  it('F2: a follower between two junctions that move by different deltas keeps both ends', () => {
    const start = pair()
    st().resetDocument(start)
    st().setSelection([], [ref('SA', 0), ref('SB', 0)])
    st().moveSelection(P(2, 1))
    expect(st().notice).toBeNull()
    expect(node('A')).toEqual(P(13, 9))
    expect(node('B')).toEqual(P(25, 15))
    expect(pipe('F').a).toEqual({ id: 'A' })
    expect(pipe('F').b).toEqual({ id: 'B' })
    expect(route('F')).toEqual([P(13, 9), P(25, 9), P(25, 15)])
    for (const p of st().doc.pipes) expect(rectilinear(p.route)).toBe(true)
    expect(past()).toBe(1)
    st().undo()
    expect(st().doc).toEqual(start)
  })

  it('a refused carry move shows the notice, leaves the document and adds no history entry', () => {
    const start = shared()
    st().resetDocument(start)
    st().setSelection([], [ref('L', 0)])
    st().moveSelection(P(0, 2_000_000))
    expect(st().notice).toBe(NOTICE_MOVE_REFUSED)
    expect(st().doc).toBe(start)
    expect(past()).toBe(0)
  })

  it('a single-segment carry is one undo step through the store', () => {
    const start = shared()
    st().resetDocument(start)
    st().setSelection([], [ref('L', 0)])
    st().moveSelection(P(0, 1))
    expect(node('J')).toEqual(P(13, 9))
    expect(past()).toBe(1)
    st().undo()
    expect(st().doc).toEqual(start)
  })
})
