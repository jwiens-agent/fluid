// V2.1.1-T9 (PLAN 70.3.2): the store's commit path runs the geometric pass.
// Checked by removing `connectByGeometry` from `applyDoc` in store.ts: this test must fail.
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore } from './store'
import type { SystemDescription } from './model/schema'

const st = () => useFluidStore.getState()
const P = (x: number, y: number) => ({ x, y })

// An open pipe end at (12,10): exactly where a new boiler at (10,10) has its out connector.
const DOC: SystemDescription = {
  ...EMPTY_DOC,
  pipes: [{ id: 'P1', route: [P(12, 10), P(12, 4)] }],
}

beforeEach(() => {
  st().resetDocument(DOC)
  st().setView('water')
})

describe('addObject runs the geometric pass', () => {
  it('a boiler whose out connector lands on an open pipe end connects; one undo removes both', () => {
    const id = st().addObject('boiler', P(10, 10))
    expect(st().doc.pipes[0].a).toEqual({ id, port: 'out' })
    expect(st().history.past.length).toBe(1)
    st().undo()
    expect(st().doc.components).toEqual([])
    expect(st().doc.pipes[0].a).toBeUndefined()
    expect(st().doc).toEqual(DOC)
  })
})
