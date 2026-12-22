// V2.1.1-T8 criteria 1, 3 and 4 (R25.3, R25.4, 70.1.4): the "Coils (n)" tab, the drag onto the canvas,
// and the fields and Delete of an unplaced coil. jsdom has no layout, so client (x·20, y·20) is grid (x, y).
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import type { CoilComponent, Pipe } from '../model/schema'
import { viewDoc, type View } from '../model/views'
import { EMPTY_DOC, useFluidStore } from '../store'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const coil = (id = 'C1') => st().doc.components.find((c) => c.id === id) as CoilComponent
const shown = (view: View) => viewDoc(st().doc, view).components.map((c) => c.id)

const tab = () => screen.getByRole('tab', { name: /^Coils \(\d+\)$/ })
const row = (id = 'C1') => within(screen.getByRole('list', { name: 'Unplaced coils' })).getByRole('button', { name: new RegExp(id) })
const canvas = () => screen.getByTestId('canvas')
const at = (gx: number, gy: number) => ({ clientX: gx * 20, clientY: gy * 20, button: 0, pointerId: 1 })

/** Press on the row and move onto the canvas at grid (gx, gy), without releasing. */
function dragTo(gx: number, gy: number, id = 'C1') {
  fireEvent.pointerDown(row(id), at(100, 5))
  fireEvent.pointerMove(row(id), at(99, 5))
  fireEvent.pointerMove(canvas(), at(gx, gy))
}

const other = (view: View): View => (view === 'water' ? 'airside' : 'water')
const line = (id: string, y: number): Pipe => ({ id, route: [{ x: 2, y }, { x: 8, y }] })

/** App in `view`, its Coils tab open, with C1 placed in the other view only. */
async function open(view: View, extra: Partial<typeof EMPTY_DOC> = {}) {
  const user = userEvent.setup()
  render(<App />) // first: starting the app loads the stored drawing
  act(() => {
    st().resetDocument({ ...EMPTY_DOC, ...extra })
    st().setView(other(view))
    st().addObject('coil', { x: 10, y: 10 })
    st().setView(view)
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
  useFluidStore.setState({ notice: null })
})

describe('the tab is always there (criterion 3)', () => {
  it('is the fourth tab, with its own labelled panel and the empty message at n = 0', async () => {
    render(<App />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Inspector', 'JSON', 'Issues', 'Coils (0)'])
    await userEvent.click(tab())
    expect(screen.getByRole('tabpanel', { name: 'Coils (0)' })).toHaveAttribute('id', 'panel-coils')
    expect(screen.getByText('Every coil is placed in this view.')).toBeInTheDocument()
    act(() => st().setView('airside'))
    expect(tab()).toHaveTextContent('Coils (0)')
    expect(screen.getByText('Every coil is placed in this view.')).toBeInTheDocument()
  })

  it('n counts only Air side coils in Airside, and every unplaced coil in Water', () => {
    render(<App />)
    act(() => {
      st().addObject('coil', { x: 10, y: 10 })
      st().addObject('coil', { x: 20, y: 10 })
      st().setCoilType(['C2'], 'direct_load')
    })
    expect(tab()).toHaveTextContent('Coils (0)')
    act(() => st().setView('airside'))
    expect(tab()).toHaveTextContent('Coils (1)')
    act(() => {
      st().addObject('coil', { x: 40, y: 10 })
      st().setCoilType(['C3'], 'direct_load')
      st().setView('water')
    })
    expect(tab()).toHaveTextContent('Coils (1)') // C3: Direct load, unplaced in Water
    act(() => st().setView('airside'))
    expect(tab()).toHaveTextContent('Coils (1)') // C1 only
  })
})

for (const view of ['water', 'airside'] as const) {
  describe(`dragging a coil out of the ${view} tab (criterion 1)`, () => {
    it('shows the ghost, places on the grid in one step, and the lines connect', async () => {
      await open(view, view === 'water' ? { pipes: [line('L1', 30)] } : { ducts: [line('L1', 30)] })
      expect(tab()).toHaveTextContent('Coils (1)')
      expect(shown(view)).toEqual([])
      const n = past()
      dragTo(10.3, 29.8)
      const ghost = screen.getByTestId('placement-ghost')
      expect(ghost).toHaveStyle({ left: '160px', top: '580px' })
      expect(past()).toBe(n)
      fireEvent.pointerUp(canvas(), at(10.3, 29.8))
      expect(tab()).toHaveTextContent('Coils (0)')
      expect(shown(view)).toEqual(['C1'])
      expect(view === 'water' ? coil().position : coil().airside?.position).toEqual({ x: 10, y: 30 })
      expect(view === 'water' ? coil().airside?.position : coil().position).toEqual({ x: 10, y: 10 })
      expect((view === 'water' ? st().doc.pipes : st().doc.ducts)[0].b).toEqual({ id: 'C1', port: 'in' })
      expect(st().tool).toEqual({ kind: 'select' })
      expect(past()).toBe(n + 1)
      act(() => st().undo())
      expect(tab()).toHaveTextContent('Coils (1)')
      expect((view === 'water' ? st().doc.pipes : st().doc.ducts)[0].b).toBeUndefined()
    })

    it('Escape cancels, and the release after it places nothing', async () => {
      await open(view)
      const before = st().doc
      dragTo(10, 30)
      fireEvent.keyDown(row(), { key: 'Escape' })
      expect(screen.queryByTestId('placement-ghost')).toBeNull()
      expect(st().tool).toEqual({ kind: 'select' })
      fireEvent.pointerUp(canvas(), at(10, 30))
      expect(st().doc).toBe(before)
    })

    it('a drop outside the canvas cancels', async () => {
      await open(view)
      const before = st().doc
      dragTo(10, 30)
      fireEvent.pointerUp(document.body, at(100, 5))
      expect(st().doc).toBe(before)
      expect(st().tool).toEqual({ kind: 'select' })
      expect(tab()).toHaveTextContent('Coils (1)')
    })

    it('a lost pointer cancels', async () => {
      await open(view)
      dragTo(10, 30)
      fireEvent.pointerCancel(canvas(), at(10, 30))
      expect(st().tool).toEqual({ kind: 'select' })
      expect(shown(view)).toEqual([])
    })
  })

  describe(`a row of the ${view} tab (criterion 4)`, () => {
    it('shows the fields of the coil, and an edit keeps it unplaced', async () => {
      const user = await open(view)
      await user.click(row())
      expect(st().selection).toEqual(['C1'])
      expect(st().tool).toEqual({ kind: 'select' })
      expect(row()).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByTestId('inspector-id')).toHaveTextContent('C1')
      const name = screen.getByLabelText('Name')
      await user.clear(name)
      await user.type(name, 'AHU-1{Enter}')
      expect(coil().name).toBe('AHU-1')
      expect(row()).toHaveTextContent('AHU-1')
      expect(tab()).toHaveTextContent('Coils (1)')
      await user.click(screen.getByRole('tab', { name: 'Inspector' }))
      expect(screen.getByTestId('inspector-id')).toHaveTextContent('C1')
    })

    for (const how of ['button', 'key'] as const) {
      it(`Delete (${how}) removes the coil everywhere in one step`, async () => {
        const user = await open(view)
        await user.click(row())
        const before = st().doc
        const n = past()
        if (how === 'button') await user.click(screen.getByRole('button', { name: 'Delete' }))
        else await user.keyboard('{Delete}')
        expect(st().doc.components).toEqual([])
        expect(shown(other(view))).toEqual([])
        expect(tab()).toHaveTextContent('Coils (0)')
        expect(past()).toBe(n + 1)
        act(() => st().undo())
        expect(st().doc).toEqual(before)
      })
    }
  })
}

it('a press that moves less than the click slop is a click, not a drag', async () => {
  await open('airside')
  fireEvent.pointerDown(row(), { clientX: 100, clientY: 100, button: 0, pointerId: 1 })
  fireEvent.pointerMove(row(), { clientX: 102, clientY: 101, button: 0, pointerId: 1 })
  expect(st().tool).toEqual({ kind: 'select' })
})

it('the Coil palette button is not shown as pressed while a coil is dragged from the tab', async () => {
  await open('airside')
  dragTo(10, 30)
  expect(within(screen.getByRole('navigation', { name: 'Palette' })).getByRole('button', { name: 'Coil' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})
