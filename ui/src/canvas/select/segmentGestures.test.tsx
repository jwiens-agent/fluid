// P2-T13: segment selection and dragging. Handler-level tests drive
// `segmentGestures` with grid pointers; DOM tests fire pointer events on the
// real hit paths through the Canvas dispatcher.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../../model/checkDrawing'
import type { GridPoint, SystemDescription } from '../../model/schema'
import { EMPTY_DOC, NOTICE_MOVE_REFUSED, selectedObjectIds, selectShownSegments, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import type { CanvasPointer } from '../gestureTypes'
import { handleKeyDown } from '../keyboard'
import { activeSegmentIndexes } from '../PipeLayer'
import { movedSegmentIndex, segmentGestures } from './segmentGestures'

const root = `${process.cwd()}/../schema/examples`
const load = (name: string): SystemDescription => {
  const r = parseDrawing(JSON.parse(readFileSync(`${root}/v2/valid/${name}.json`, 'utf8')))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const BENT = load('ac5-bent')
const st = () => useFluidStore.getState()
const route = (id: string) => st().doc.pipes.find((p) => p.id === id)!.route
const pt = (x: number, y: number): GridPoint => ({ x, y })

const ptr = (x: number, y: number, mods: Partial<CanvasPointer> = {}): CanvasPointer => ({
  button: 0,
  clientX: x * 20,
  clientY: y * 20,
  grid: { x: Math.round(x), y: Math.round(y) },
  exact: { x, y },
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
})
const seg = (pipeId: string, index: number) => ({ kind: 'segment' as const, pipeId, index })

/** Press on a segment at `from`, move to `to`, release there. */
function drag(pipeId: string, index: number, from: [number, number], to: [number, number]) {
  segmentGestures.pointerDown(seg(pipeId, index), ptr(...from))
  segmentGestures.pointerMove(ptr(...to))
  segmentGestures.pointerUp(ptr(...to))
}

function orthogonal(r: readonly GridPoint[]) {
  for (let i = 0; i + 1 < r.length; i++) {
    const same = (r[i].x === r[i + 1].x ? 1 : 0) + (r[i].y === r[i + 1].y ? 1 : 0)
    expect(same).toBe(1) // exactly one coordinate shared: horizontal or vertical, never zero-length
  }
}

beforeEach(() => {
  st().resetDocument(BENT)
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().showNotice(null)
  st().setSelection([])
})

describe('selecting a segment', () => {
  it('every straight segment of the bent pipe can be selected: the segment is selected, the pipe shows as an object', () => {
    const n = route('P1').length - 1
    expect(n).toBeGreaterThanOrEqual(4)
    for (let i = 0; i < n; i++) {
      expect(segmentGestures.pointerDown(seg('P1', i), ptr(0, 0))).toBe(true)
      segmentGestures.pointerUp(ptr(0, 0))
      expect(st().selection).toEqual([])
      expect(st().segments).toEqual([{ pipeId: 'P1', index: i }])
      expect(selectedObjectIds(st())).toEqual(['P1'])
    }
    expect(st().history.past).toHaveLength(0)
  })

  it('a plain press replaces a larger selection; Ctrl/Cmd adds the segment; Shift removes it and its pipe', () => {
    st().setSelection(['C1', 'C2'])
    segmentGestures.pointerDown(seg('P1', 1), ptr(0, 0))
    segmentGestures.pointerUp(ptr(0, 0))
    expect(st().selection).toEqual([])
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 1 }])
    segmentGestures.pointerDown(seg('P2', 0), ptr(0, 0, { ctrlKey: true }))
    segmentGestures.pointerUp(ptr(0, 0))
    expect(st().segments).toEqual([
      { pipeId: 'P1', index: 1 },
      { pipeId: 'P2', index: 0 },
    ])
    st().setSelection(['P1'], st().segments)
    segmentGestures.pointerDown(seg('P1', 1), ptr(0, 0, { shiftKey: true }))
    expect(st().selection).toEqual([]) // its pipe left the whole-object selection too
    expect(st().segments).toEqual([{ pipeId: 'P2', index: 0 }])
    segmentGestures.pointerDown(seg('P3', 0), ptr(0, 0, { metaKey: true }))
    segmentGestures.pointerUp(ptr(0, 0))
    expect(st().segments).toEqual([
      { pipeId: 'P2', index: 0 },
      { pipeId: 'P3', index: 0 },
    ])
  })

  it('a Shift press never starts a drag; a Ctrl press drags the whole selection', () => {
    segmentGestures.pointerDown(seg('P1', 1), ptr(10, 9, { shiftKey: true }))
    segmentGestures.pointerMove(ptr(12, 9))
    expect(st().gesture).toBeNull()
    segmentGestures.pointerUp(ptr(12, 9))
    expect(st().doc).toBe(BENT)
    segmentGestures.pointerDown(seg('P1', 1), ptr(10, 9, { ctrlKey: true }))
    segmentGestures.pointerMove(ptr(12, 9))
    expect(st().gesture).toEqual({ kind: 'move', delta: pt(2, 0) })
    segmentGestures.pointerUp(ptr(12, 9))
    expect(st().history.past).toHaveLength(1)
    expect(route('P1')[1]).toEqual(pt(12, 11))
  })

  it('pointerDown on a node or the pane is not taken', () => {
    expect(segmentGestures.pointerDown({ kind: 'pane' }, ptr(0, 0))).toBe(false)
    expect(segmentGestures.pointerDown({ kind: 'node', id: 'C1' }, ptr(0, 0))).toBe(false)
  })

  it('a click without movement is not a history entry and keeps the selection on the segment', () => {
    drag('P1', 2, [11, 8], [11.3, 8.2])
    expect(st().history.past).toHaveLength(0)
    expect(st().doc).toBe(BENT)
    expect(st().selection).toEqual([])
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 2 }])
    expect(st().gesture).toBeNull()
  })
})

describe('dragging a segment', () => {
  it('moves a middle vertical segment sideways; the neighbours follow and the route stays orthogonal', () => {
    // P1: (9,11) (10,11) (10,8) (13,8) (13,10); segment 1 is the vertical at x = 10.
    drag('P1', 1, [10, 9], [12.2, 9.4])
    expect(route('P1')).toEqual([pt(9, 11), pt(12, 11), pt(12, 8), pt(13, 8), pt(13, 10)])
    orthogonal(route('P1'))
    expect(st().history.past).toHaveLength(1)
    expect(st().selection).toEqual([])
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 1 }])
  })

  it('moves a horizontal segment up or down (perpendicular only)', () => {
    drag('P1', 2, [11, 8], [14, 6]) // x moves by 3 but only y counts: -2
    expect(route('P1')).toEqual([pt(9, 11), pt(10, 11), pt(10, 6), pt(13, 6), pt(13, 10)])
    orthogonal(route('P1'))
  })

  it('snaps to the grid (rounds the offset)', () => {
    drag('P1', 1, [10, 9], [11.4, 9])
    expect(route('P1')[1]).toEqual(pt(11, 11))
    st().undo()
    drag('P1', 1, [10, 9], [11.6, 9])
    expect(route('P1')[1]).toEqual(pt(12, 11))
  })

  it('keeps the attached end and adds a jog at a connector end segment', () => {
    const before = route('P1')
    drag('P1', 0, [9.5, 11], [9.5, 13])
    const after = route('P1')
    expect(after[0]).toEqual(before[0]) // still attached at B1.out
    expect(after).toEqual([pt(9, 11), pt(9, 13), pt(10, 13), pt(10, 8), pt(13, 8), pt(13, 10)])
    orthogonal(after)
  })

  it('keeps the attached end and adds a jog at a junction end segment', () => {
    const before = route('P1')
    drag('P1', 3, [13, 9], [15, 9]) // last segment (13,8)→(13,10), b at J1
    const after = route('P1')
    expect(after[after.length - 1]).toEqual(before[before.length - 1])
    expect(after).toEqual([pt(9, 11), pt(10, 11), pt(10, 8), pt(15, 8), pt(15, 10), pt(13, 10)])
    orthogonal(after)
  })

  it('an open end moves with its segment (no jog)', () => {
    const open: SystemDescription = {
      ...BENT,
      pipes: BENT.pipes.map((p) => {
        if (p.id !== 'P1') return p
        return { id: p.id, color: p.color, b: p.b, route: p.route }
      }),
    }
    st().resetDocument(open)
    drag('P1', 0, [9.5, 11], [9.5, 13])
    expect(route('P1')).toEqual([pt(9, 13), pt(10, 13), pt(10, 8), pt(13, 8), pt(13, 10)])
    expect(st().doc.pipes.find((p) => p.id === 'P1')!.a).toBeUndefined()
  })

  it('a zero-length segment is removed and the route collapses', () => {
    // Move the vertical at x=10 onto x=13: the (10,8)→(13,8) run disappears.
    drag('P1', 1, [10, 9], [13, 9])
    const after = route('P1')
    orthogonal(after)
    expect(after).toEqual([pt(9, 11), pt(13, 11), pt(13, 10)])
  })

  it('never connects: a / b are unchanged even when dropped over another pipe or connector', () => {
    const a0 = BENT.pipes.map((p) => [p.a, p.b])
    // P1's vertical segment dragged to x = 22 (where C1 sits) and over other pipes.
    drag('P1', 1, [10, 9], [22, 9])
    expect(st().doc.pipes.map((p) => [p.a, p.b])).toEqual(a0)
    expect(st().doc.pipes.length).toBe(BENT.pipes.length)
    expect(st().doc.nodes).toEqual(BENT.nodes)
    expect(st().doc.components).toEqual(BENT.components)
  })

  it('only the dragged pipe changes', () => {
    drag('P1', 1, [10, 9], [11, 9])
    for (const p of BENT.pipes) {
      if (p.id !== 'P1') expect(st().doc.pipes.find((q) => q.id === p.id)).toBe(p)
    }
  })

  it('one drag is one undo step; one undo restores the route exactly; redo reapplies', () => {
    segmentGestures.pointerDown(seg('P1', 1), ptr(10, 9))
    for (const x of [10.6, 11.2, 12, 13, 12]) segmentGestures.pointerMove(ptr(x, 9))
    expect(st().history.past).toHaveLength(0) // preview only
    segmentGestures.pointerUp(ptr(12, 9))
    expect(st().history.past).toHaveLength(1)
    const moved = route('P1')
    st().undo()
    expect(st().doc).toEqual(BENT)
    expect(route('P1')).toEqual(BENT.pipes[0].route)
    st().redo()
    expect(route('P1')).toEqual(moved)
  })

  it('dragging back to the start commits nothing', () => {
    segmentGestures.pointerDown(seg('P1', 1), ptr(10, 9))
    segmentGestures.pointerMove(ptr(12, 9))
    segmentGestures.pointerMove(ptr(10.2, 9))
    segmentGestures.pointerUp(ptr(10.2, 9))
    expect(st().history.past).toHaveLength(0)
    expect(st().doc).toBe(BENT)
    expect(st().gesture).toBeNull()
  })

  it('the result is cleared by the commit but not by a plain click', () => {
    const result = { marker: 1 } as unknown as NonNullable<ReturnType<typeof st>['result']>
    st().setResult(result)
    segmentGestures.pointerDown(seg('P1', 1), ptr(10, 9))
    segmentGestures.pointerUp(ptr(10, 9))
    expect(st().history.past).toHaveLength(0)
    expect(st().result).toBe(result)
    drag('P1', 1, [10, 9], [12, 9])
    expect(st().result).toBeNull()
  })

  it('after the commit the highlight follows the moved segment (indexes shift with a jog)', () => {
    drag('P1', 0, [9.5, 11], [9.5, 13])
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 1 }]) // (9,13)→(10,13)
    drag('P1', 1, [9.5, 13], [9.5, 11]) // back to y = 11: jog merges away
    expect(route('P1')).toEqual(BENT.pipes[0].route)
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 0 }])
  })

  it('Delete removes the whole pipe through deleteSelection', () => {
    segmentGestures.pointerDown(seg('P1', 2), ptr(11, 8))
    segmentGestures.pointerUp(ptr(11, 8))
    st().deleteSelection()
    expect(st().doc.pipes.map((p) => p.id)).not.toContain('P1')
    expect(st().doc.pipes.length).toBe(BENT.pipes.length - 1)
    expect(st().history.past).toHaveLength(1)
  })
})

describe('cancelling a drag (Esc, undo): nothing is committed', () => {
  const key = (init: KeyboardEventInit) => handleKeyDown(new KeyboardEvent('keydown', init))
  const esc = () => key({ key: 'Escape' })
  const ctrlZ = () => key({ key: 'z', ctrlKey: true })
  const press = () => segmentGestures.pointerDown(seg('P1', 1), ptr(10, 9))

  it('Esc mid-drag, then release at the same point: no commit, no notice, gesture null', () => {
    press()
    segmentGestures.pointerMove(ptr(12, 9))
    expect(st().gesture).not.toBeNull()
    esc()
    expect(st().gesture).toBeNull()
    segmentGestures.pointerUp(ptr(12, 9))
    expect(st().doc).toBe(BENT)
    expect(st().history.past).toHaveLength(0)
    expect(st().gesture).toBeNull()
    expect(st().notice).toBeNull()
  })

  it('Esc mid-drag, a further move, then release: the move does not re-publish and nothing is committed', () => {
    press()
    segmentGestures.pointerMove(ptr(12, 9))
    esc()
    segmentGestures.pointerMove(ptr(13, 9))
    expect(st().gesture).toBeNull()
    segmentGestures.pointerUp(ptr(13, 9))
    expect(st().doc).toBe(BENT)
    expect(st().history.past).toHaveLength(0)
    expect(st().gesture).toBeNull()
  })

  it('Esc after the drag was cancelled does not leave a stale drag for the next press', () => {
    press()
    segmentGestures.pointerMove(ptr(12, 9))
    esc()
    segmentGestures.pointerUp(ptr(12, 9))
    drag('P1', 1, [10, 9], [12, 9]) // a fresh drag still commits
    expect(st().history.past).toHaveLength(1)
  })

  it('Ctrl+Z mid-drag (after an earlier edit): release applies nothing to the undone document', () => {
    drag('P1', 1, [10, 9], [12, 9])
    expect(st().history.past).toHaveLength(1)
    const edited = st().doc
    segmentGestures.pointerDown(seg('P1', 2), ptr(12, 10))
    segmentGestures.pointerMove(ptr(12, 8))
    ctrlZ()
    expect(st().doc).toBe(BENT)
    segmentGestures.pointerUp(ptr(12, 8))
    expect(st().doc).toBe(BENT)
    expect(st().doc).not.toBe(edited)
    expect(st().history.past).toHaveLength(0)
    expect(st().history.future).toHaveLength(1)
    expect(st().gesture).toBeNull()
  })

  it('Ctrl+Z before any move (nothing published yet): a later move and release commit nothing', () => {
    drag('P1', 1, [10, 9], [12, 9])
    segmentGestures.pointerDown(seg('P1', 2), ptr(12, 10))
    ctrlZ()
    segmentGestures.pointerMove(ptr(12, 8))
    expect(st().gesture).toBeNull()
    segmentGestures.pointerUp(ptr(12, 8))
    expect(st().doc).toBe(BENT)
    expect(st().history.past).toHaveLength(0)
  })

  it('through the Canvas dispatcher: Esc mid-drag then release commits nothing', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const el = document.querySelector('.pipe-hit[data-pipe-id="P1"][data-segment="1"]') as Element
    fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 180 })
    fireEvent.pointerMove(el, { clientX: 240, clientY: 180 })
    expect(st().gesture).not.toBeNull()
    esc()
    fireEvent.pointerUp(el, { button: 0, clientX: 240, clientY: 180 })
    expect(st().doc).toBe(BENT)
    expect(st().history.past).toHaveLength(0)
    expect(st().gesture).toBeNull()
  })
})

describe('live preview (gesture: move)', () => {
  it('moves publish gesture move with the rounded delta; the stored doc is untouched until release', () => {
    segmentGestures.pointerDown(seg('P1', 1), ptr(10, 9))
    segmentGestures.pointerMove(ptr(11.8, 9))
    expect(st().gesture).toEqual({ kind: 'move', delta: pt(2, 0) })
    expect(st().doc).toBe(BENT)
    segmentGestures.pointerMove(ptr(10.1, 9))
    expect(st().gesture).toEqual({ kind: 'move', delta: pt(0, 0) })
    segmentGestures.pointerUp(ptr(10.1, 9))
    expect(st().gesture).toBeNull()
    expect(st().history.past).toHaveLength(0)
  })

  it('selectShownSegments follows the dragged segment in the previewed route; indexes shift with a jog', () => {
    st().selectSegment({ pipeId: 'P1', index: 0 })
    st().setGesture({ kind: 'move', delta: pt(0, 2) })
    expect(selectShownSegments(st())).toEqual([{ pipeId: 'P1', index: 1 }])
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 0 }]) // the stored refs are untouched
    st().setGesture(null)
    expect(selectShownSegments(st())).toBe(st().segments)
  })

  it('activeSegmentIndexes lists the selected segments of one pipe, ascending', () => {
    const refs = [
      { pipeId: 'P1', index: 3 },
      { pipeId: 'P2', index: 0 },
      { pipeId: 'P1', index: 1 },
    ]
    expect(activeSegmentIndexes('P1', refs)).toEqual([1, 3])
    expect(activeSegmentIndexes('P2', refs)).toEqual([0])
    expect(activeSegmentIndexes('P9', refs)).toEqual([])
  })

  it('movedSegmentIndex returns -1 when the segment vanished', () => {
    expect(movedSegmentIndex([pt(0, 0), pt(5, 0)], true, 3, 0, 2)).toBe(-1)
    expect(movedSegmentIndex([pt(0, 0), pt(5, 0)], false, 0, 0, 5)).toBe(-1)
    expect(movedSegmentIndex([pt(0, 0), pt(5, 0)], true, 0, 5, 7)).toBe(-1) // touches at a point only
  })
})

describe('R-VALID: a drag past the range edge is refused', () => {
  const EDGE = 999_999
  const edgeDoc = (): SystemDescription => ({
    ...EMPTY_DOC,
    pipes: [{ id: 'P1', route: [pt(0, EDGE), pt(5, EDGE)] }],
  })

  it('the control one grid step inside is accepted', () => {
    st().resetDocument(edgeDoc())
    drag('P1', 0, [2, EDGE], [2, EDGE + 1])
    expect(route('P1')).toEqual([pt(0, 1_000_000), pt(5, 1_000_000)])
  })

  it('past the edge changes nothing, adds no history entry and shows a notice', () => {
    const doc = edgeDoc()
    st().resetDocument(doc)
    segmentGestures.pointerDown(seg('P1', 0), ptr(2, EDGE))
    segmentGestures.pointerMove(ptr(2, EDGE + 3))
    expect(st().gesture).not.toBeNull()
    segmentGestures.pointerUp(ptr(2, EDGE + 3))
    expect(st().doc).toBe(doc)
    expect(st().history.past).toHaveLength(0)
    expect(st().gesture).toBeNull()
    expect(st().notice).toBe(NOTICE_MOVE_REFUSED)
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 0 }])
  })

  it('the edge in the negative direction is refused too', () => {
    const doc: SystemDescription = { ...EMPTY_DOC, pipes: [{ id: 'P1', route: [pt(-1_000_000, 0), pt(-1_000_000, 4)] }] }
    st().resetDocument(doc)
    drag('P1', 0, [-1_000_000, 2], [-1_000_003, 2])
    expect(st().doc).toBe(doc)
    expect(st().notice).toBe(NOTICE_MOVE_REFUSED)
  })
})

describe('through the Canvas dispatcher (real hit paths)', () => {
  const hit = (pipe: string, i: number) =>
    document.querySelector(`.pipe-hit[data-pipe-id="${pipe}"][data-segment="${i}"]`) as Element

  it('pointer events on a hit path select, highlight, drag and release as one undo step', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const el = hit('P1', 1)
    fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 180 })
    expect(st().selection).toEqual([])
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 1 }])
    expect(screen.getByTestId('pipe-active-P1')).toBeTruthy()
    fireEvent.pointerMove(el, { clientX: 240, clientY: 180 })
    expect(st().gesture).toEqual({ kind: 'move', delta: pt(2, 0) })
    expect(st().history.past).toHaveLength(0)
    fireEvent.pointerUp(el, { button: 0, clientX: 240, clientY: 180 })
    expect(st().gesture).toBeNull()
    expect(st().history.past).toHaveLength(1)
    expect(route('P1')).toEqual([pt(9, 11), pt(12, 11), pt(12, 8), pt(13, 8), pt(13, 10)])
    st().undo()
    expect(st().doc).toEqual(BENT)
  })

  it('the highlight renders on the active segment only, and not for an unselected pipe', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    act(() => st().selectSegment({ pipeId: 'P1', index: 2 }))
    const active = await screen.findByTestId('pipe-active-P1')
    expect(active.getAttribute('d')).toBe('M200 160 L260 160')
    expect(document.querySelectorAll('[data-testid^="pipe-active-"]')).toHaveLength(1)
    act(() => st().setSelection([]))
    expect(document.querySelectorAll('[data-testid^="pipe-active-"]')).toHaveLength(0)
  })

  it('a pipe selected without a segment (box select) has no active highlight', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    act(() => st().setSelection(['P1']))
    expect(document.querySelectorAll('[data-testid^="pipe-active-"]')).toHaveLength(0)
  })

  it('the drag preview is drawn from the shown doc while the stored doc is unchanged', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const el = hit('P1', 1)
    fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 180 })
    fireEvent.pointerMove(el, { clientX: 240, clientY: 180 })
    const d = (screen.getByTestId('pipe-P1').querySelector('path.pipe-path') as Element).getAttribute('d')
    expect(d).toBe('M180 220 L240 220 L240 160 L260 160 L260 200')
    expect(st().doc).toBe(BENT)
    fireEvent.pointerUp(el, { button: 0, clientX: 240, clientY: 180 })
  })
})
