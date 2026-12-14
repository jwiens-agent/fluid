// V2.1.1-T12 (R28.1, 70.5.2): a click on a pipe or duct selects it whole and remembers the clicked
// segment; a drag moves that segment (T11); Ctrl/Cmd adds, Shift removes; Delete and colour act on it.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../../model/checkDrawing'
import type { GridPoint, SystemDescription } from '../../model/schema'
import { boxSelect } from '../../model/selection'
import { EMPTY_DOC, selectedObjectIds, selectViewDoc, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import { deleteSelectionGuarded } from '../deleteGuard'

const load = (name: string): SystemDescription => {
  const r = parseDrawing(JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/${name}.json`, 'utf8')))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const BENT = load('ac5-bent')
const st = () => useFluidStore.getState()
const pt = (x: number, y: number): GridPoint => ({ x, y })
const route = (id: string) => st().doc.pipes.find((p) => p.id === id)!.route
const hit = (pipe: string, i: number) =>
  document.querySelector(`.pipe-hit[data-pipe-id="${pipe}"][data-segment="${i}"]`) as Element
const click = (el: Element, init: object = {}) => {
  fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 180, ...init })
  fireEvent.pointerUp(el, { button: 0, clientX: 200, clientY: 180, ...init })
}

beforeEach(() => {
  st().resetDocument(BENT)
  st().setView('water')
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setSelection([])
})

describe('click on a pipe', () => {
  it('selects the whole pipe and remembers the clicked segment', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    click(hit('P1', 2))
    expect(selectedObjectIds(st())).toEqual(['P1'])
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 2 }])
    expect(st().history.past).toHaveLength(0)
  })

  it('a click then a drag moves the clicked segment, as one undo step (T11 kept)', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const el = hit('P1', 1)
    fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 180 })
    fireEvent.pointerMove(el, { clientX: 240, clientY: 180 })
    fireEvent.pointerUp(el, { button: 0, clientX: 240, clientY: 180 })
    expect(route('P1')).toEqual([pt(9, 11), pt(12, 11), pt(12, 8), pt(13, 8), pt(13, 10)])
    expect(st().history.past).toHaveLength(1)
    act(() => st().undo())
    expect(st().doc).toEqual(BENT)
  })

  it('Ctrl/Cmd+click adds another pipe; Shift+click removes it', async () => {
    const two: SystemDescription = {
      ...BENT,
      pipes: [...BENT.pipes, { id: 'PX', route: [pt(40, 40), pt(50, 40)] }],
    }
    st().resetDocument(two)
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    click(hit('P1', 1))
    click(hit('PX', 0), { ctrlKey: true })
    expect(selectedObjectIds(st())).toEqual(['P1', 'PX'])
    click(hit('P1', 1), { shiftKey: true })
    expect(selectedObjectIds(st())).toEqual(['PX'])
    click(hit('P1', 3), { metaKey: true })
    expect(selectedObjectIds(st())).toEqual(['PX', 'P1'])
  })
})

describe('Delete and colour on selected pipes (criterion 4)', () => {
  it('Delete removes a clicked pipe, as one undo step', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    click(hit('P1', 1))
    act(() => deleteSelectionGuarded())
    expect(st().doc.pipes.find((p) => p.id === 'P1')).toBeUndefined()
    expect(st().selection).toEqual([])
    expect(st().segments).toEqual([])
    expect(st().history.past).toHaveLength(1)
    act(() => st().undo())
    expect(st().doc).toEqual(BENT)
  })

  it('Delete removes every pipe of a box selection, and colour applies to them', () => {
    const ids = boxSelect(selectViewDoc(st()), [], pt(-5, -5), pt(80, 80), false)
    expect(ids).toContain('P1')
    act(() => st().setSelection(ids, []))
    act(() => st().setColor(selectedObjectIds(st()), '#2563eb'))
    for (const p of st().doc.pipes) expect(p.color).toBe('#2563eb')
    act(() => deleteSelectionGuarded())
    expect(st().doc.pipes).toEqual([])
  })
})

describe('ducts in the Airside view', () => {
  const AIR: SystemDescription = {
    ...EMPTY_DOC,
    ducts: [
      { id: 'D1', route: [pt(5, 9), pt(17, 9)] },
      { id: 'D2', route: [pt(30, 20), pt(40, 20)] },
    ],
  }
  beforeEach(() => {
    st().resetDocument(AIR)
    st().setView('airside')
  })

  it('a crossing box selects a duct it touches; colour and Delete act on it only', () => {
    const ids = boxSelect(selectViewDoc(st()), [], pt(10, 12), pt(8, 6), false)
    expect(ids).toEqual(['D1'])
    act(() => st().setSelection(ids, []))
    act(() => st().setColor(selectedObjectIds(st()), '#dc2626'))
    expect(st().doc.ducts!.map((d) => d.color)).toEqual(['#dc2626', undefined])
    act(() => deleteSelectionGuarded())
    expect(st().doc.ducts!.map((d) => d.id)).toEqual(['D2'])
  })

  it('a click on a duct segment selects the duct', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    click(hit('D2', 0))
    expect(selectedObjectIds(st())).toEqual(['D2'])
    expect(st().segments).toEqual([{ pipeId: 'D2', index: 0 }])
  })
})

// Fix round 1: Shift-click on any leg removes the whole route (70.5.2, R28.1).
describe('Shift-click removes the whole route, on a different leg too', () => {
  const BEND = [pt(5, 5), pt(10, 5), pt(10, 12)]
  const OTHER = [pt(30, 20), pt(40, 20)]
  const BENT_B = [pt(30, 20), pt(40, 20), pt(40, 28), pt(46, 28)]
  const setup = (view: 'water' | 'airside') => {
    const a = { id: 'A', route: BEND }
    const b = { id: 'B', route: OTHER }
    st().resetDocument(view === 'water' ? { ...EMPTY_DOC, pipes: [a, b] } : { ...EMPTY_DOC, ducts: [a, b] })
    st().setView(view)
    st().setSelection([])
  }
  const routeOf = (view: 'water' | 'airside', id: string) =>
    (view === 'water' ? st().doc.pipes : st().doc.ducts!).find((p) => p.id === id)!.route

  for (const view of ['water', 'airside'] as const) {
    it(`${view}: click leg 0, Ctrl-click B, Shift-click leg 1 of A leaves only B`, async () => {
      setup(view)
      render(<Canvas />)
      await screen.findByTestId('pipe-layer')
      click(hit('A', 0))
      click(hit('B', 0), { ctrlKey: true })
      expect(selectedObjectIds(st())).toEqual(['A', 'B'])
      click(hit('A', 1), { shiftKey: true })
      expect(selectedObjectIds(st())).toEqual(['B'])
      expect(st().segments).toEqual([{ pipeId: 'B', index: 0 }])
    })

    it(`${view}: control, Shift-click on the same leg leaves only B`, async () => {
      setup(view)
      render(<Canvas />)
      await screen.findByTestId('pipe-layer')
      click(hit('A', 0))
      click(hit('B', 0), { ctrlKey: true })
      click(hit('A', 0), { shiftKey: true })
      expect(selectedObjectIds(st())).toEqual(['B'])
      expect(st().segments).toEqual([{ pipeId: 'B', index: 0 }])
    })

    it(`${view}: after the removal a separate plain click then a drag moves B's clicked leg only`, async () => {
      const a = { id: 'A', route: BEND }
      const b = { id: 'B', route: BENT_B }
      st().resetDocument(view === 'water' ? { ...EMPTY_DOC, pipes: [a, b] } : { ...EMPTY_DOC, ducts: [a, b] })
      st().setView(view)
      st().setSelection([])
      render(<Canvas />)
      await screen.findByTestId('pipe-layer')
      click(hit('A', 0))
      click(hit('B', 0), { ctrlKey: true })
      click(hit('A', 1), { shiftKey: true })
      expect(selectedObjectIds(st())).toEqual(['B'])
      // A separate plain click on leg 1 of B, then a drag of that leg 40 px (2 cells) to the right.
      click(hit('B', 1))
      expect(selectedObjectIds(st())).toEqual(['B'])
      expect(st().segments).toEqual([{ pipeId: 'B', index: 1 }])
      const el = hit('B', 1)
      fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 180 })
      fireEvent.pointerMove(el, { clientX: 240, clientY: 180 })
      fireEvent.pointerUp(el, { button: 0, clientX: 240, clientY: 180 })
      // Leg 1 (x = 40) moves to x = 42; both ends of B stay put.
      expect(routeOf(view, 'B')).toEqual([pt(30, 20), pt(42, 20), pt(42, 28), pt(46, 28)])
      expect(routeOf(view, 'B')[3]).toEqual(BENT_B[3])
      expect(routeOf(view, 'A')).toEqual(BEND)
    })
  }
})
