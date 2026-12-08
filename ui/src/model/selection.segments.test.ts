import { describe, expect, it } from 'vitest'
import type { SegmentRef } from './routing'
import type { GridPoint, SystemDescription } from './schema'
import { addSegments, keepSegments, removeSegment, sameSegment, selectedObjectIds, shiftRemoveSegment } from './selection'

const P = (x: number, y: number): GridPoint => ({ x, y })
const seg = (pipeId: string, index: number): SegmentRef => ({ pipeId, index })

const doc = (): SystemDescription =>
  ({
    version: 3, rooms: [], duct_nodes: [], ducts: [],
    components: [],
    nodes: [{ id: 'J1', position: P(0, 0) }],
    pipes: [
      { id: 'P1', a: { id: 'J1' }, route: [P(0, 0), P(5, 0), P(5, 5)] },
      { id: 'P2', route: [P(0, 9), P(4, 9)] },
    ],
  }) as SystemDescription

describe('segment selection helpers', () => {
  it('sameSegment compares pipe id and index', () => {
    expect(sameSegment(seg('P1', 0), seg('P1', 0))).toBe(true)
    expect(sameSegment(seg('P1', 0), seg('P1', 1))).toBe(false)
    expect(sameSegment(seg('P1', 0), seg('P2', 0))).toBe(false)
  })
  it('addSegments is idempotent, keeps order, and does not mutate', () => {
    const start = [seg('P1', 1)]
    const once = addSegments(start, [seg('P2', 0), seg('P1', 1), seg('P2', 0)])
    expect(once).toEqual([seg('P1', 1), seg('P2', 0)])
    expect(addSegments(once, [seg('P2', 0), seg('P1', 1)])).toEqual(once)
    expect(start).toEqual([seg('P1', 1)])
    expect(addSegments([], [])).toEqual([])
  })
  it('removeSegment removes only that ref', () => {
    expect(removeSegment([seg('P1', 0), seg('P1', 1), seg('P2', 0)], seg('P1', 1))).toEqual([seg('P1', 0), seg('P2', 0)])
    expect(removeSegment([seg('P1', 0)], seg('P9', 0))).toEqual([seg('P1', 0)])
  })
  it('Shift on a segment removes the ref and its pipe from the selection (25.2)', () => {
    const r = shiftRemoveSegment(['A', 'P1', 'B'], [seg('P1', 0), seg('P2', 0)], seg('P1', 0))
    expect(r.selection).toEqual(['A', 'B'])
    expect(r.segments).toEqual([seg('P2', 0)])
    const none = shiftRemoveSegment(['A'], [], seg('P1', 0))
    expect(none).toEqual({ selection: ['A'], segments: [] })
  })
  it('selectedObjectIds orders selection first, then new pipe ids, without duplicates', () => {
    expect(selectedObjectIds(['A', 'P2'], [seg('P1', 0), seg('P2', 0), seg('P1', 1)])).toEqual(['A', 'P2', 'P1'])
    expect(selectedObjectIds([], [])).toEqual([])
    expect(selectedObjectIds(['A'], [])).toEqual(['A'])
  })
  it('keepSegments keeps refs on untouched pipes and drops changed or deleted ones', () => {
    const prev = doc()
    const refs = [seg('P1', 0), seg('P2', 0)]
    // same reference
    expect(keepSegments(refs, prev, prev)).toEqual(refs)
    // deep-equal copy keeps both
    expect(keepSegments(refs, prev, JSON.parse(JSON.stringify(prev)))).toEqual(refs)
    // P1 route changed, P2 untouched
    const edited = { ...prev, pipes: [{ ...prev.pipes[0], route: [P(0, 0), P(6, 0), P(6, 5)] }, prev.pipes[1]] }
    expect(keepSegments(refs, prev, edited)).toEqual([seg('P2', 0)])
    // P2 deleted
    const deleted = { ...prev, pipes: [prev.pipes[0]] }
    expect(keepSegments(refs, prev, deleted)).toEqual([seg('P1', 0)])
    // ref to a pipe that was never there
    expect(keepSegments([seg('NOPE', 0)], prev, prev)).toEqual([])
  })
})
