import { describe, expect, it } from 'vitest'
import { shiftRemoveSegment } from './selection'

describe('shiftRemoveSegment whole-route removal (T12 fix round 1, tester)', () => {
  it('drops every ref of the route, keeps other routes, whichever leg is hit', () => {
    const segs = [
      { pipeId: 'A', index: 0 },
      { pipeId: 'A', index: 2 },
      { pipeId: 'B', index: 1 },
    ]
    for (const idx of [0, 1, 2, 3]) {
      const r = shiftRemoveSegment(['A', 'B'], segs, { pipeId: 'A', index: idx })
      expect(r.selection).toEqual(['B'])
      expect(r.segments).toEqual([{ pipeId: 'B', index: 1 }])
    }
  })
  it('does not mutate its inputs and is a no-op for an unselected route', () => {
    const sel = ['B']
    const segs = [{ pipeId: 'B', index: 0 }]
    const r = shiftRemoveSegment(sel, segs, { pipeId: 'Z', index: 0 })
    expect(r.selection).toEqual(['B'])
    expect(r.segments).toEqual([{ pipeId: 'B', index: 0 }])
    expect(sel).toEqual(['B'])
    expect(segs).toHaveLength(1)
  })
})
