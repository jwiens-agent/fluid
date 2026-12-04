// Tester: independent, hand-computed store checks for P3-T6 on ac5-bent.
// P5 = 24,11 26,11 26,23 13,23 13,20 (seg 1 vertical at x=26). P2 = 13,10 16,10 16,7 20,7 20,11.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from './model/checkDrawing'
import { useFluidStore } from './store'

const r = parseDrawing(JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/ac5-bent.json`, 'utf8')))
if ('message' in r) throw new Error(r.message)
const DOC = r.doc
const st = () => useFluidStore.getState()
const pts = (id: string) => st().doc.pipes.find((p) => p.id === id)!.route.map((q) => `${q.x},${q.y}`).join(' ')

beforeEach(() => {
  st().resetDocument(DOC)
  st().setSelection([])
  st().showNotice(null)
})

describe('P3-T6 tester', () => {
  it('Right on two vertical segments of different pipes: each +1, one undo step each', () => {
    st().selectSegment({ pipeId: 'P2', index: 1 })
    st().addSegment({ pipeId: 'P5', index: 1 })
    const n0 = st().history.past.length
    st().moveSelection({ x: 1, y: 0 })
    expect(pts('P2')).toBe('13,10 17,10 17,7 20,7 20,11')
    expect(pts('P5')).toBe('24,11 27,11 27,23 13,23 13,20')
    expect(st().history.past.length).toBe(n0 + 1)
    expect(st().segments).toEqual([{ pipeId: 'P2', index: 1 }, { pipeId: 'P5', index: 1 }])
    st().undo()
    expect(pts('P5')).toBe('24,11 26,11 26,23 13,23 13,20')
    expect(pts('P2')).toBe('13,10 16,10 16,7 20,7 20,11')
  })

  it('along-length nudge of a vertical segment is a no-op: no history, no notice', () => {
    st().selectSegment({ pipeId: 'P5', index: 1 })
    const n0 = st().history.past.length
    st().moveSelection({ x: 0, y: 1 })
    expect(st().history.past.length).toBe(n0)
    expect(st().notice).toBeNull()
    expect(pts('P5')).toBe('24,11 26,11 26,23 13,23 13,20')
  })

  it('deleteSelection with a segment removes the whole pipe, undo restores it', () => {
    st().selectSegment({ pipeId: 'P3', index: 1 })
    st().deleteSelection()
    expect(st().doc.pipes.some((p) => p.id === 'P3')).toBe(false)
    st().undo()
    expect(st().doc.pipes.some((p) => p.id === 'P3')).toBe(true)
  })
})
