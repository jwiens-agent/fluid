/**
 * Tester tests for V2.1.1-T13 round 1 (card t_e5227b93), independent of coilsTabClipboard.test.tsx.
 * Real App, real tab rows, canvas pointer events and keys. jsdom has no layout: client (x·20, y·20) is grid (x, y).
 * Case numbers are TEST_HANDOFF.md's.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { parseDrawing } from '../model/checkDrawing'
import { defaultAirSideParameters, defaultDirectLoadParameters } from '../model/defaults'
import type { CoilComponent, SystemDescription } from '../model/schema'
import { unplacedCoils, viewDoc, type View } from '../model/views'
import { EMPTY_DOC, useFluidStore } from '../store'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const P = (x: number, y: number) => ({ x, y })
const tab = () => screen.getByRole('tab', { name: /^Coils \(\d+\)$/ })
const row = (id: string) =>
  within(screen.getByRole('list', { name: 'Unplaced coils' })).getByRole('button', { name: new RegExp(`^${id}`) })
const key = (k: string) => fireEvent.keyDown(document.body, { key: k, ctrlKey: true })
const point = (x: number, y: number) =>
  fireEvent.pointerMove(screen.getByTestId('canvas'), { clientX: x * 20, clientY: y * 20, pointerId: 1 })
const ctrlClickNode = (id: string, x: number, y: number) => {
  const at = { button: 0, ctrlKey: true, clientX: x * 20, clientY: y * 20 }
  fireEvent.pointerDown(screen.getByTestId(`node-${id}`), at)
  fireEvent.pointerUp(screen.getByTestId(`node-${id}`), at)
}
const coil = (id: string) => st().doc.components.find((c) => c.id === id) as CoilComponent | undefined
const waiting = (view: View) => unplacedCoils(st().doc, view).map((c) => c.id)
const other = (view: View): View => (view === 'water' ? 'airside' : 'water')
const valid = () => expect(parseDrawing(JSON.parse(JSON.stringify(st().doc))).ok).toBe(true)

/** C1 and C2 wait in `view`'s tab (C1 has a line in the other view). S is a boiler or room on `view`'s canvas. */
function drawing(view: View, coil2: object = {}): SystemDescription {
  const w = view === 'water'
  const air = (id: string, y: number) => ({
    id,
    type: 'coil',
    name: `AHU ${id}`,
    ...(w ? { airside: { position: P(30, y) } } : { position: P(30, y) }),
    parameters: defaultAirSideParameters(),
  })
  const onC1 = [{ id: 'X1', a: { id: 'C1', port: 'in' }, route: [P(28, 10), P(20, 10)] }]
  const r = parseDrawing({
    ...EMPTY_DOC,
    components: [
      air('C1', 10),
      { ...air('C2', 30), ...coil2 },
      ...(w ? [{ id: 'S', type: 'boiler', position: P(10, 20), parameters: { supply_temp_f: 170 } }] : []),
    ],
    rooms: w ? [] : [{ id: 'S', position: P(10, 20), parameters: { load_btu_hr: 9000, setpoint_f: 75 } }],
    pipes: w ? [] : onC1,
    ducts: w ? onC1 : [],
  })
  if (!r.ok) throw new Error((r as { message: string }).message)
  return r.doc
}

async function open(view: View, coil2?: object) {
  const user = userEvent.setup()
  render(<App />)
  act(() => {
    st().setView(view)
    st().resetDocument(drawing(view, coil2))
  })
  await user.click(tab())
  return user
}

beforeEach(() => {
  localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
  st().setTool({ kind: 'select' })
  st().setPointer(null)
  useFluidStore.setState({ notice: null, clipboard: null, clipboardView: null })
})

describe.each(['water', 'airside'] as const)('tester: Coils tab clipboard, %s view', (view) => {
  it('case 14 by the mouse: row click, then Ctrl+click on the canvas object, Ctrl+X removes both', async () => {
    const user = await open(view)
    await user.click(row('C1'))
    ctrlClickNode('S', 10, 20)
    expect([...st().selection].sort()).toEqual(['C1', 'S'])
    const before = st().doc
    key('x')
    expect(st().clipboard!.map((o) => o.id)).toEqual(['S', 'C1'])
    expect(past()).toBe(1)
    expect(st().doc.components.map((c) => c.id)).toEqual(['C2'])
    expect(st().doc.rooms ?? []).toEqual([])
    expect([...(st().doc.pipes ?? []), ...(st().doc.ducts ?? [])]).toEqual([])
    valid()
    key('z')
    expect(st().doc).toEqual(before)
  })

  it('case 12 by the mouse: the coil lands 6 right of the canvas object, which lands on the pointer', async () => {
    const user = await open(view)
    await user.click(row('C1'))
    ctrlClickNode('S', 10, 20)
    key('c')
    point(60, 50)
    key('v')
    const pasted = st().selection
    expect(pasted).toHaveLength(2)
    const doc = viewDoc(st().doc, view)
    expect(doc.components.find((c) => c.id === pasted[0])!.position).toEqual(P(60, 50))
    expect(doc.components.find((c) => c.id === pasted[1])!.position).toEqual(P(66, 50))
    expect(waiting(view)).toEqual(['C1', 'C2'])
    valid()
  })

  it('paste twice at one place gives two new coils with their own ids, one step each', async () => {
    const user = await open(view)
    await user.click(row('C2'))
    key('c')
    point(40, 40)
    key('v')
    const first = st().selection[0]
    key('v')
    const second = st().selection[0]
    expect(second).not.toBe(first)
    expect(past()).toBe(2)
    expect(st().doc.components.filter((c) => c.type === 'coil')).toHaveLength(4)
    expect(waiting(view)).toEqual(['C1', 'C2'])
    expect(waiting(other(view))).toEqual([first, second])
    valid()
  })

  it('paste with the pointer off the canvas still places the coil in the shown view', async () => {
    const user = await open(view)
    await user.click(row('C1'))
    key('c')
    act(() => st().setPointer(null))
    key('v')
    const id = st().selection[0]
    expect(waiting(view)).toEqual(['C1', 'C2'])
    expect(waiting(other(view))).toEqual([id])
    expect(past()).toBe(1)
    valid()
  })

  it('Ctrl+C / Ctrl+X with nothing selected keep the clipboard and the drawing', async () => {
    const user = await open(view)
    await user.click(row('C1'))
    key('c')
    const clip = st().clipboard
    const doc = st().doc
    act(() => st().setSelection([]))
    key('c')
    key('x')
    expect(st().clipboard).toBe(clip)
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
  })

  it('a copy does not follow later edits of the coil, and survives its deletion', async () => {
    const user = await open(view)
    await user.click(row('C1'))
    key('c')
    act(() => st().deleteSelection())
    expect(coil('C1')).toBeUndefined()
    point(40, 40)
    key('v')
    const id = st().selection[0]
    expect(coil(id)!.name).toBe('AHU C1')
    expect(coil(id)!.parameters).toEqual(defaultAirSideParameters())
    valid()
  })

  it('a tab coil pasted beyond the lower edge refuses the whole paste', async () => {
    await open(view)
    act(() => st().setSelection(['C1', 'C2']))
    key('c')
    const doc = st().doc
    act(() => st().paste(P(0, 999_999))) // the second coil would be at y = 1,000,002
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
  })
})

describe('tester: Direct load tab coil (cases 15, 16)', () => {
  const direct = { airside: undefined, position: undefined, parameters: defaultDirectLoadParameters() }

  it('from the Water tab: placed in Water, not listed in Airside; with a boiler in Airside both are skipped', async () => {
    const user = await open('water', direct)
    await user.click(row('C2'))
    key('c')
    const airTab = waiting('airside')
    point(40, 40)
    key('v')
    const id = st().selection[0]
    expect(coil(id)!.position).toEqual(P(40, 40))
    expect(waiting('airside')).toEqual(airTab)
    valid()

    await user.click(row('C1'))
    act(() => st().setSelection(['S', 'C2']))
    key('c')
    act(() => st().setView('airside'))
    const doc = st().doc
    const steps = past()
    key('v')
    expect(st().doc).toBe(doc)
    expect(past()).toBe(steps)
    expect(st().notice).toBe("2 copied objects don't belong in the Airside view and were not pasted.")
  })
})
