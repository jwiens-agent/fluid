// P3-T7: pressing and dragging a mixed selection (SPEC R10, PLAN 25.2). Pointer
// events on the real Canvas: segments, components and junctions together.
import { readFileSync } from 'node:fs'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../../model/checkDrawing'
import type { SegmentRef } from '../../model/routing'
import type { SystemDescription } from '../../model/schema'
import { NOTICE_MOVE_REFUSED, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import { handleKeyDown } from '../keyboard'

const root = `${process.cwd()}/../schema/examples`
const r = parseDrawing(JSON.parse(readFileSync(`${root}/v2/valid/ac5-bent.json`, 'utf8')))
if ('message' in r) throw new Error(r.message)
const BENT: SystemDescription = r.doc

const st = () => useFluidStore.getState()
const json = () => JSON.stringify(st().doc)
const hit = (pipe: string, i: number) =>
  document.querySelector(`.pipe-hit[data-pipe-id="${pipe}"][data-segment="${i}"]`) as Element
const node = (id: string) => screen.getByTestId(`node-${id}`)
const ref = (pipeId: string, index: number): SegmentRef => ({ pipeId, index })

type Mods = { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }
/** Press `el` at (0,0) px, move by grid (dx, dy) (20 px per step), release. `release: false` stops before the release. */
function dragBy(el: Element, dx: number, dy: number, mods: Mods = {}, release = true) {
  fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 200, ...mods })
  fireEvent.pointerMove(el, { clientX: 200 + dx * 20, clientY: 200 + dy * 20, ...mods })
  if (release) fireEvent.pointerUp(el, { button: 0, clientX: 200 + dx * 20, clientY: 200 + dy * 20, ...mods })
}
const click = (el: Element, mods: Mods = {}) => {
  fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 200, ...mods })
  fireEvent.pointerUp(el, { button: 0, clientX: 200, clientY: 200, ...mods })
}

async function mount() {
  render(<Canvas />)
  await screen.findByTestId('pipe-layer')
}

beforeEach(() => {
  st().resetDocument(BENT)
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().showNotice(null)
  st().setSelection([])
})

/** The selection by object, order-independent. */
const snapshot = () => ({
  ids: [...st().selection].sort(),
  segs: st().segments.map((s) => `${s.pipeId}:${s.index}`).sort(),
})

describe('mixed selection press and drag', () => {
  const cases: { name: string; ids: string[]; segs: SegmentRef[]; press: () => Element }[] = [
    {
      name: 'two segments of one pipe',
      ids: [],
      segs: [ref('P1', 1), ref('P1', 2)],
      press: () => hit('P1', 2),
    },
    {
      name: 'segments of two pipes',
      ids: [],
      segs: [ref('P1', 1), ref('P3', 1)],
      press: () => hit('P3', 1),
    },
    {
      name: 'segments with a component and a junction, pressed on a segment',
      ids: ['C1', 'J2'],
      segs: [ref('P1', 1), ref('P3', 1)],
      press: () => hit('P1', 1),
    },
    {
      name: 'segments with a component and a junction, pressed on a component',
      ids: ['C1', 'J2'],
      segs: [ref('P1', 1), ref('P3', 1)],
      press: () => node('C1'),
    },
    {
      name: 'segments with a component and a junction, pressed on a junction',
      ids: ['C1', 'J2'],
      segs: [ref('P1', 1), ref('P3', 1)],
      press: () => node('J2'),
    },
  ]

  for (const c of cases) {
    it(`${c.name}: dragging moves everything, keeps the selection, one undo step restores the drawing`, async () => {
      await mount()
      st().setSelection(c.ids, c.segs)
      const before = json()
      const sel = snapshot()
      dragBy(c.press(), 1, 1)
      expect(st().notice).toBeNull()
      expect(st().history.past).toHaveLength(1)
      expect(json()).not.toBe(before)
      expect(st().gesture).toBeNull()
      expect(snapshot()).toEqual(sel)
      // components and junctions moved by the drag
      for (const id of c.ids) {
        const was = [...BENT.components, ...BENT.nodes].find((o) => o.id === id)!
        const now = [...st().doc.components, ...st().doc.nodes].find((o) => o.id === id)!
        expect(now.position).toEqual({ x: was.position.x + 1, y: was.position.y + 1 })
      }
      st().undo()
      expect(json()).toBe(before)
      expect(st().history.past).toHaveLength(0)
    })
  }

  it('a click without movement on a selected object selects only that object', async () => {
    await mount()
    st().setSelection(['C1', 'J2'], [ref('P1', 1), ref('P3', 1)])
    click(node('C1'))
    expect(snapshot()).toEqual({ ids: ['C1'], segs: [] })
    st().setSelection(['C1', 'J2'], [ref('P1', 1), ref('P3', 1)])
    click(hit('P3', 1))
    expect(snapshot()).toEqual({ ids: [], segs: ['P3:1'] })
    st().setSelection([], [ref('P1', 1), ref('P3', 1)])
    click(hit('P1', 1))
    expect(snapshot()).toEqual({ ids: [], segs: ['P1:1'] })
    expect(st().history.past).toHaveLength(0)
  })

  it('a press alone does not narrow the selection (only the release does)', async () => {
    await mount()
    st().setSelection(['C1'], [ref('P1', 1)])
    fireEvent.pointerDown(hit('P1', 1), { button: 0, clientX: 200, clientY: 200 })
    expect(snapshot()).toEqual({ ids: ['C1'], segs: ['P1:1'] })
    fireEvent.pointerUp(hit('P1', 1), { button: 0, clientX: 200, clientY: 200 })
    fireEvent.pointerDown(node('C1'), { button: 0, clientX: 200, clientY: 200 })
    expect(st().selection).toEqual(['C1'])
  })

  it('a plain press on an unselected object selects only it and drags it', async () => {
    await mount()
    st().setSelection(['C1'], [ref('P1', 1)])
    dragBy(hit('P3', 1), 1, 0)
    expect(snapshot()).toEqual({ ids: [], segs: ['P3:1'] })
    expect(st().history.past).toHaveLength(1)
  })

  it('Ctrl+press adds the object and dragging moves the whole selection; a Ctrl click keeps it added', async () => {
    await mount()
    st().setSelection(['C1'], [ref('P1', 1)])
    click(hit('P3', 1), { ctrlKey: true })
    expect(snapshot()).toEqual({ ids: ['C1'], segs: ['P1:1', 'P3:1'] })
    click(node('J2'), { metaKey: true })
    expect(snapshot()).toEqual({ ids: ['C1', 'J2'], segs: ['P1:1', 'P3:1'] })
    const sel = snapshot()
    dragBy(node('C1'), 1, 1, { ctrlKey: true })
    expect(st().history.past).toHaveLength(1)
    expect(snapshot()).toEqual(sel)
  })

  it('Shift removes the object (a segment also its pipe) and never drags', async () => {
    await mount()
    st().setSelection(['C1', 'P1'], [ref('P1', 1), ref('P3', 1)])
    const before = json()
    dragBy(hit('P1', 1), 2, 0, { shiftKey: true })
    expect(snapshot()).toEqual({ ids: ['C1'], segs: ['P3:1'] })
    dragBy(node('C1'), 2, 0, { shiftKey: true })
    expect(snapshot()).toEqual({ ids: [], segs: ['P3:1'] })
    expect(json()).toBe(before)
    expect(st().history.past).toHaveLength(0)
    expect(st().gesture).toBeNull()
  })

  it('additive box selection keeps segments; a plain box clears them', async () => {
    await mount()
    const pane = document.querySelector('.react-flow__pane') as Element
    st().setSelection([], [ref('P1', 1)])
    // far from every object, so the box selects nothing
    fireEvent.pointerDown(pane, { button: 0, clientX: 2000, clientY: 2000, ctrlKey: true })
    fireEvent.pointerMove(pane, { clientX: 2100, clientY: 2100, ctrlKey: true })
    fireEvent.pointerUp(pane, { button: 0, clientX: 2100, clientY: 2100, ctrlKey: true })
    expect(snapshot()).toEqual({ ids: [], segs: ['P1:1'] })
    fireEvent.pointerDown(pane, { button: 0, clientX: 2000, clientY: 2000 })
    fireEvent.pointerMove(pane, { clientX: 2100, clientY: 2100 })
    fireEvent.pointerUp(pane, { button: 0, clientX: 2100, clientY: 2100 })
    expect(snapshot()).toEqual({ ids: [], segs: [] })
  })
})

describe('cancel and refusal', () => {
  const esc = (ctrl = false) => handleKeyDown(new KeyboardEvent('keydown', { key: 'Escape', ctrlKey: ctrl }))

  for (const ctrl of [false, true]) {
    it(`Esc mid-drag (Ctrl ${ctrl ? 'held' : 'not held'}) cancels: nothing committed, no notice`, async () => {
      await mount()
      st().setSelection(['C1'], [ref('P1', 1)])
      const before = json()
      const mods = ctrl ? { ctrlKey: true } : {}
      const el = node('C1')
      dragBy(el, 2, 0, mods, false)
      expect(st().gesture).not.toBeNull()
      esc(ctrl)
      expect(st().gesture).toBeNull()
      fireEvent.pointerMove(el, { clientX: 280, clientY: 200, ...mods })
      fireEvent.pointerUp(el, { button: 0, clientX: 280, clientY: 200, ...mods })
      expect(json()).toBe(before)
      expect(st().history.past).toHaveLength(0)
      expect(st().notice).toBeNull()
      expect(st().gesture).toBeNull()
    })
  }

  it('an undo during a segment drag cancels it', async () => {
    await mount()
    st().setSelection(['C1'], [ref('P1', 1)])
    dragBy(node('C1'), 1, 0) // one committed step to undo
    const after = json()
    const el = hit('P1', 1)
    dragBy(el, 2, 0, {}, false)
    st().setGesture(null) // what undo/Esc do to a running gesture
    fireEvent.pointerUp(el, { button: 0, clientX: 240, clientY: 200 })
    expect(json()).toBe(after)
    expect(st().history.past).toHaveLength(1)
  })

  it('a refused move shows the notice once and leaves the document unchanged', async () => {
    await mount()
    st().setSelection(['C1'], [ref('P1', 1)])
    const before = json()
    dragBy(node('C1'), 1_000_001, 0)
    expect(json()).toBe(before)
    expect(st().history.past).toHaveLength(0)
    expect(st().notice).toBe(NOTICE_MOVE_REFUSED)
  })
})
