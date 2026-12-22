/**
 * V2.1.1-T13 round 1: Ctrl+C, Ctrl+X and Ctrl+V on coils selected in the "Coils (n)" tab (R2, R29.1, R29.3,
 * R29.4), through the real tab row in the whole app. jsdom has no layout, so client (x·20, y·20) is grid (x, y).
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { parseDrawing } from '../model/checkDrawing'
import { defaultAirSideParameters } from '../model/defaults'
import type { CoilComponent, SystemDescription } from '../model/schema'
import { unplacedCoils, type View } from '../model/views'
import { EMPTY_DOC, useFluidStore } from '../store'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const P = (x: number, y: number) => ({ x, y })
const tab = () => screen.getByRole('tab', { name: /^Coils \(\d+\)$/ })
const row = (id: string) =>
  within(screen.getByRole('list', { name: 'Unplaced coils' })).getByRole('button', { name: new RegExp(id) })
const key = (k: string, target: Element = document.activeElement ?? document.body) =>
  fireEvent.keyDown(target, { key: k, ctrlKey: true })
const point = (x: number, y: number) =>
  fireEvent.pointerMove(screen.getByTestId('canvas'), { clientX: x * 20, clientY: y * 20, pointerId: 1 })
const other = (view: View): View => (view === 'water' ? 'airside' : 'water')
const waiting = (view: View) => unplacedCoils(st().doc, view).map((c) => c.id)

/** C1 waits in `view` and has a line in the other view; S is a boiler or a room on the canvas of `view`, with a line. */
function drawing(view: View): SystemDescription {
  const w = view === 'water'
  const place = { position: P(30, 10) }
  const onC1 = [{ id: 'X1', a: { id: 'C1', port: 'in' }, route: [P(28, 10), P(20, 10)] }]
  const onS = [{ id: 'X2', a: { id: 'S', port: 'out' }, route: [P(12, 20), P(20, 20)] }]
  const boiler = { id: 'S', type: 'boiler', position: P(10, 20), parameters: { supply_temp_f: 170 } }
  const room = { id: 'S', position: P(10, 20), parameters: { load_btu_hr: 9000, setpoint_f: 75 } }
  const r = parseDrawing({
    ...EMPTY_DOC,
    components: [
      { id: 'C1', type: 'coil', name: 'AHU', ...(w ? { airside: place } : place), parameters: defaultAirSideParameters() },
      ...(w ? [boiler] : []),
    ],
    rooms: w ? [] : [room],
    pipes: w ? onS : onC1,
    ducts: w ? onC1 : onS,
  })
  if (!r.ok) throw new Error((r as { message: string }).message)
  return r.doc
}

/** The app in `view` with its Coils tab open and C1 selected by a click on its row. */
async function open(view: View) {
  const user = userEvent.setup()
  render(<App />) // first: starting the app loads the stored drawing
  act(() => {
    st().setView(view)
    st().resetDocument(drawing(view))
  })
  await user.click(tab())
  await user.click(row('C1'))
  expect(st().selection).toEqual(['C1'])
  return user
}

/** `run` is one history step, with exact undo and redo by the keys. */
function oneStep(run: () => void): void {
  const before = JSON.stringify(st().doc)
  const n = past()
  run()
  const after = JSON.stringify(st().doc)
  expect(past()).toBe(n + 1)
  expect(after).not.toBe(before)
  key('z', document.body)
  expect(JSON.stringify(st().doc)).toBe(before)
  key('y', document.body)
  expect(JSON.stringify(st().doc)).toBe(after)
  expect(parseDrawing(JSON.parse(after)).ok).toBe(true)
}

beforeEach(() => {
  localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
  st().setTool({ kind: 'select' })
  st().setPointer(null)
  useFluidStore.setState({ notice: null, clipboard: null, clipboardView: null })
})

describe.each(['water', 'airside'] as const)('a coil selected in the Coils tab, %s view', (view) => {
  it('Ctrl+C on the row replaces an earlier clipboard and changes nothing else', async () => {
    const user = await open(view)
    act(() => st().setSelection(['S']))
    key('c', document.body)
    expect(st().clipboard!.map((o) => o.id)).toEqual(['S'])
    await user.click(row('C1'))
    const doc = st().doc
    key('c')
    expect(st().clipboard!.map((o) => o.id)).toEqual(['C1'])
    expect(st().clipboard![0]).not.toHaveProperty('position')
    expect(st().clipboard![0]).not.toHaveProperty('airside')
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
  })

  it('Ctrl+V adds one coil at the pointer, selected, placed here and listed in the other tab', async () => {
    const user = await open(view)
    const count = st().doc.components.length
    key('c')
    oneStep(() => {
      point(40, 30)
      key('v')
      expect(st().selection).toEqual(['C2'])
    })
    expect(st().doc.components).toHaveLength(count + 1)
    const c2 = st().doc.components.find((c) => c.id === 'C2') as CoilComponent
    expect(c2.name).toBe('AHU')
    expect(view === 'water' ? c2.position : c2.airside?.position).toEqual(P(40, 30))
    expect(view === 'water' ? c2.airside : c2.position).toBeUndefined()
    expect(waiting(view)).toEqual(['C1'])
    act(() => st().setView(other(view)))
    await user.click(tab())
    expect(tab()).toHaveTextContent('Coils (1)')
    expect(row('C2')).toBeInTheDocument()
  })

  it.each([
    ['the tab coil alone', ['C1'], ['C1']],
    ['the tab coil and a canvas object', ['C1', 'S'], ['S', 'C1']],
  ])('Ctrl+X on %s gives the document Delete gives, in one step', async (_name, selection, clipboard) => {
    await open(view)
    const start = st().doc
    act(() => {
      st().setSelection(selection)
      st().deleteSelection()
    })
    const deleted = structuredClone(st().doc)
    expect(deleted).not.toEqual(start)
    act(() => {
      st().resetDocument(start)
      st().setSelection(selection)
    })
    oneStep(() => {
      key('x')
      expect(st().selection).toEqual([])
    })
    expect(st().doc).toEqual(deleted)
    expect(st().clipboard!.map((o) => o.id)).toEqual(clipboard)
    expect([waiting('water'), waiting('airside')]).toEqual([[], []])
  })

  it('Ctrl+X then Ctrl+V moves the coil from the tab onto the canvas', async () => {
    await open(view)
    key('x')
    expect(screen.getByText('Every coil is placed in this view.')).toBeInTheDocument()
    point(40, 30)
    key('v', document.body)
    expect(st().doc.components.filter((c) => c.type === 'coil')).toHaveLength(1)
    expect([waiting(view), waiting(other(view))]).toEqual([[], ['C1']])
  })
})
