// P2-T9 AC1: editor store tests. Every document action is one history entry and
// clears `result`; selection, tool and the other actions are not history
// entries; undo/redo restore `doc` exactly and bump `revision`; vanished ids
// leave the selection.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from './model/checkDrawing'
import type { CalculationResult, SystemDescription } from './model/schema'
import { EMPTY_DOC, NOTICE_NO_ROOM, selectShownDoc, useFluidStore } from './store'

const fixture = (name: string): SystemDescription => {
  const r = parseDrawing(
    JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/${name}.json`, 'utf8')),
  )
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const RESULT: CalculationResult = { version: 4, status: 'ok', results: {}, errors: [], warnings: [] }
const st = () => useFluidStore.getState()
const past = () => st().history.past.length

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
  st().setCalcState({ state: 'idle' })
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().showNotice(null)
  useFluidStore.setState({ clipboard: null })
})

describe('initial state', () => {
  it('starts with an empty v3 document and no history', () => {
    expect(st().doc).toEqual({ version: 4, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [] })
    expect(st().history).toEqual({ past: [], future: [], coalesceKey: null })
    expect(st().selection).toEqual([])
    expect(st().tool).toEqual({ kind: 'select' })
    expect(st().gesture).toBeNull()
    expect(st().pointer).toBeNull()
    expect(st().clipboard).toBeNull()
  })
})

describe('document actions: one history entry each, result cleared', () => {
  beforeEach(() => st().resetDocument(fixture('ac5-bent')))

  const cases: [string, () => void][] = [
    ['addObject', () => st().addObject('boiler', { x: 50, y: 50 })],
    ['deleteSelection', () => (st().setSelection(['C1']), st().deleteSelection())],
    ['updateParameters', () => st().updateParameters('C1', { load_btu_hr: 70000 })],
    ['rename', () => st().rename('C1', 'Zone')],
    ['setColor', () => st().setColor(['C1', 'P1'], '#8e4ec6')],
    ['moveSelection', () => (st().setSelection(['C1']), st().moveSelection({ x: 1, y: 0 }))],
    ['dragSegment', () => st().dragSegment({ pipeId: 'P1', index: 0 }, 1)],
    ['cut', () => (st().setSelection(['C1']), st().cut())],
    ['paste', () => (st().setSelection(['C1']), st().copy(), st().paste({ x: 60, y: 60 }))],
    ['loadDocument', () => st().loadDocument(fixture('single-loop'))],
    ['clearDrawing', () => st().clearDrawing()],
  ]

  it.each(cases)('%s', (_name, act) => {
    st().setResult(RESULT)
    const before = past()
    const prevDoc = st().doc
    act()
    expect(past()).toBe(before + 1)
    expect(st().history.past[before]).toBe(prevDoc)
    expect(st().doc).not.toBe(prevDoc)
    expect(st().result).toBeNull()
    expect(st().history.future).toEqual([])
  })

  it('a document action clears redo', () => {
    st().rename('C1', 'a')
    st().undo()
    expect(st().history.future).toHaveLength(1)
    st().rename('C1', 'b')
    expect(st().history.future).toEqual([])
  })

  it('pipeClick finishing a pipe is one undo step and clears result; earlier clicks are not steps', () => {
    st().resetDocument(fixture('single-loop'))
    st().setTool({ kind: 'pipe', draft: null })
    st().setResult(RESULT)
    const before = past()
    st().pipeClick({ x: 50, y: 50 })
    st().pipeClick({ x: 50, y: 56 })
    expect(past()).toBe(before)
    expect(st().result).toBe(RESULT)
    st().pipeClick({ x: 56, y: 56 })
    st().pipeEscape() // finishes with b open
    expect(past()).toBe(before + 1)
    expect(st().result).toBeNull()
    expect(st().doc.pipes.at(-1)?.b).toBeUndefined()
  })
})

describe('no-ops add no history entry and keep the result', () => {
  beforeEach(() => st().resetDocument(fixture('ac5-bent')))

  const noops: [string, () => void][] = [
    ['deleteSelection with empty selection', () => st().deleteSelection()],
    ['updateParameters with the same value', () => st().updateParameters('C1', { load_btu_hr: -60000 })],
    ['updateParameters with an invalid value (refused)', () => st().updateParameters('C1', { dt_f: 0 })],
    ['updateParameters on an unknown id', () => st().updateParameters('Z9', { dt_f: 1 })],
    ['rename to the same name', () => st().rename('C1', 'Coil 1')],
    ['setColor with the same colour', () => st().setColor(['C1'], '#0090ff')],
    ['setColor on a junction', () => st().setColor(['J1'], '#0090ff')],
    ['moveSelection with nothing selected', () => st().moveSelection({ x: 1, y: 1 })],
    ['moveSelection past the drawing area (refused)', () => (st().setSelection(['C1']), st().moveSelection({ x: 2_000_000, y: 0 }))],
    // L87 (R2 → R29.3, V2.1.1-T13): was "no component selected", with J1 selected. A junction alone is now cut.
    ['cut with nothing selected', () => (st().setSelection([]), st().cut())],
    ['paste with an empty clipboard', () => st().paste({ x: 1, y: 1 })],
    ['pipeClick while the pipe tool is off', () => st().pipeClick({ x: 1, y: 1 })],
    ['undo with nothing to undo', () => st().undo()],
    ['redo with nothing to redo', () => st().redo()],
  ]

  it.each(noops)('%s', (_name, act) => {
    st().setResult(RESULT)
    const doc = st().doc
    const h = st().history
    const rev = st().revision
    act()
    expect(st().doc).toBe(doc)
    expect(st().history.past).toEqual(h.past)
    expect(st().history.future).toEqual(h.future)
    expect(st().result).toBe(RESULT)
    expect(st().revision).toBe(rev)
  })

  it('clearDrawing on an empty drawing adds no history entry', () => {
    st().resetDocument(EMPTY_DOC)
    st().clearDrawing()
    expect(past()).toBe(0)
  })
})

describe('addObject', () => {
  it('returns the new id, selects the new object and uses the next free id of its prefix', () => {
    expect(st().addObject('boiler', { x: 5, y: 5 })).toBe('B1')
    expect(st().addObject('boiler', { x: 15, y: 5 })).toBe('B2')
    expect(st().addObject('chiller', { x: 25, y: 5 })).toBe('CH1')
    expect(st().addObject('coil', { x: 35, y: 5 })).toBe('C1')
    expect(st().addObject('junction', { x: 45, y: 5 })).toBe('J1')
    expect(st().selection).toEqual(['J1'])
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1', 'B2', 'CH1', 'C1'])
    expect(st().doc.components[0]).toEqual({
      id: 'B1',
      type: 'boiler',
      position: { x: 5, y: 5 },
      parameters: { supply_temp_f: 180 },
    })
    expect(past()).toBe(5)
  })

  it('refuses a position outside the drawing area: no object, no history, a notice', () => {
    expect(st().addObject('coil', { x: 1_000_001, y: 0 })).toBe('')
    expect(st().doc).toBe(EMPTY_DOC)
    expect(past()).toBe(0)
    expect(st().notice).toBe(NOTICE_NO_ROOM)
  })
})

describe('undo and redo', () => {
  it('restore doc exactly, bump revision and walk the whole history', () => {
    st().resetDocument(fixture('ac5-bent'))
    const d0 = st().doc
    st().rename('C1', 'one')
    const d1 = st().doc
    st().setColor(['P1'], '#e5484d')
    const d2 = st().doc
    const rev = st().revision
    st().undo()
    expect(st().doc).toBe(d1)
    expect(st().revision).toBe(rev + 1)
    st().undo()
    expect(st().doc).toBe(d0)
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(fixture('ac5-bent')))
    expect(st().revision).toBe(rev + 2)
    st().redo()
    st().redo()
    expect(st().doc).toBe(d2)
    expect(st().revision).toBe(rev + 4)
    expect(st().history.future).toEqual([])
  })

  it('clears result', () => {
    st().addObject('boiler', { x: 5, y: 5 })
    st().setResult(RESULT)
    st().undo()
    expect(st().result).toBeNull()
    st().setResult(RESULT)
    st().redo()
    expect(st().result).toBeNull()
  })

  it('removes vanished ids from the selection', () => {
    st().addObject('boiler', { x: 5, y: 5 })
    st().addObject('coil', { x: 25, y: 5 })
    st().setSelection(['B1', 'C1'])
    st().undo() // C1 vanishes
    expect(st().selection).toEqual(['B1'])
    st().redo()
    expect(st().selection).toEqual(['B1']) // not re-added
    st().undo()
    st().undo() // B1 vanishes too
    expect(st().selection).toEqual([])
  })

  it('a deleted selection leaves the selection; undo does not bring it back', () => {
    st().resetDocument(fixture('ac5-bent'))
    st().setSelection(['C1', 'J1'])
    st().deleteSelection()
    expect(st().selection).toEqual([])
    st().undo()
    expect(st().selection).toEqual([])
    expect(st().doc.components.map((c) => c.id)).toContain('C1')
  })

  it('cancels a gesture and drops a pipe draft', () => {
    st().resetDocument(fixture('ac5-bent'))
    st().rename('C1', 'x')
    st().setGesture({ kind: 'move', delta: { x: 1, y: 0 } })
    st().setTool({ kind: 'pipe', draft: { start: { kind: 'empty', point: { x: 1, y: 1 } }, points: [{ x: 1, y: 1 }] } })
    st().undo()
    expect(st().gesture).toBeNull()
    expect(st().tool).toEqual({ kind: 'pipe', draft: null })
  })
})

describe('coalescing (Inspector field edits, E17)', () => {
  beforeEach(() => st().resetDocument(fixture('ac5-bent')))

  it('consecutive edits with the same key are one undo step; endCoalesce ends the session', () => {
    st().updateParameters('C1', { load_btu_hr: 1 }, 'C1.load_btu_hr')
    st().updateParameters('C1', { load_btu_hr: 12 }, 'C1.load_btu_hr')
    st().updateParameters('C1', { load_btu_hr: 123 }, 'C1.load_btu_hr')
    expect(past()).toBe(1)
    st().endCoalesce()
    st().updateParameters('C1', { load_btu_hr: 1234 }, 'C1.load_btu_hr')
    expect(past()).toBe(2)
    st().undo()
    expect(st().doc.components.find((c) => c.id === 'C1')?.parameters).toMatchObject({ load_btu_hr: 123 })
    st().undo()
    expect(st().doc.components.find((c) => c.id === 'C1')?.parameters).toMatchObject({ load_btu_hr: -60000 })
  })

  it('a different key starts a new step', () => {
    st().updateParameters('C1', { load_btu_hr: 5 }, 'C1.load_btu_hr')
    st().updateParameters('C1', { dt_f: 5 }, 'C1.dt_f')
    expect(past()).toBe(2)
  })
})

describe('not undo steps', () => {
  beforeEach(() => st().resetDocument(fixture('ac5-bent')))

  it('selection, tool, gesture, pointer, notice, field validity, calc state and result add no history entry', () => {
    st().select('C1')
    st().selectAdd(['C2'])
    st().selectRemove('C1')
    st().setSelection(['B1', 'P1'])
    st().selectSegment({ pipeId: 'P1', index: 1 })
    st().copy()
    st().setTool({ kind: 'place', object: 'coil' })
    st().setGesture({ kind: 'move', delta: { x: 1, y: 1 } })
    st().setPointer({ x: 3, y: 4 })
    st().showNotice('hello')
    st().setFieldValidity('C1.dt_f', 'bad')
    st().setCalcState({ state: 'running' })
    st().setResult(RESULT)
    expect(past()).toBe(0)
    expect(st().history.future).toEqual([])
    // and they keep the result (except setResult, which sets it)
    expect(st().result).toBe(RESULT)
    st().select('C2')
    st().setSelection([])
    expect(st().result).toBe(RESULT)
  })

  it('resetDocument replaces doc, empties history, bumps revision and keeps no stale state', () => {
    st().rename('C1', 'x')
    st().setSelection(['C1'])
    st().setFieldValidity('C1.dt_f', 'bad')
    const rev = st().revision
    const doc = fixture('single-loop')
    st().resetDocument(doc)
    expect(st().doc).toBe(doc)
    expect(st().history).toEqual({ past: [], future: [], coalesceKey: null })
    expect(st().revision).toBe(rev + 1)
    expect(st().selection).toEqual([])
    expect(st().invalidFields).toEqual({})
    expect(st().result).toBeNull()
  })

  it('loadDocument is undoable and clearDrawing is undoable', () => {
    const before = st().doc
    st().loadDocument(fixture('single-loop'))
    expect(st().revision).toBeGreaterThan(0)
    st().undo()
    expect(st().doc).toBe(before)
    st().clearDrawing()
    expect(st().doc.components).toEqual([])
    st().undo()
    expect(st().doc).toBe(before)
  })
})

describe('selection actions', () => {
  beforeEach(() => st().resetDocument(fixture('ac5-bent')))

  it('select replaces; selectAdd and setSelection keep ids unique in insertion order', () => {
    st().select('C1')
    expect(st().selection).toEqual(['C1'])
    st().selectAdd(['C2', 'C1', 'J1'])
    expect(st().selection).toEqual(['C1', 'C2', 'J1'])
    st().selectRemove('C2')
    expect(st().selection).toEqual(['C1', 'J1'])
    st().setSelection(['J2', 'J2', 'B1'])
    expect(st().selection).toEqual(['J2', 'B1'])
    st().select(null)
    expect(st().selection).toEqual([])
  })

  it('a segment is selected only by its ref; refs of vanished pipes or bad indexes are dropped', () => {
    const ref = { pipeId: 'P1', index: 0 }
    st().selectSegment(ref)
    expect(st().segments).toEqual([ref])
    expect(st().selection).toEqual([])
    st().selectSegment({ pipeId: 'P1', index: 99 })
    expect(st().segments).toEqual([])
    st().selectSegment(ref)
    st().selectAdd(['C1']) // leaves segments alone
    expect(st().segments).toEqual([ref])
    st().setSelection(['C1']) // replaces both lists
    expect(st().segments).toEqual([])
  })
})

describe('copy, cut and paste', () => {
  beforeEach(() => st().resetDocument(fixture('ac5-bent')))

  // L87 (R2 → R29.1, V2.1.1-T13): junctions and pipes are copied too. Was "with components only".
  it('copy fills the clipboard with every selected object and leaves the doc alone', () => {
    const doc = st().doc
    st().setSelection(['C1', 'J1', 'P1'])
    st().copy()
    expect(st().clipboard?.map((c) => c.id)).toEqual(['C1', 'J1', 'P1'])
    expect(past()).toBe(0)
    expect(st().doc).toBe(doc)
    st().setSelection([])
    st().copy() // empty result leaves the clipboard unchanged
    expect(st().clipboard?.map((c) => c.id)).toEqual(['C1', 'J1', 'P1'])
    st().setSelection(['J1'])
    st().copy() // a junction alone is a copy
    expect(st().clipboard?.map((c) => c.id)).toEqual(['J1'])
  })

  it('cut removes the components and their pipes in one step and fills the clipboard', () => {
    st().setSelection(['C1'])
    st().cut()
    expect(st().clipboard?.map((c) => c.id)).toEqual(['C1'])
    expect(st().doc.components.map((c) => c.id)).not.toContain('C1')
    expect(st().doc.pipes.some((p) => p.a?.id === 'C1' || p.b?.id === 'C1')).toBe(false)
    expect(past()).toBe(1)
    expect(st().selection).toEqual([])
  })

  it('paste adds copies with new ids, selects them, and repeated paste makes more', () => {
    st().setSelection(['C1', 'C2'])
    st().copy()
    st().paste({ x: 60, y: 40 })
    expect(st().selection).toEqual(['C4', 'C5'])
    expect(past()).toBe(1)
    st().paste({ x: 60, y: 40 })
    expect(st().selection).toEqual(['C6', 'C7'])
    expect(st().doc.components).toHaveLength(8)
  })

  it('paste outside the drawing area is refused with a notice', () => {
    st().setSelection(['C1'])
    st().copy()
    st().paste({ x: 2_000_000, y: 0 })
    expect(past()).toBe(0)
    expect(st().notice).toBe(NOTICE_NO_ROOM)
  })
})

describe('pipe tool actions', () => {
  it('pipeClick shows a notice for a refusal and keeps the draft; pipeEscape with no draft turns the tool off', () => {
    st().resetDocument(fixture('single-loop'))
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick({ x: 80, y: 80 })
    expect(st().tool.kind === 'pipe' && st().tool).toMatchObject({ draft: { points: [{ x: 80, y: 80 }] } })
    st().pipeClick({ x: 80, y: 80 }) // the last point again
    expect(st().notice).toBeTruthy()
    st().pipeEscape() // draft with no segment: discarded
    expect(st().tool).toEqual({ kind: 'pipe', draft: null })
    expect(past()).toBe(0)
    st().pipeEscape() // no draft: tool off
    expect(st().tool).toEqual({ kind: 'select' })
  })

  it('replacing the document drops a pipe draft', () => {
    st().setTool({ kind: 'pipe', draft: { start: { kind: 'empty', point: { x: 1, y: 1 } }, points: [{ x: 1, y: 1 }] } })
    st().loadDocument(fixture('single-loop'))
    expect(st().tool).toEqual({ kind: 'pipe', draft: null })
  })
})

describe('selectShownDoc', () => {
  beforeEach(() => st().resetDocument(fixture('ac5-bent')))

  it('is the document itself with no gesture, a box gesture or a pointer move', () => {
    expect(selectShownDoc(st())).toBe(st().doc)
    st().setGesture({ kind: 'box', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, additive: false })
    expect(selectShownDoc(st())).toBe(st().doc)
  })

  it('applies a move gesture from the original document, memoized, and never touches doc', () => {
    st().setSelection(['C1'])
    const doc = st().doc
    st().setGesture({ kind: 'move', delta: { x: 3, y: 0 } })
    const shown = selectShownDoc(st())
    expect(shown).not.toBe(doc)
    expect(shown.components.find((c) => c.id === 'C1')?.position.x).toBe(
      (doc.components.find((c) => c.id === 'C1')?.position.x ?? 0) + 3,
    )
    expect(selectShownDoc(st())).toBe(shown)
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
    st().setGesture({ kind: 'move', delta: { x: 4, y: 0 } })
    expect(selectShownDoc(st()).components.find((c) => c.id === 'C1')?.position.x).toBe(
      (doc.components.find((c) => c.id === 'C1')?.position.x ?? 0) + 4,
    )
  })

  it('applies a move gesture, with the selected segments', () => {
    const doc = st().doc
    st().selectSegment({ pipeId: 'P1', index: 0 })
    st().setGesture({ kind: 'move', delta: { x: 0, y: 1 } })
    const shown = selectShownDoc(st())
    expect(shown.pipes.find((p) => p.id === 'P1')?.route).not.toEqual(doc.pipes.find((p) => p.id === 'P1')?.route)
    expect(st().doc).toBe(doc)
  })
})

describe('pointer', () => {
  it('setPointer ignores an unchanged point (no needless updates)', () => {
    st().setPointer({ x: 1, y: 2 })
    const first = st().pointer
    st().setPointer({ x: 1, y: 2 })
    expect(st().pointer).toBe(first)
    st().setPointer(null)
    expect(st().pointer).toBeNull()
  })
})

describe('invalid fields', () => {
  it('setFieldValidity registers and clears a message', () => {
    st().setFieldValidity('C1.dt_f', 'Must be greater than 0.')
    expect(st().invalidFields).toEqual({ 'C1.dt_f': 'Must be greater than 0.' })
    st().setFieldValidity('C1.dt_f', null)
    expect(st().invalidFields).toEqual({})
  })
})

describe('T9 fix round 2: a selected pipe moves whole in a store drag (70.3.3)', () => {
  it('moving a component with its pipe, the far end outside the group, is one undo step', () => {
    const doc = {
      version: 4,
      components: [
        { id: 'B1', type: 'boiler', position: { x: 10, y: 10 }, parameters: { supply_temp_f: 180 } },
        { id: 'C1', type: 'coil', position: { x: 30, y: 10 }, parameters: { coil_type: 'direct_load', load_btu_hr: -1000, dt_f: 20 } },
      ],
      nodes: [],
      pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [{ x: 12, y: 10 }, { x: 28, y: 10 }] }],
      rooms: [],
      duct_nodes: [],
      ducts: [],
    } as unknown as SystemDescription
    st().resetDocument(doc)
    const before = past()
    st().setSelection(['B1', 'P1'])
    st().moveSelection({ x: 0, y: 3 })
    const p = st().doc.pipes[0]
    expect(p.route).toEqual([{ x: 12, y: 13 }, { x: 28, y: 13 }])
    expect(p.a).toEqual({ id: 'B1', port: 'out' })
    expect(p.b).toBeUndefined()
    expect(past()).toBe(before + 1)
    st().undo()
    expect(st().doc).toBe(doc)
  })
})
