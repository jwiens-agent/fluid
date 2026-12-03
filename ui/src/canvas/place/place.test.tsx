// P2-T11: palette tool transitions, pointer placement (ghost, click, Esc).
// jsdom has no layout, so React Flow's screenToFlowPosition maps client px
// 1:1 to flow px: client (x·20, y·20) is grid (x, y).
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore, type Tool } from '../../store'
import { Canvas } from '../Canvas'
import { Palette } from '../Palette'
import { choosePaletteItem, pressedItem, toolAfterChoosing } from './placeTool'

const st = () => useFluidStore.getState()
const SELECT: Tool = { kind: 'select' }

function mount() {
  return render(
    <>
      <Palette />
      <Canvas />
    </>,
  )
}
const btn = (name: string) => screen.getByRole('button', { name })
const canvas = () => screen.getByTestId('canvas')
const at = (gx: number, gy: number) => ({ clientX: gx * 20, clientY: gy * 20, button: 0 })
const click = (gx: number, gy: number) => {
  fireEvent.pointerDown(canvas(), at(gx, gy))
  fireEvent.pointerUp(canvas(), at(gx, gy))
}

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
  st().setTool(SELECT)
  st().setGesture(null)
  st().setPointer(null)
  st().showNotice(null)
})

describe('tool transitions (pure)', () => {
  it('a component or junction starts placement from any tool', () => {
    for (const from of [SELECT, { kind: 'pipe', draft: null } as Tool, { kind: 'place', object: 'coil' } as Tool]) {
      expect(toolAfterChoosing(from, 'boiler')).toEqual({ kind: 'place', object: 'boiler' })
      expect(toolAfterChoosing(from, 'junction')).toEqual({ kind: 'place', object: 'junction' })
    }
  })
  it('choosing the item already being placed cancels it', () => {
    expect(toolAfterChoosing({ kind: 'place', object: 'coil' }, 'coil')).toEqual(SELECT)
  })
  it('Pipe toggles; it cancels a pending placement', () => {
    expect(toolAfterChoosing(SELECT, 'pipe')).toEqual({ kind: 'pipe', draft: null })
    expect(toolAfterChoosing({ kind: 'pipe', draft: null }, 'pipe')).toEqual(SELECT)
    expect(toolAfterChoosing({ kind: 'place', object: 'boiler' }, 'pipe')).toEqual({ kind: 'pipe', draft: null })
  })
  it('pressedItem names the highlighted button', () => {
    expect(pressedItem(SELECT)).toBeNull()
    expect(pressedItem({ kind: 'place', object: 'chiller' })).toBe('chiller')
    expect(pressedItem({ kind: 'pipe', draft: null })).toBe('pipe')
  })
  it('choosePaletteItem writes the store tool', () => {
    choosePaletteItem('coil')
    expect(st().tool).toEqual({ kind: 'place', object: 'coil' })
  })
})

describe('palette buttons', () => {
  it('has five tools; none is pressed at start', () => {
    mount()
    const buttons = within(screen.getByRole('navigation', { name: 'Palette' })).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Boiler', 'Chiller', 'Coil', 'Junction', 'Pipe'])
    expect(buttons.every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true)
  })

  it('Pipe stays highlighted until turned off; choosing a component turns it off', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Pipe'))
    expect(btn('Pipe')).toHaveAttribute('aria-pressed', 'true')
    expect(st().tool.kind).toBe('pipe')
    fireEvent.pointerMove(canvas(), at(3, 3))
    expect(btn('Pipe')).toHaveAttribute('aria-pressed', 'true')
    await user.click(btn('Boiler'))
    expect(btn('Pipe')).toHaveAttribute('aria-pressed', 'false')
    expect(btn('Boiler')).toHaveAttribute('aria-pressed', 'true')
    expect(st().tool).toEqual({ kind: 'place', object: 'boiler' })
  })

  it('choosing Pipe cancels a placement; Pipe again turns it off', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Coil'))
    await user.click(btn('Pipe'))
    expect(st().tool).toEqual({ kind: 'pipe', draft: null })
    expect(btn('Coil')).toHaveAttribute('aria-pressed', 'false')
    await user.click(btn('Pipe'))
    expect(st().tool).toEqual(SELECT)
    expect(btn('Pipe')).toHaveAttribute('aria-pressed', 'false')
  })

  it('only one button is pressed at a time', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    await user.click(btn('Chiller'))
    const pressed = within(screen.getByRole('navigation', { name: 'Palette' }))
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
    expect(pressed.map((b) => b.textContent)).toEqual(['Chiller'])
  })

  it('choosing a component adds nothing: it only starts placement', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    expect(st().doc.components).toHaveLength(0)
    expect(st().history.past).toHaveLength(0)
  })
})

describe('pointer placement', () => {
  it('no ghost until a component is chosen and the pointer is over the canvas', async () => {
    const user = userEvent.setup()
    mount()
    fireEvent.pointerMove(canvas(), at(5, 3))
    expect(screen.queryByTestId('placement-ghost')).not.toBeInTheDocument()
    await user.click(btn('Boiler'))
    fireEvent.pointerMove(canvas(), at(5, 3))
    expect(screen.getByTestId('placement-ghost')).toBeInTheDocument()
    fireEvent.pointerLeave(canvas())
    expect(screen.queryByTestId('placement-ghost')).not.toBeInTheDocument()
  })

  it('the ghost follows the pointer on the grid, centred (component 80×40, junction 20×20)', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    fireEvent.pointerMove(canvas(), { clientX: 103, clientY: 58 }) // rounds to grid (5, 3)
    let g = screen.getByTestId('placement-ghost')
    expect(g).toHaveAttribute('data-object', 'boiler')
    expect([g.style.left, g.style.top]).toEqual(['60px', '40px']) // 5·20 − 40, 3·20 − 20
    expect([g.style.width, g.style.height]).toEqual(['80px', '40px'])
    fireEvent.pointerMove(canvas(), at(8, 2))
    g = screen.getByTestId('placement-ghost')
    expect([g.style.left, g.style.top]).toEqual(['120px', '20px'])
    await user.click(btn('Junction'))
    fireEvent.pointerMove(canvas(), at(5, 3))
    g = screen.getByTestId('placement-ghost')
    expect(g).toHaveAttribute('data-object', 'junction')
    expect([g.style.left, g.style.top, g.style.width, g.style.height]).toEqual(['90px', '50px', '20px', '20px'])
    expect(st().doc.components).toHaveLength(0)
  })

  it('one click places at that grid point, selects it, is one undo step and ends the tool', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    fireEvent.pointerMove(canvas(), at(7, 4))
    click(7, 4)
    expect(st().doc.components).toHaveLength(1)
    const c = st().doc.components[0]
    expect(c.id).toBe('B1')
    expect(c.position).toEqual({ x: 7, y: 4 })
    expect(st().selection).toEqual(['B1'])
    expect(st().history.past).toHaveLength(1)
    expect(st().tool).toEqual(SELECT)
    expect(screen.queryByTestId('placement-ghost')).not.toBeInTheDocument()
    expect(btn('Boiler')).toHaveAttribute('aria-pressed', 'false')
    click(10, 10) // a second click on the pane places nothing more
    expect(st().doc.components).toHaveLength(1)
    act(() => st().undo())
    expect(st().doc.components).toHaveLength(0)
  })

  it('the next placed component gets the next id', async () => {
    const user = userEvent.setup()
    mount()
    for (const [name, x] of [['Boiler', 5], ['Coil', 12]] as const) {
      await user.click(btn(name))
      click(x, 4)
    }
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1', 'C1'])
    expect(st().doc.components.map((c) => c.position)).toEqual([{ x: 5, y: 4 }, { x: 12, y: 4 }])
  })

  it('junction placement works the same way', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Junction'))
    click(6, 6)
    expect(st().doc.nodes).toHaveLength(1)
    expect(st().doc.nodes[0].position).toEqual({ x: 6, y: 6 })
    expect(st().selection).toEqual([st().doc.nodes[0].id])
    expect(st().history.past).toHaveLength(1)
    expect(st().tool).toEqual(SELECT)
  })

  it('Esc cancels with nothing placed', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    fireEvent.pointerMove(canvas(), at(5, 3))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(st().tool).toEqual(SELECT)
    expect(st().doc.components).toHaveLength(0)
    expect(st().history.past).toHaveLength(0)
    expect(screen.queryByTestId('placement-ghost')).not.toBeInTheDocument()
    click(5, 3)
    expect(st().doc.components).toHaveLength(0)
  })

  it('Esc typed in a text field does not cancel', async () => {
    const user = userEvent.setup()
    render(
      <>
        <input aria-label="field" />
        <Palette />
        <Canvas />
      </>,
    )
    await user.click(btn('Boiler'))
    fireEvent.keyDown(screen.getByLabelText('field'), { key: 'Escape' })
    expect(st().tool).toEqual({ kind: 'place', object: 'boiler' })
  })

  it('choosing another palette item cancels the first: only the new ghost remains, nothing placed', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    await user.click(btn('Coil'))
    fireEvent.pointerMove(canvas(), at(5, 3))
    expect(screen.getByTestId('placement-ghost')).toHaveAttribute('data-object', 'coil')
    expect(st().doc.components).toHaveLength(0)
    await user.click(btn('Coil')) // the same item again cancels
    expect(st().tool).toEqual(SELECT)
    expect(screen.queryByTestId('placement-ghost')).not.toBeInTheDocument()
  })

  it('a placement outside the drawing area is refused: notice, nothing placed, ghost stays', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    click(1_000_001, 0)
    expect(st().doc.components).toHaveLength(0)
    expect(st().notice).toMatch(/Not enough room/)
    expect(st().tool).toEqual({ kind: 'place', object: 'boiler' })
  })

  it('a non-primary button does not place', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(btn('Boiler'))
    fireEvent.pointerDown(canvas(), { ...at(5, 3), button: 2 })
    expect(st().doc.components).toHaveLength(0)
    expect(st().tool.kind).toBe('place')
  })
})
