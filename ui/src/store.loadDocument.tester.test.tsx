// Tester: loadDocument keeps valid segment refs (round 1 fix on P3-T6).
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from './model/checkDrawing'
import { useFluidStore } from './store'

const r = parseDrawing(JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/ac5-bent.json`, 'utf8')))
if ('message' in r) throw new Error(r.message)
const DOC = r.doc
const st = () => useFluidStore.getState()

beforeEach(() => {
  st().resetDocument(DOC)
  st().setSelection([])
})

describe('P3-T6 round 1 tester: loadDocument and segments', () => {
  it('reopening an identical document keeps the segment selection', () => {
    st().selectSegment({ pipeId: 'P2', index: 1 })
    st().addSegment({ pipeId: 'P5', index: 1 })
    st().loadDocument(structuredClone(DOC))
    expect(st().segments).toEqual([{ pipeId: 'P2', index: 1 }, { pipeId: 'P5', index: 1 }])
  })

  it('a pipe missing from the loaded document drops only its segment refs', () => {
    st().selectSegment({ pipeId: 'P2', index: 1 })
    st().addSegment({ pipeId: 'P5', index: 1 })
    st().loadDocument({ ...structuredClone(DOC), pipes: DOC.pipes.filter((p) => p.id !== 'P5') })
    expect(st().segments).toEqual([{ pipeId: 'P2', index: 1 }])
  })

  it('a changed route drops the ref; resetDocument still clears everything', () => {
    st().selectSegment({ pipeId: 'P2', index: 1 })
    const d = structuredClone(DOC)
    const p2 = d.pipes.find((p) => p.id === 'P2')!
    p2.route = p2.route.map((q, i) => (i === 1 || i === 2 ? { ...q, x: q.x + 1 } : q))
    st().loadDocument(d)
    expect(st().segments).toEqual([])
    st().selectSegment({ pipeId: 'P2', index: 1 })
    st().resetDocument(DOC)
    expect(st().segments).toEqual([])
  })
})
