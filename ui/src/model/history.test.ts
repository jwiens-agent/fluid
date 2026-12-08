import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, canRedo, canUndo, commit, emptyHistory, endCoalesce, redo, undo, type History } from './history'
import type { SystemDescription } from './schema'

/** A document that differs by one junction's x, so every snapshot is distinct. */
const docN = (n: number): SystemDescription => ({
  version: 3, rooms: [], duct_nodes: [], ducts: [],
  components: [],
  nodes: [{ id: 'J1', position: { x: n, y: 0 } }],
  pipes: [],
})

describe('history', () => {
  it('starts empty', () => {
    const h = emptyHistory()
    expect(h).toEqual({ past: [], future: [], coalesceKey: null })
    expect(canUndo(h)).toBe(false)
    expect(canRedo(h)).toBe(false)
    expect(undo(h, docN(0))).toBeNull()
    expect(redo(h, docN(0))).toBeNull()
  })

  it('250 commits keep the latest 200 (the oldest are trimmed)', () => {
    let h = emptyHistory()
    for (let i = 0; i < 250; i++) h = commit(h, docN(i), docN(i + 1))
    expect(HISTORY_LIMIT).toBe(200)
    expect(h.past).toHaveLength(200)
    expect(h.past[0]).toEqual(docN(50))
    expect(h.past[199]).toEqual(docN(249))
  })

  it('undo × n then redo × n round-trips exactly', () => {
    let h = emptyHistory()
    let cur = docN(0)
    const snapshots = [JSON.stringify(cur)]
    for (let i = 1; i <= 30; i++) {
      const next = docN(i)
      h = commit(h, cur, next)
      cur = next
      snapshots.push(JSON.stringify(cur))
    }
    for (let i = 29; i >= 0; i--) {
      const step = undo(h, cur)
      expect(step).not.toBeNull()
      h = step!.history
      cur = step!.doc
      expect(JSON.stringify(cur)).toBe(snapshots[i])
    }
    expect(canUndo(h)).toBe(false)
    for (let i = 1; i <= 30; i++) {
      const step = redo(h, cur)
      h = step!.history
      cur = step!.doc
      expect(JSON.stringify(cur)).toBe(snapshots[i])
      expect(cur).toEqual(docN(i))
    }
    expect(canRedo(h)).toBe(false)
    expect(redo(h, cur)).toBeNull()
  })

  it('a commit after undo clears redo', () => {
    let h = commit(emptyHistory(), docN(0), docN(1))
    h = commit(h, docN(1), docN(2))
    const step = undo(h, docN(2))!
    expect(step.history.future).toHaveLength(1)
    const h2 = commit(step.history, step.doc, docN(9))
    expect(h2.future).toEqual([])
    expect(canRedo(h2)).toBe(false)
  })

  it('does not mutate its input', () => {
    const h = commit(emptyHistory(), docN(0), docN(1))
    const frozen = JSON.stringify(h)
    commit(h, docN(1), docN(2))
    undo(h, docN(1))
    redo(h, docN(1))
    endCoalesce(h)
    expect(JSON.stringify(h)).toBe(frozen)
  })

  it('a commit with next === prev is a no-op', () => {
    const d = docN(1)
    const h = emptyHistory()
    expect(commit(h, d, d, 'k')).toBe(h)
  })

  describe('coalescing', () => {
    it('merges commits with the same key into one step', () => {
      let h = commit(emptyHistory(), docN(0), docN(1), 'C1.load')
      h = commit(h, docN(1), docN(2), 'C1.load')
      h = commit(h, docN(2), docN(3), 'C1.load')
      expect(h.past).toEqual([docN(0)])
      expect(h.coalesceKey).toBe('C1.load')
      const step = undo(h, docN(3))!
      expect(step.doc).toEqual(docN(0))
      expect(step.history.coalesceKey).toBeNull()
      expect(step.history.future).toEqual([docN(3)])
    })

    it('stops at a different key', () => {
      let h = commit(emptyHistory(), docN(0), docN(1), 'a')
      h = commit(h, docN(1), docN(2), 'b')
      expect(h.past).toEqual([docN(0), docN(1)])
      expect(h.coalesceKey).toBe('b')
    })

    it('stops at endCoalesce', () => {
      let h = commit(emptyHistory(), docN(0), docN(1), 'a')
      h = endCoalesce(h)
      expect(h.coalesceKey).toBeNull()
      h = commit(h, docN(1), docN(2), 'a')
      expect(h.past).toEqual([docN(0), docN(1)])
    })

    it('an un-keyed commit ends coalescing', () => {
      let h = commit(emptyHistory(), docN(0), docN(1), 'a')
      h = commit(h, docN(1), docN(2))
      expect(h.coalesceKey).toBeNull()
      h = commit(h, docN(2), docN(3), 'a')
      expect(h.past).toHaveLength(3)
    })

    it('undo and redo end coalescing', () => {
      let h: History = commit(emptyHistory(), docN(0), docN(1), 'a')
      const u = undo(h, docN(1))!
      h = commit(u.history, u.doc, docN(5), 'a')
      expect(h.past).toEqual([docN(0)])
      const r = undo(h, docN(5))!
      expect(r.history.coalesceKey).toBeNull()
      const rr = redo(r.history, r.doc)!
      expect(rr.history.coalesceKey).toBeNull()
    })

    it('a coalesced commit still clears redo', () => {
      let h = commit(emptyHistory(), docN(0), docN(1), 'a')
      h = { ...h, future: [docN(7)] }
      h = commit(h, docN(1), docN(2), 'a')
      expect(h.future).toEqual([])
    })
  })
})
