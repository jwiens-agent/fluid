import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { copyComponents, cutComponents, pasteComponents } from './clipboard'
import { canRedo, canUndo, commit, emptyHistory, endCoalesce, HISTORY_LIMIT, redo, undo, type History } from './history'
import { addObject, deleteObjects, rename, setColor, updateParameters } from './ops'
import { boxSelect, clickSelection, pruneSelection } from './selection'
import type { SystemDescription } from './schema'

const NAMES = ['ac5-backwards', 'ac5-bent', 'ac5-parallel-coils', 'boiler-chiller-series', 'chiller-parallel', 'series-coils', 'single-loop', 'two-loops']
const load = (n: string): SystemDescription => {
  const r = parseDrawing(JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/${n}.json`, 'utf8')))
  if (!r.ok) throw new Error('fixture')
  return r.doc
}
const J = (x: unknown): string => JSON.stringify(x)
const roundTrips = (d: SystemDescription): void => {
  const r = parseDrawing(JSON.parse(J(d)))
  expect(r.ok).toBe(true)
  if (r.ok) expect(J(r.doc)).toBe(J(d))
}

describe('tester: history', () => {
  it('undo/redo on empty history is null', () => {
    const d = load('single-loop')
    expect(undo(emptyHistory(), d)).toBeNull()
    expect(redo(emptyHistory(), d)).toBeNull()
    expect(canUndo(emptyHistory())).toBe(false)
    expect(canRedo(emptyHistory())).toBe(false)
  })

  it('real-op chain of 250 steps: only 200 undos possible, each exactly equals its JSON snapshot; redo restores', () => {
    let doc = load('single-loop')
    let h: History = emptyHistory()
    const snaps: string[] = [J(doc)]
    for (let i = 0; i < 250; i++) {
      const next = addObject(doc, 'coil', { x: i, y: -i })!.doc
      h = commit(h, doc, next)
      doc = next
      snaps.push(J(doc))
    }
    expect(h.past.length).toBe(HISTORY_LIMIT)
    let cur = doc
    for (let i = 0; i < 200; i++) {
      const s = undo(h, cur)!
      h = s.history
      cur = s.doc
      expect(J(cur)).toBe(snaps[249 - i])
    }
    expect(undo(h, cur)).toBeNull()
    for (let i = 0; i < 200; i++) {
      const s = redo(h, cur)!
      h = s.history
      cur = s.doc
      expect(J(cur)).toBe(snaps[51 + i])
    }
    expect(J(cur)).toBe(snaps[250])
    expect(redo(h, cur)).toBeNull()
  })

  it('coalesced steps undo as one and redo restores the last state', () => {
    const d0 = load('single-loop')
    const id = d0.components.find((c) => c.type === 'coil')!.id
    let h = emptyHistory()
    let doc = d0
    for (const v of [100, 200, 300]) {
      const next = updateParameters(doc, id, { load_btu_hr: v })
      h = commit(h, doc, next, `${id}.load`)
      doc = next
    }
    expect(h.past.length).toBe(1)
    const u = undo(h, doc)!
    expect(J(u.doc)).toBe(J(d0))
    const r = redo(u.history, u.doc)!
    expect(J(r.doc)).toBe(J(doc))
    // after redo a same-key commit must NOT merge into the redone step
    const n2 = updateParameters(r.doc, id, { load_btu_hr: 400 })
    const h2 = commit(r.history, r.doc, n2, `${id}.load`)
    expect(h2.past.length).toBe(2)
  })

  it('commit after undo drops redo; endCoalesce splits steps; no-op commit keeps history', () => {
    const a = load('single-loop')
    const b = addObject(a, 'coil', { x: 0, y: 0 })!.doc
    const c = addObject(b, 'coil', { x: 4, y: 0 })!.doc
    let h = commit(commit(emptyHistory(), a, b, 'k'), b, c, 'k')
    expect(h.past.length).toBe(1)
    h = endCoalesce(h)
    const d = addObject(c, 'coil', { x: 8, y: 0 })!.doc
    h = commit(h, c, d, 'k')
    expect(h.past.length).toBe(2)
    const u = undo(h, d)!
    expect(canRedo(u.history)).toBe(true)
    const e = addObject(u.doc, 'chiller', { x: 0, y: 8 })!.doc
    const h3 = commit(u.history, u.doc, e)
    expect(h3.future).toEqual([])
    expect(commit(h3, e, e)).toBe(h3)
  })
})

describe('tester: ops over every v2 fixture', () => {
  for (const n of NAMES) {
    it(`${n}: add/rename/color/params/delete chain stays parseable, inputs untouched`, () => {
      const orig = load(n)
      const snap = J(orig)
      let d = orig
      const added = addObject(d, 'junction', { x: 100, y: 100 })!
      d = added.doc
      roundTrips(d)
      const comp = orig.components[0]
      d = rename(d, comp.id, 'Renamed')
      d = setColor(d, [comp.id, orig.pipes[0].id, added.id], '#112233')
      roundTrips(d)
      expect(d.nodes.find((x) => x.id === added.id)).not.toHaveProperty('color')
      d = setColor(d, [comp.id, orig.pipes[0].id], null)
      d = rename(d, comp.id, comp.name ?? '')
      expect(d.components[0]).not.toHaveProperty('color')
      expect(J({ ...d.components[0], color: undefined })).toBe(J({ ...orig.components[0], color: undefined }))
      d = deleteObjects(d, orig.components.map((c) => c.id))
      expect(d.pipes.length).toBe(orig.pipes.filter((p) => p.a.id.startsWith('J') && p.b.id.startsWith('J')).length)
      roundTrips(d)
      expect(J(orig)).toBe(snap)
    })
  }
})

describe('tester: clipboard ids and layout', () => {
  it('paste after cut reuses no live id; ids follow 1+highest; second paste continues', () => {
    const doc = load('ac5-parallel-coils')
    const coils = doc.components.filter((c) => c.type === 'coil').map((c) => c.id)
    expect(coils.length).toBeGreaterThanOrEqual(2)
    const cut = cutComponents(doc, [coils[0]])!
    expect(cut.doc.components.some((c) => c.id === coils[0])).toBe(false)
    const hi = Math.max(...doc.components.filter((c) => c.type === 'coil').map((c) => Number(c.id.slice(1))))
    const p1 = pasteComponents(cut.doc, cut.clipboard, { x: 50, y: 50 })!
    expect(p1.ids).toEqual([`C${hi + 1}`])
    const p2 = pasteComponents(p1.doc, cut.clipboard, { x: 60, y: 50 })!
    expect(p2.ids).toEqual([`C${hi + 2}`])
    expect(p2.doc.components.find((c) => c.id === p2.ids[0])!.position).toEqual({ x: 60, y: 50 })
    expect(p2.doc.pipes).toEqual(cut.doc.pipes)
    roundTrips(p2.doc)
    // clipboard unchanged by pasting
    expect(J(cut.clipboard)).toBe(J(copyComponents(doc, [coils[0]])))
  })

  it('mixed-type paste keeps per-type sequences and relative layout (negative target)', () => {
    const doc = load('boiler-chiller-series')
    const all = doc.components.map((c) => c.id)
    const clip = copyComponents(doc, all)!
    const r = pasteComponents(doc, clip, { x: -30, y: -20 })!
    expect(r.ids.length).toBe(all.length)
    const orig = doc.components
    const dx = r.doc.components[orig.length].position.x - orig[0].position.x
    const dy = r.doc.components[orig.length].position.y - orig[0].position.y
    r.ids.forEach((id, i) => {
      const n = r.doc.components.find((c) => c.id === id)!
      expect(n.type).toBe(orig[i].type)
      expect(n.position).toEqual({ x: orig[i].position.x + dx, y: orig[i].position.y + dy })
      expect(id).not.toBe(orig[i].id)
    })
    expect(new Set(r.doc.components.map((c) => c.id)).size).toBe(r.doc.components.length)
    roundTrips(r.doc)
  })

  it('cut of a lone component with a junction-only pipe network removes attached pipes, null for empty clipboard paste', () => {
    const doc = load('ac5-bent')
    expect(pasteComponents(doc, null, { x: 0, y: 0 })).toBeNull()
    expect(pasteComponents(doc, [], { x: 0, y: 0 })).toBeNull()
    const id = doc.components[1].id
    const cut = cutComponents(doc, [id])!
    expect(cut.doc.pipes.every((p) => p.a.id !== id && p.b.id !== id)).toBe(true)
    expect(cut.doc.pipes.length).toBeLessThan(doc.pipes.length)
    roundTrips(cut.doc)
  })
})

describe('tester: selection rules', () => {
  it('add/remove rules: no dupes, order, ctrl+shift, unknown ids pruned', () => {
    let s: string[] = []
    s = clickSelection(s, 'B1')
    s = clickSelection(s, 'C1', { ctrlKey: true })
    s = clickSelection(s, 'C1', { metaKey: true })
    expect(s).toEqual(['B1', 'C1'])
    s = clickSelection(s, 'B1', { shiftKey: true, ctrlKey: true })
    expect(s).toEqual(['C1'])
    s = clickSelection(s, 'ZZ', { shiftKey: true })
    expect(s).toEqual(['C1'])
    expect(clickSelection(s, 'P1')).toEqual(['P1'])
    expect(clickSelection(s, null, { ctrlKey: true })).toEqual([])
  })

  it('box select on fixtures: full box selects everything, additive unions, reversed corners, input not mutated', () => {
    const doc = load('ac5-bent')
    const everything = [...doc.components.map((c) => c.id), ...doc.nodes.map((n) => n.id), ...doc.pipes.map((p) => p.id)]
    const sel = ['KEEP']
    const all = boxSelect(doc, sel, { x: 1000, y: 1000 }, { x: -1000, y: -1000 }, false)
    expect(all).toEqual(everything)
    const add = boxSelect(doc, sel, { x: -1000, y: -1000 }, { x: 1000, y: 1000 }, true)
    expect(add).toEqual(['KEEP', ...everything])
    expect(sel).toEqual(['KEEP'])
    expect(boxSelect(doc, sel, { x: 5000, y: 5000 }, { x: 5010, y: 5010 }, false)).toEqual([])
    expect(boxSelect(doc, sel, { x: 5000, y: 5000 }, { x: 5010, y: 5010 }, true)).toEqual(['KEEP'])
    expect(pruneSelection(['KEEP', ...everything], doc)).toEqual(everything)
  })
})
