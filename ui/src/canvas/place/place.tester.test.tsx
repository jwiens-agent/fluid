// P2-T11 tester tests: independent of place.test.tsx. jsdom maps client px 1:1
// to flow px, so client (x*20, y*20) is grid (x, y).
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore, type Tool } from '../../store'
import { Canvas } from '../Canvas'
import { Palette } from '../Palette'

const st = () => useFluidStore.getState()
const SELECT: Tool = { kind: 'select' }
const btn = (n: string) => screen.getByRole('button', { name: n })
const canvas = () => screen.getByTestId('canvas')
const px = (x: number, y: number, button = 0) => ({ clientX: x, clientY: y, button })
const clickPx = (x: number, y: number, button = 0) => {
  fireEvent.pointerDown(canvas(), px(x, y, button))
  fireEvent.pointerUp(canvas(), px(x, y, button))
}
const mount = () => render(<><Palette /><Canvas /></>)

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
  st().setTool(SELECT)
  st().setGesture(null)
  st().setPointer(null)
  st().showNotice(null)
})

describe('P2-8b placement (tester)', () => {
  it('ghost snaps an off-grid pointer to the nearest grid point and the click places there', async () => {
    mount()
    await userEvent.setup().click(btn('Boiler'))
    fireEvent.pointerMove(canvas(), px(149, 91)) // nearest grid (7, 5)
    const g = screen.getByTestId('placement-ghost')
    expect([g.style.left, g.style.top]).toEqual(['100px', '80px']) // centre (140,100) minus half of 80x40
    clickPx(149, 91)
    expect(st().doc.components[0].position).toEqual({ x: 7, y: 5 })
  })

  it('placing is exactly one undo step; undo then redo restores it; earlier edits survive', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler')); clickPx(100, 100)
    const before = st().history.past.length
    await user.click(btn('Coil')); clickPx(300, 100)
    expect(st().history.past.length).toBe(before + 1)
    act(() => st().undo())
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1'])
    act(() => st().redo())
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1', 'C1'])
  })

  it('after undo of a placement the same id is reused (next free id)', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler')); clickPx(100, 100)
    act(() => st().undo())
    await user.click(btn('Boiler')); clickPx(200, 100)
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1'])
  })

  it('Esc places nothing, adds no history, and a later click does nothing', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Coil'))
    fireEvent.pointerMove(canvas(), px(200, 200))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('placement-ghost')).not.toBeInTheDocument()
    clickPx(200, 200)
    expect(st().doc.components).toHaveLength(0)
    expect(st().history.past).toHaveLength(0)
    expect(st().tool).toEqual(SELECT)
  })

  it('choosing another palette item swaps the ghost and places nothing', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    fireEvent.pointerMove(canvas(), px(200, 200))
    await user.click(btn('Chiller'))
    expect(st().tool).toEqual({ kind: 'place', object: 'chiller' })
    expect(st().doc.components).toHaveLength(0)
    expect(btn('Boiler')).toHaveAttribute('aria-pressed', 'false')
    expect(btn('Chiller')).toHaveAttribute('aria-pressed', 'true')
  })

  it('a right-click does not place', async () => {
    mount()
    await userEvent.setup().click(btn('Boiler'))
    fireEvent.pointerMove(canvas(), px(200, 200))
    clickPx(200, 200, 2)
    expect(st().doc.components).toHaveLength(0)
  })

  it('junction placement: next J id, selected, one undo step', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Junction')); clickPx(100, 100)
    await user.click(btn('Junction')); clickPx(200, 100)
    expect(st().doc.nodes.map((n) => n.id)).toEqual(['J1', 'J2'])
    expect(st().selection).toEqual(['J2'])
    act(() => st().undo())
    expect(st().doc.nodes.map((n) => n.id)).toEqual(['J1'])
  })
})

describe('Pipe button (tester)', () => {
  it('Pipe stays pressed through pointer moves and clicks; a component turns it off; Pipe cancels placement', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Pipe'))
    fireEvent.pointerMove(canvas(), px(100, 100))
    expect(btn('Pipe')).toHaveAttribute('aria-pressed', 'true')
    await user.click(btn('Coil'))
    expect(btn('Pipe')).toHaveAttribute('aria-pressed', 'false')
    expect(btn('Coil')).toHaveAttribute('aria-pressed', 'true')
    await user.click(btn('Pipe'))
    expect(st().tool.kind).toBe('pipe')
    expect(screen.queryByTestId('placement-ghost')).not.toBeInTheDocument()
    expect(st().doc.components).toHaveLength(0)
    await user.click(btn('Pipe'))
    expect(st().tool).toEqual(SELECT)
  })
})
