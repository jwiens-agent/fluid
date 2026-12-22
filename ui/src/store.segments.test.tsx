// P3-T6: segments in the selection (PLAN 25, 29). Store behaviour first, then
// two jsdom tests on the real Canvas and Inspector (acceptance 2 and 3).
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { Canvas } from './canvas/Canvas'
import { Inspector } from './inspector/Inspector'
import { parseDrawing } from './model/checkDrawing'
import { setConnectorLayout } from './model/layout'
import type { SystemDescription } from './model/schema'
import {
  EMPTY_DOC,
  NOTICE_MOVE_REFUSED,
  selectedObjectIds,
  selectShownDoc,
  selectShownSegments,
  useFluidStore,
} from './store'

const fixture = (name: string): SystemDescription => {
  const r = parseDrawing(
    JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/${name}.json`, 'utf8')),
  )
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const BENT = fixture('ac5-bent')
const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const ref = (pipeId: string, index: number) => ({ pipeId, index })
const route = (id: string) => st().doc.pipes.find((p) => p.id === id)!.route
const RESULT = { version: 2, status: 'ok', results: {}, errors: [], warnings: [] } as never

beforeEach(() => {
  st().resetDocument(BENT)
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().showNotice(null)
})

describe('segment selection actions', () => {
  it('selectSegment: selection = [], segments = [ref]; select(id) clears segments', () => {
    st().setSelection(['C1'])
    st().selectSegment(ref('P1', 1))
    expect(st().selection).toEqual([])
    expect(st().segments).toEqual([ref('P1', 1)])
    st().select('C2')
    expect(st().selection).toEqual(['C2'])
    expect(st().segments).toEqual([])
    st().selectSegment(ref('P1', 1))
    st().select(null)
    expect(st().segments).toEqual([])
  })

  it('addSegment keeps the selection, adds in order and never duplicates; bad refs are ignored', () => {
    st().setSelection(['C1'])
    st().addSegment(ref('P1', 1))
    st().addSegment(ref('P2', 0))
    st().addSegment(ref('P1', 1))
    expect(st().selection).toEqual(['C1'])
    expect(st().segments).toEqual([ref('P1', 1), ref('P2', 0)])
    st().addSegment(ref('P1', 99))
    st().addSegment(ref('P9', 0))
    expect(st().segments).toEqual([ref('P1', 1), ref('P2', 0)])
  })

  it('removeSegment (Shift rule): drops the ref and also its pipe from selection', () => {
    st().setSelection(['P1', 'C1'], [ref('P1', 1), ref('P2', 0)])
    st().removeSegment(ref('P1', 1))
    expect(st().selection).toEqual(['C1'])
    expect(st().segments).toEqual([ref('P2', 0)])
  })

  it('setSelection clears segments unless given; selectAdd and selectRemove leave them alone', () => {
    st().selectSegment(ref('P1', 0))
    st().selectAdd(['C1'])
    expect(st().segments).toEqual([ref('P1', 0)])
    st().selectRemove('C1')
    expect(st().segments).toEqual([ref('P1', 0)])
    st().setSelection(['C2'])
    expect(st().segments).toEqual([])
    st().setSelection(['C2'], [ref('P3', 1)])
    expect(st().segments).toEqual([ref('P3', 1)])
    expect(st().selection).toEqual(['C2'])
  })

  it('selectedObjectIds is the selection plus the pipes of segments, memoized', () => {
    st().setSelection(['C1', 'P2'], [ref('P1', 1), ref('P2', 0), ref('P1', 2)])
    expect(selectedObjectIds(st())).toEqual(['C1', 'P2', 'P1'])
    expect(selectedObjectIds(st())).toBe(selectedObjectIds(st()))
  })

  it('none of these actions is a history entry', () => {
    st().selectSegment(ref('P1', 0))
    st().addSegment(ref('P2', 0))
    st().removeSegment(ref('P1', 0))
    st().setSelection([], [ref('P3', 0)])
    expect(past()).toBe(0)
  })

  it('loadDocument keeps segments whose route is unchanged and drops changed or missing ones', () => {
    st().selectSegment(ref('P2', 1))
    st().loadDocument(structuredClone(BENT))
    expect(st().segments).toEqual([ref('P2', 1)])
    expect(st().selection).toEqual([])

    const changed = structuredClone(BENT)
    const p2 = changed.pipes.find((p) => p.id === 'P2')!
    p2.route = p2.route.map((q, i) => (i === 1 || i === 2 ? { ...q, x: q.x + 1 } : q))
    st().loadDocument(changed)
    expect(st().segments).toEqual([])

    st().resetDocument(BENT)
    st().selectSegment(ref('P2', 1))
    st().loadDocument({ ...BENT, pipes: BENT.pipes.filter((p) => p.id !== 'P2') })
    expect(st().segments).toEqual([])
  })

  it('resetDocument and clearDrawing clear segments', () => {
    st().selectSegment(ref('P1', 0))
    st().resetDocument(BENT)
    expect(st().segments).toEqual([])
    st().selectSegment(ref('P1', 0))
    st().clearDrawing()
    expect(st().segments).toEqual([])
  })
})

describe('deleteSelection', () => {
  it('removes the whole pipe of a selected segment, in one history entry', () => {
    st().selectSegment(ref('P1', 2))
    st().deleteSelection()
    expect(st().doc.pipes.map((p) => p.id)).not.toContain('P1')
    expect(past()).toBe(1)
    expect(st().segments).toEqual([])
    st().undo()
    expect(st().doc).toEqual(BENT)
  })

  it('removes the pipes of several segments and the selected objects together', () => {
    st().setSelection(['C3'], [ref('P1', 1), ref('P2', 1)])
    st().deleteSelection()
    const ids = st().doc.pipes.map((p) => p.id)
    expect(ids).not.toContain('P1')
    expect(ids).not.toContain('P2')
    expect(st().doc.components.map((c) => c.id)).not.toContain('C3')
    expect(past()).toBe(1)
  })
})

describe('moveSelection with segments', () => {
  it('is one history entry and remaps segments (the ref follows the jog)', () => {
    st().selectSegment(ref('P1', 0)) // the first horizontal segment, attached to B1
    st().setResult(RESULT)
    st().moveSelection({ x: 0, y: 2 })
    expect(past()).toBe(1)
    expect(st().result).toBeNull()
    expect(route('P1')).toEqual([
      { x: 9, y: 11 },
      { x: 9, y: 13 },
      { x: 10, y: 13 },
      { x: 10, y: 8 },
      { x: 13, y: 8 },
      { x: 13, y: 10 },
    ])
    expect(st().segments).toEqual([ref('P1', 1)])
    st().undo()
    expect(st().doc).toBe(BENT)
    expect(past()).toBe(0)
  })

  it('moves a vertical segment by the across part only and keeps its index', () => {
    st().selectSegment(ref('P1', 1))
    st().moveSelection({ x: 1, y: 0 })
    expect(route('P1')[1]).toEqual({ x: 11, y: 11 })
    expect(st().segments).toEqual([ref('P1', 1)])
    expect(past()).toBe(1)
  })

  it('moves segments, a junction and a component together as one step', () => {
    st().setSelection(['J1'], [ref('P1', 1), ref('P2', 1)])
    st().moveSelection({ x: 1, y: 0 })
    expect(st().doc.nodes.find((n) => n.id === 'J1')!.position).toEqual({ x: 14, y: 10 })
    expect(route('P1')[1].x).toBe(11)
    expect(route('P2')[1].x).toBe(17)
    expect(past()).toBe(1)
    expect(st().segments).toEqual([ref('P1', 1), ref('P2', 1)])
  })

  it('a no-op move (Right with only a horizontal segment selected): no entry, no notice, result kept', () => {
    st().selectSegment(ref('P1', 2)) // horizontal at y = 8, its pipe has fixed ends
    st().setResult(RESULT)
    const doc = st().doc
    st().moveSelection({ x: 1, y: 0 })
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
    expect(st().notice).toBeNull()
    expect(st().result).toBe(RESULT)
    expect(st().segments).toEqual([ref('P1', 2)])
  })

  it('the preview of a move gesture uses the remapped segments; the stored ones stay', () => {
    st().selectSegment(ref('P1', 0))
    st().setGesture({ kind: 'move', delta: { x: 0, y: 2 } })
    expect(selectShownSegments(st())).toEqual([ref('P1', 1)])
    expect(selectShownDoc(st())).toBe(selectShownDoc(st())) // memoized
    expect(selectShownDoc(st())).not.toBe(st().doc)
    expect(st().segments).toEqual([ref('P1', 0)])
    expect(st().doc).toBe(BENT)
  })
})

describe('a refused move (R-VALID, 25.6)', () => {
  const EDGE = 999_999
  const edgeDoc = (): SystemDescription => ({
    ...EMPTY_DOC,
    pipes: [{ id: 'P1', route: [{ x: 0, y: EDGE }, { x: 5, y: EDGE }] }],
  })
  const notices = () => {
    const seen: (string | null)[] = []
    const off = useFluidStore.subscribe((s, p) => {
      if (s.notice !== p.notice) seen.push(s.notice)
    })
    return { seen, off }
  }

  it('leaves the document, history and result alone and shows the notice exactly once', () => {
    const doc = edgeDoc()
    st().resetDocument(doc)
    st().selectSegment(ref('P1', 0))
    st().setResult(RESULT)
    const n = notices()
    st().moveSelection({ x: 0, y: 3 })
    n.off()
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
    expect(st().result).toBe(RESULT)
    expect(st().notice).toBe(NOTICE_MOVE_REFUSED)
    expect(n.seen).toEqual([NOTICE_MOVE_REFUSED])
    expect(st().segments).toEqual([ref('P1', 0)])
  })

  it('the boundary: ending at 1,000,000 is accepted, ending at 1,000,001 is refused', () => {
    const doc = edgeDoc()
    st().resetDocument(doc)
    st().selectSegment(ref('P1', 0))
    st().moveSelection({ x: 0, y: 1 })
    expect(route('P1')[0].y).toBe(1_000_000)
    expect(st().notice).toBeNull()
    st().moveSelection({ x: 0, y: 1 })
    expect(route('P1')[0].y).toBe(1_000_000)
    expect(st().notice).toBe(NOTICE_MOVE_REFUSED)
    expect(past()).toBe(1)
  })

  it('also for a components-only nudge at the boundary', () => {
    const doc: SystemDescription = { ...EMPTY_DOC, nodes: [{ id: 'J1', position: { x: 1_000_000, y: 0 } }] }
    st().resetDocument(doc)
    st().setSelection(['J1'])
    const n = notices()
    st().moveSelection({ x: 1, y: 0 })
    n.off()
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
    expect(n.seen).toEqual([NOTICE_MOVE_REFUSED])
    st().moveSelection({ x: -1, y: 0 })
    expect(st().doc.nodes[0].position.x).toBe(999_999)
  })
})

describe('segment keeping after other edits, undo, redo (25.5)', () => {
  it('a ref survives an edit that leaves its route unchanged, and undo and redo of it', () => {
    st().selectSegment(ref('P2', 1))
    st().rename('C1', 'Zone')
    expect(st().segments).toEqual([ref('P2', 1)])
    st().undo()
    expect(st().segments).toEqual([ref('P2', 1)])
    st().redo()
    expect(st().segments).toEqual([ref('P2', 1)])
  })

  it('undo and redo of a move drop the ref of the route that changed', () => {
    st().selectSegment(ref('P1', 1))
    st().moveSelection({ x: 1, y: 0 })
    expect(st().segments).toEqual([ref('P1', 1)])
    st().undo()
    expect(st().segments).toEqual([])
    st().selectSegment(ref('P1', 1))
    st().redo()
    expect(st().segments).toEqual([])
  })

  it('a ref on a route that is edited is dropped, one on an untouched route stays', () => {
    st().setSelection([], [ref('P1', 1), ref('P2', 1)])
    st().dragSegment(ref('P1', 1), 1)
    expect(st().segments).toEqual([ref('P2', 1)])
  })

  // L87 (R2 → R28.1, R29.1, R29.3, V2.1.1-T13): a pipe selected by a segment is cut whole. Was "one on an untouched pipe stays".
  it('a cut takes the pipes selected by a segment with the component and drops their refs; an unselected pipe elsewhere stays', () => {
    const onC1 = (p: SystemDescription['pipes'][number]) => p.a?.id === 'C1' || p.b?.id === 'C1'
    const rest = BENT.pipes.filter((p) => !onC1(p) && p.id !== 'P3')
    expect(rest.length).toBeGreaterThan(0)
    st().setSelection(['C1'], [ref('P2', 1), ref('P3', 1)]) // P2 ends at C1, P3 at C2
    st().cut()
    expect(st().clipboard?.map((o) => o.id)).toEqual(['C1', 'P2', 'P3'])
    expect(st().doc.pipes).toEqual(rest) // P2 and P3 are gone, the unselected pipes elsewhere are unchanged
    expect(st().segments).toEqual([])
  })
})

describe('setConnectorLayout', () => {
  it('is one history entry, keeps every route, shows no notice, and undo restores the ends', () => {
    const expected = setConnectorLayout(BENT, ['C1'], { sides: 'top-bottom' })
    expect(expected.doc.pipes.map((p) => p.route)).toEqual(BENT.pipes.map((p) => p.route))
    // an end did open: a reference BENT had is gone from the result
    expect(
      expected.doc.pipes.some(
        (p, i) => (BENT.pipes[i].a !== undefined && p.a === undefined) || (BENT.pipes[i].b !== undefined && p.b === undefined),
      ),
    ).toBe(true)
    st().setResult(RESULT)
    st().setConnectorLayout(['C1'], { sides: 'top-bottom' })
    expect(past()).toBe(1)
    expect(st().result).toBeNull()
    expect(st().doc).toEqual(expected.doc)
    expect(st().notice).toBeNull()
    st().undo()
    expect(st().doc).toEqual(BENT)
    expect(past()).toBe(0)
  })

  it('a switch changes the layout and the pipe ends in one step, with no notice', () => {
    st().setConnectorLayout(['C1', 'C2'], { switched: true })
    expect(past()).toBe(1)
    expect(st().notice).toBeNull()
    expect(st().doc.pipes.find((p) => p.id === 'P2')!.b).toEqual({ id: 'C1', port: 'out' })
    st().undo()
    expect(st().doc).toEqual(BENT)
  })

  it('a change that changes nothing is a no-op: no entry, no notice, result kept', () => {
    st().setResult(RESULT)
    st().setConnectorLayout(['C1'], { switched: false })
    st().setConnectorLayout(['J1', 'P1', 'Z9'], { switched: true })
    expect(st().doc).toBe(BENT)
    expect(past()).toBe(0)
    expect(st().notice).toBeNull()
    expect(st().result).toBe(RESULT)
  })

  it('keeps every segment ref: a layout change leaves all routes alone (R26.2)', () => {
    st().setSelection([], [ref('P1', 1), ref('P2', 1)])
    st().setConnectorLayout(['C1'], { sides: 'top-bottom' })
    expect(st().segments).toEqual([ref('P1', 1), ref('P2', 1)])
  })
})

describe('updateParametersMany', () => {
  it('is one entry per coalesce key and clears the result', () => {
    st().setResult(RESULT)
    st().updateParametersMany(['C1', 'C2'], { dt_f: 11 }, 'dt')
    expect(past()).toBe(1)
    expect(st().result).toBeNull()
    st().updateParametersMany(['C1', 'C2'], { dt_f: 12 }, 'dt')
    expect(past()).toBe(1) // coalesced under the same key
    expect(st().doc.components.filter((c) => c.type === 'coil').slice(0, 2).map((c) => (c.parameters as { dt_f: number }).dt_f)).toEqual([12, 12])
    st().updateParametersMany(['C1', 'C2'], { dt_f: 13 }, 'other')
    expect(past()).toBe(2)
    st().updateParametersMany(['C1', 'C2'], { dt_f: 14 })
    st().updateParametersMany(['C1', 'C2'], { dt_f: 15 })
    expect(past()).toBe(4) // no key: one entry per call
    st().undo()
    st().undo()
    st().undo()
    st().undo()
    expect(st().doc).toBe(BENT)
  })

  it('an unchanged or refused patch is a no-op', () => {
    st().setResult(RESULT)
    st().updateParametersMany(['C1'], { dt_f: 20 })
    st().updateParametersMany(['C1'], { dt_f: 0 })
    expect(st().doc).toBe(BENT)
    expect(past()).toBe(0)
    expect(st().result).toBe(RESULT)
  })
})

describe('every document action still clears result', () => {
  const cases: [string, () => void][] = [
    ['moveSelection with a segment', () => (st().selectSegment(ref('P1', 1)), st().moveSelection({ x: 1, y: 0 }))],
    ['deleteSelection of a segment pipe', () => (st().selectSegment(ref('P1', 1)), st().deleteSelection())],
    ['setConnectorLayout', () => st().setConnectorLayout(['C1'], { switched: true })],
    ['updateParametersMany', () => st().updateParametersMany(['C1'], { dt_f: 25 })],
  ]
  it.each(cases)('%s', (_n, act) => {
    st().setResult(RESULT)
    act()
    expect(st().result).toBeNull()
    expect(past()).toBe(1)
  })
})

describe('on the real Canvas and Inspector', () => {
  const key = (k: string) => fireEvent.keyDown(screen.getByTestId('canvas'), { key: k })

  it('arrows nudge two segments of different pipes plus a junction: each by its across part, one undo step per press', async () => {
    st().setSelection(['J1'], [ref('P1', 1), ref('P2', 1)]) // two vertical segments and the junction
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    screen.getByTestId('canvas').focus()
    key('ArrowRight')
    expect(st().doc.nodes.find((n) => n.id === 'J1')!.position).toEqual({ x: 14, y: 10 })
    expect(route('P1')[1].x).toBe(11)
    expect(route('P2')[1].x).toBe(17)
    expect(past()).toBe(1)
    key('ArrowRight')
    expect(route('P1')[1].x).toBe(12)
    expect(route('P2')[1].x).toBe(18)
    expect(past()).toBe(2)
    key('ArrowDown') // along the vertical segments: only the junction moves
    expect(st().doc.nodes.find((n) => n.id === 'J1')!.position).toEqual({ x: 15, y: 11 })
    expect(route('P1')[1].x).toBe(12)
    expect(past()).toBe(3)
    act(() => st().undo())
    expect(route('P1')[1].x).toBe(12)
    act(() => st().undo())
    expect(route('P1')[1].x).toBe(11)
    expect(route('P2')[1].x).toBe(17)
    expect(past()).toBe(1)
  })

  it('arrows act with only segments selected; a segment-only nudge along its length changes nothing', async () => {
    st().selectSegment(ref('P1', 2)) // horizontal
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    screen.getByTestId('canvas').focus()
    key('ArrowRight')
    expect(past()).toBe(0)
    expect(st().notice).toBeNull()
    key('ArrowUp')
    expect(past()).toBe(1)
    expect(route('P1')[2]).toEqual({ x: 10, y: 7 })
  })

  it('Esc clears objects and segments', async () => {
    st().selectSegment(ref('P1', 2))
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    screen.getByTestId('canvas').focus()
    key('Escape')
    expect(st().segments).toEqual([])
    expect(st().selection).toEqual([])
  })

  it('Inspector: one selected segment shows its pipe; segments of two pipes show "2 objects selected"', () => {
    render(<Inspector />)
    act(() => st().selectSegment(ref('P1', 1)))
    expect(screen.getByTestId('inspector-id').textContent).toBe('P1')
    act(() => st().addSegment(ref('P1', 2)))
    expect(screen.getByTestId('inspector-id').textContent).toBe('P1') // same pipe: still one object
    act(() => st().addSegment(ref('P2', 1)))
    expect(screen.getByTestId('inspector-multi').textContent).toBe('2 objects selected')
    act(() => st().setSelection(['C1'], [ref('P2', 1)]))
    expect(screen.getByTestId('inspector-multi').textContent).toBe('2 objects selected')
  })

  it('the pipe layer draws a halo on every selected segment, and the pipe halo for the pipe', async () => {
    st().setSelection([], [ref('P1', 1), ref('P1', 3), ref('P2', 0)])
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    expect(document.querySelectorAll('[data-testid="pipe-active-P1"]')).toHaveLength(2)
    expect(document.querySelectorAll('[data-testid="pipe-active-P2"]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-testid="pipe-active-P3"]')).toHaveLength(0)
    expect(screen.getByTestId('pipe-P1').querySelector('path.pipe-halo')).not.toBeNull()
    expect(screen.getByTestId('pipe-P2').querySelector('path.pipe-halo')).not.toBeNull()
    expect(screen.getByTestId('pipe-P3').querySelector('path.pipe-halo')).toBeNull()
  })
})

describe('Esc cancels a Ctrl/Cmd-press segment drag while the modifier is still held', () => {
  const hit = (pipe: string, i: number) =>
    document.querySelector(`.pipe-hit[data-pipe-id="${pipe}"][data-segment="${i}"]`) as Element

  it.each([['ctrlKey'], ['metaKey']])('%s', async (mod) => {
    st().selectSegment(ref('P2', 1))
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const before = st().doc
    const el = hit('P1', 1)
    fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 180, [mod]: true })
    expect(st().segments).toHaveLength(2)
    fireEvent.pointerMove(el, { clientX: 240, clientY: 180, [mod]: true })
    expect(st().gesture).not.toBeNull()
    fireEvent.keyDown(screen.getByTestId('canvas'), { key: 'Escape', [mod]: true })
    expect(st().gesture).toBeNull()
    fireEvent.pointerUp(el, { button: 0, clientX: 240, clientY: 180, [mod]: true })
    expect(st().doc).toBe(before)
    expect(past()).toBe(0)
    expect(st().notice).toBeNull()
  })
})
