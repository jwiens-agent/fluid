// V2.1.1-T8 tester cases (card t_ba1e2d6e): edge cases around criteria 1-5 and the owner's invariant
// (an unplaced coil has no pipes or ducts in that view). jsdom: client (x·20, y·20) is grid (x, y).
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { parseDrawing } from '../model/checkDrawing'
import type { CoilComponent, Pipe, SystemDescription } from '../model/schema'
import { unplacedCoils, viewDoc, type View } from '../model/views'
import { usePrefs } from '../prefs/prefs'
import { EMPTY_DOC, useFluidStore } from '../store'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const coils = (d: SystemDescription = st().doc) => d.components.filter((c) => c.type === 'coil') as CoilComponent[]
const ids = (view: View) => unplacedCoils(st().doc, view).map((c) => c.id)
const shown = (view: View) => viewDoc(st().doc, view).components.map((c) => c.id)
const tab = () => screen.getByRole('tab', { name: /^Coils \(\d+\)$/ })
const row = (id: string) =>
  within(screen.getByRole('list', { name: 'Unplaced coils' })).getByRole('button', { name: new RegExp(id) })
const canvas = () => screen.getByTestId('canvas')
const at = (gx: number, gy: number) => ({ clientX: gx * 20, clientY: gy * 20, button: 0, pointerId: 1 })
const line = (id: string, y: number): Pipe => ({ id, route: [{ x: 2, y }, { x: 8, y }] })

/** No pipe references a coil with no Water position; no duct references a coil with no Airside placement. */
function invariant(doc: SystemDescription) {
  for (const c of coils(doc)) {
    const on = (p: Pipe) => p.a?.id === c.id || p.b?.id === c.id
    if (c.position === undefined) expect(doc.pipes.filter(on)).toEqual([])
    if (c.airside === undefined) expect(doc.ducts.filter(on)).toEqual([])
  }
}

/** A coil placed only in `view`. */
function addIn(view: View, x: number, y: number): string {
  const back = st().view
  st().setView(view)
  const id = st().addObject('coil', { x, y })
  st().setView(back)
  return id
}

beforeEach(() => {
  localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
  st().setTool({ kind: 'select' })
  st().setPointer(null)
  useFluidStore.setState({ notice: null, clipboard: null, clipboardView: null })
})
afterEach(() => {
  vi.restoreAllMocks()
  usePrefs.setState(usePrefs.getInitialState(), true)
})

describe('ids and editing beside a coil that is in one view only', () => {
  for (const view of ['water', 'airside'] as const) {
    it(`a new ${view} coil does not reuse the id of a coil waiting in that view`, () => {
      const first = addIn(view === 'water' ? 'airside' : 'water', 10, 10)
      const second = addIn(view, 30, 10)
      expect([first, second]).toEqual(['C1', 'C2'])
      expect(coils().map((c) => c.id)).toEqual(['C1', 'C2'])
      expect(ids(view)).toEqual(['C1'])
      expect(shown(view)).toEqual(['C2'])
    })
  }

  it('Water edits (add, move, cut, paste, delete) leave an Airside-only coil unchanged', () => {
    addIn('airside', 10, 10)
    const waiting = coils()[0]
    st().addObject('boiler', { x: 30, y: 10 })
    st().addObject('coil', { x: 50, y: 10 })
    st().moveSelection({ x: 1, y: 1 })
    st().cut()
    st().paste({ x: 60, y: 20 })
    st().deleteSelection()
    expect(coils()).toEqual([waiting])
    expect(st().doc.components.map((c) => c.id)).toEqual(['C1', 'B1'])
  })

  it('an Airside-only coil edited and deleted on the Airside canvas is edited and deleted everywhere', () => {
    st().setView('airside')
    const id = st().addObject('coil', { x: 10, y: 10 })
    st().rename(id, 'Reheat')
    st().moveSelection({ x: 2, y: 0 })
    expect(coils()[0]).toMatchObject({ name: 'Reheat', airside: { position: { x: 12, y: 10 } } })
    expect(coils()[0]).not.toHaveProperty('position')
    expect(ids('water')).toEqual([id])
    const n = past()
    st().deleteSelection()
    expect(coils()).toEqual([])
    expect(ids('water')).toEqual([])
    expect(past()).toBe(n + 1)
  })

  // L87 (T8 interim → R29.1, R29.3, V2.1.1-T13): was "... cuts only the canvas component".
  it('cut with a canvas component and a tab coil both selected cuts both, the canvas component first', () => {
    addIn('airside', 10, 10)
    const boiler = st().addObject('boiler', { x: 30, y: 10 })
    st().setSelection([boiler, 'C1'])
    st().cut()
    expect(st().doc.components).toEqual([])
    expect((st().clipboard as { id: string }[]).map((c) => c.id)).toEqual([boiler, 'C1'])
  })
})

describe('files and autosave', () => {
  it('a file whose pipe or duct names a coil not placed in that view opens with that end open', () => {
    const air = { pipes: [{ ...line('P1', 30), b: { id: 'C1', port: 'in' } }] }
    addIn('airside', 10, 10)
    const a = parseDrawing(JSON.parse(JSON.stringify({ ...st().doc, ...air })))
    expect(a.ok).toBe(true)
    if (a.ok) invariant(a.doc)
    if (a.ok) expect(a.doc.pipes[0].b).toBeUndefined()

    st().resetDocument(EMPTY_DOC)
    addIn('water', 10, 10)
    const water = { ducts: [{ ...line('D1', 30), b: { id: 'C1', port: 'in' } }] }
    const b = parseDrawing(JSON.parse(JSON.stringify({ ...st().doc, ...water })))
    expect(b.ok).toBe(true)
    if (b.ok) expect(b.doc.ducts[0].b).toBeUndefined()
  })

  it('a drawing with a coil of each kind of placement round-trips through parseDrawing', () => {
    addIn('water', 10, 10)
    addIn('airside', 30, 10)
    const r = parseDrawing(JSON.parse(JSON.stringify(st().doc)))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.doc).toEqual(st().doc)
  })
})

describe("the owner's invariant under random editing", () => {
  it('holds after every step of 40 seeded sequences of place, switch, delete, draw, undo and redo', () => {
    let steps = 0
    for (let seed = 1; seed <= 40; seed++) {
      let r = seed
      const rnd = (n: number) => (r = (r * 48271) % 2147483647) % n
      // lines lie where a coil centred on (10|30, 30) has its connectors
      st().resetDocument({ ...EMPTY_DOC, pipes: [line('L1', 30)], ducts: [line('L2', 30)] })
      st().setView('water')
      for (let i = 0; i < 60; i++) {
        const view = st().view
        const all = coils().map((c) => c.id)
        const pick = () => all[rnd(all.length)]
        const op = rnd(9)
        if (op === 0) st().setView(view === 'water' ? 'airside' : 'water')
        else if (op === 1 && all.length < 5) st().addObject('coil', { x: 10 + 20 * rnd(3), y: 30 + 10 * rnd(3) })
        else if (op === 2 && ids(view).length) st().placeCoil(ids(view)[0], { x: 10 + 20 * rnd(3), y: 30 + 10 * rnd(3) })
        else if (op === 3 && all.length) st().setCoilType([pick()], rnd(2) ? 'air_side' : 'direct_load')
        else if (op === 4 && all.length) {
          st().select(pick())
          st().deleteSelection()
        } else if (op === 5) st().undo()
        else if (op === 6) st().redo()
        else if (op === 7 && all.length) {
          st().select(pick())
          st().moveSelection({ x: rnd(3) - 1, y: rnd(3) - 1 })
        } else if (op === 8 && all.length) {
          st().select(pick())
          st().copy()
          st().paste({ x: 10, y: 50 })
        }
        invariant(st().doc)
        for (const c of coils()) {
          if (c.parameters.coil_type === 'direct_load') expect(c.airside).toBeUndefined()
        }
        steps++
      }
    }
    expect(steps).toBe(2400)
  })
})

describe('the tab in the app', () => {
  it('Delete on a row asks once when large deletes are confirmed; Cancel changes nothing', async () => {
    usePrefs.setState({ confirmDeletes: true, confirmDeleteOver: 0 })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<App />)
    act(() => {
      st().resetDocument(EMPTY_DOC)
      addIn('airside', 10, 10)
    })
    await userEvent.click(tab())
    const before = st().doc
    fireEvent.keyDown(row('C1'), { key: 'Delete' })
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(st().doc).toBe(before)
    confirm.mockReturnValue(true)
    fireEvent.keyDown(row('C1'), { key: 'Backspace' })
    expect(coils()).toEqual([])
    expect(tab()).toHaveTextContent('Coils (0)')
  })

  it('a drop on the palette or the side panel tab places nothing, and the next canvas click places nothing', async () => {
    render(<App />)
    act(() => {
      st().resetDocument(EMPTY_DOC)
      addIn('airside', 10, 10)
    })
    await userEvent.click(tab())
    const before = st().doc
    for (const target of [() => screen.getByRole('button', { name: 'Coil' }), () => tab()]) {
      fireEvent.pointerDown(row('C1'), at(100, 5))
      fireEvent.pointerMove(row('C1'), at(99, 5))
      fireEvent.pointerMove(canvas(), at(10, 30))
      fireEvent.pointerUp(target(), at(100, 5))
      expect(st().tool).toEqual({ kind: 'select' })
      fireEvent.pointerDown(canvas(), at(20, 20))
      fireEvent.pointerUp(canvas(), at(20, 20))
      expect(st().doc).toBe(before)
    }
  })

  it('switching the side tab or the view during a drag cancels it', async () => {
    render(<App />)
    act(() => {
      st().resetDocument(EMPTY_DOC)
      addIn('airside', 10, 10)
    })
    await userEvent.click(tab())
    const before = st().doc
    fireEvent.pointerDown(row('C1'), at(100, 5))
    fireEvent.pointerMove(row('C1'), at(99, 5))
    fireEvent.click(screen.getByRole('tab', { name: 'JSON' }))
    fireEvent.pointerUp(canvas(), at(10, 30))
    expect(st().tool).toEqual({ kind: 'select' })
    expect(st().doc).toBe(before)

    fireEvent.click(tab())
    fireEvent.pointerDown(row('C1'), at(100, 5))
    fireEvent.pointerMove(row('C1'), at(99, 5))
    act(() => st().setView('airside'))
    fireEvent.pointerUp(canvas(), at(10, 30))
    expect(st().doc).toBe(before)
  })

  it('a drop outside the drawing area is refused with a notice and the coil stays in the tab', () => {
    addIn('airside', 10, 10)
    const before = st().doc
    expect(st().placeCoil('C1', { x: 2_000_000, y: 0 })).toBe(false)
    expect(st().doc).toBe(before)
    expect(st().notice).toMatch(/Not enough room/)
  })

  it('each Coil type switch through the store is one undo step and moves the coil out of and into the Airside tab', async () => {
    render(<App />)
    act(() => {
      st().resetDocument(EMPTY_DOC)
      addIn('water', 10, 10)
      addIn('airside', 30, 10)
    })
    await userEvent.click(tab())
    expect(tab()).toHaveTextContent('Coils (1)') // C2
    let n = past()
    act(() => st().setCoilType(['C2'], 'direct_load'))
    expect(past()).toBe(n + 1)
    expect(coils()[1]).not.toHaveProperty('airside')
    expect(coils()[1]).not.toHaveProperty('position')
    expect(tab()).toHaveTextContent('Coils (1)') // placed nowhere: it waits in Water
    act(() => st().setView('airside'))
    expect(tab()).toHaveTextContent('Coils (1)') // C1 only; the Direct load C2 is not counted
    expect(shown('airside')).toEqual([])
    n = past()
    act(() => st().setCoilType(['C2'], 'air_side'))
    expect(past()).toBe(n + 1)
    expect(tab()).toHaveTextContent('Coils (2)')
    act(() => st().undo())
    expect(tab()).toHaveTextContent('Coils (1)')
  })
})
