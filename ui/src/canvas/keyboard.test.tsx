// P2-T10 keyboard tests on the real Canvas: nudging (PLAN 16.12, 16.16, SPEC R4),
// shortcut routing, the text-field guard, and the v1 junction-bug characterization.
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { snapPosition } from '@xyflow/system'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Component, Junction, SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'
import { handleKeyDown } from './keyboard'

const st = () => useFluidStore.getState()

const comp = (id: string, x: number, y: number): Component => ({
  id,
  type: 'boiler',
  position: { x, y },
  parameters: { supply_temp_f: 180 },
})
const junction = (id: string, x: number, y: number): Junction => ({ id, position: { x, y } })
const docOf = (components: Component[], nodes: Junction[]): SystemDescription => ({
  ...EMPTY_DOC,
  components,
  nodes,
})

const pos = (id: string) => {
  const o = [...st().doc.components, ...st().doc.nodes].find((n) => n.id === id)!
  return o.position
}

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().setResult(null)
  useFluidStore.setState({ clipboard: null })
})

/** Mount the canvas and focus it the way a click does. */
function mountFocused() {
  render(<Canvas />)
  const canvas = screen.getByTestId('canvas')
  canvas.focus()
  return canvas
}

const KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] as const
const DIR = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const

/** 100 deterministic mixed presses; every press moves exactly one grid step and is prevented. */
function hundredPresses(canvas: HTMLElement, ids: string[]) {
  let seed = 7
  for (let i = 0; i < 100; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    const key = KEYS[seed % 4]
    const before = ids.map(pos)
    const notPrevented = fireEvent.keyDown(canvas, { key })
    expect(notPrevented).toBe(false) // preventDefault was called
    ids.forEach((id, k) => {
      expect(pos(id)).toEqual({ x: before[k].x + DIR[key][0], y: before[k].y + DIR[key][1] })
    })
  }
}

describe('P2-5 nudging: exactly one grid step per press', () => {
  it('a junction alone, 100 mixed presses', () => {
    st().resetDocument(docOf([], [junction('J1', 6, 4)]))
    st().setSelection(['J1'])
    hundredPresses(mountFocused(), ['J1'])
    expect(st().history.past).toHaveLength(100)
  })

  it('a junction at negative coordinates, 100 mixed presses', () => {
    st().resetDocument(docOf([], [junction('J1', -7, -3)]))
    st().setSelection(['J1'])
    hundredPresses(mountFocused(), ['J1'])
  })

  it('a component alone, 100 mixed presses', () => {
    st().resetDocument(docOf([comp('B1', 10, 10)], []))
    st().setSelection(['B1'])
    hundredPresses(mountFocused(), ['B1'])
  })

  it('a mixed selection of components and junctions, 100 mixed presses', () => {
    st().resetDocument(docOf([comp('B1', 10, 10), comp('B2', -20, 5)], [junction('J1', 3, 3), junction('J2', -9, 0)]))
    st().setSelection(['B1', 'J1', 'B2', 'J2'])
    const canvas = mountFocused()
    hundredPresses(canvas, ['B1', 'J1', 'B2', 'J2'])
    // relative layout of the group is unchanged
    expect(pos('J1').x - pos('B1').x).toBe(3 - 10)
    expect(pos('J2').y - pos('B2').y).toBe(0 - 5)
  })

  it('arrow keys do nothing (and are not prevented) with an empty selection', () => {
    st().resetDocument(docOf([comp('B1', 10, 10)], []))
    const canvas = mountFocused()
    expect(fireEvent.keyDown(canvas, { key: 'ArrowLeft' })).toBe(true)
    expect(st().history.past).toHaveLength(0)
  })

  it('arrows act only with focus inside the canvas', () => {
    st().resetDocument(docOf([comp('B1', 10, 10)], []))
    st().setSelection(['B1'])
    render(<Canvas />)
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(pos('B1')).toEqual({ x: 10, y: 10 })
  })

  it('one undo step per press, and undo restores the exact position', () => {
    st().resetDocument(docOf([], [junction('J1', 0, 0)]))
    st().setSelection(['J1'])
    const canvas = mountFocused()
    fireEvent.keyDown(canvas, { key: 'ArrowRight' })
    fireEvent.keyDown(canvas, { key: 'ArrowDown' })
    expect(pos('J1')).toEqual({ x: 1, y: 1 })
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    expect(pos('J1')).toEqual({ x: 1, y: 0 })
    fireEvent.keyDown(canvas, { key: 'z', metaKey: true })
    expect(pos('J1')).toEqual({ x: 0, y: 0 })
    fireEvent.keyDown(canvas, { key: 'y', ctrlKey: true })
    expect(pos('J1')).toEqual({ x: 1, y: 0 })
    fireEvent.keyDown(canvas, { key: 'Z', metaKey: true, shiftKey: true })
    expect(pos('J1')).toEqual({ x: 1, y: 1 })
  })
})

describe('R4 root cause (PLAN 16.16): the v1 snapping chain, recomputed with the real snapPosition', () => {
  // v1: junction origin [0.5, 0.5]; React Flow keeps the top-left c − 10, snaps (top-left + 20·dir),
  // adds the origin back, then v1's snapJunctionChanges rounded the centre to the grid again.
  const GRID = 20
  const snap = (v: number) => snapPosition({ x: v, y: 0 }, [GRID, GRID]).x
  const v1Step = (c: number, dir: 1 | -1) => {
    const topLeft = c - 10
    const rf = snap(topLeft + GRID * dir) + 10
    return Math.round(rf / GRID) * GRID + 0
  }

  it.each([0, 100, -100, 2000])('a junction at c = %i moves +40 right and 0 left (v1), never ±20', (c) => {
    expect(v1Step(c, 1)).toBe(c + 40)
    expect(v1Step(c, -1)).toBe(c)
  })

  it('the v2 nudge is exactly ±1 grid step (±20 px) in both directions', () => {
    st().resetDocument(docOf([], [junction('J1', 5, 5)]))
    st().setSelection(['J1'])
    st().moveSelection({ x: 1, y: 0 })
    expect(pos('J1')).toEqual({ x: 6, y: 5 })
    st().moveSelection({ x: -1, y: 0 })
    st().moveSelection({ x: -1, y: 0 })
    expect(pos('J1')).toEqual({ x: 4, y: 5 })
  })
})

describe('shortcut routing (PLAN 16.12)', () => {
  it('Delete and Backspace delete the whole selection when focus is in the canvas', () => {
    st().resetDocument(docOf([comp('B1', 0, 0), comp('B2', 10, 0)], [junction('J1', 5, 5)]))
    st().setSelection(['B1', 'J1'])
    const canvas = mountFocused()
    expect(fireEvent.keyDown(canvas, { key: 'Delete' })).toBe(false)
    expect(st().doc.components.map((c) => c.id)).toEqual(['B2'])
    expect(st().doc.nodes).toEqual([])
    st().setSelection(['B2'])
    fireEvent.keyDown(canvas, { key: 'Backspace' })
    expect(st().doc.components).toEqual([])
  })

  it('Delete does nothing when focus is outside the canvas', () => {
    st().resetDocument(docOf([comp('B1', 0, 0)], []))
    st().setSelection(['B1'])
    render(<Canvas />)
    fireEvent.keyDown(document.body, { key: 'Delete' })
    expect(st().doc.components).toHaveLength(1)
  })

  it.each([
    ['ctrlKey', { ctrlKey: true }],
    ['metaKey', { metaKey: true }],
  ])('copy, cut and paste with %s: ids, layout, centred on the pointer', (_n, mod) => {
    st().resetDocument(docOf([comp('B1', 10, 10), comp('B2', 20, 14)], []))
    st().setSelection(['B1', 'B2'])
    render(<Canvas />)
    fireEvent.keyDown(document.body, { key: 'c', ...mod })
    expect(st().clipboard).toHaveLength(2)
    st().setPointer({ x: 50, y: 50 })
    fireEvent.keyDown(document.body, { key: 'v', ...mod })
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1', 'B2', 'B3', 'B4'])
    // centre of the copies' box = (round((10+20)/2), round((10+14)/2)) = (15, 12) lands on (50, 50)
    expect(pos('B3')).toEqual({ x: 45, y: 48 })
    expect(pos('B4')).toEqual({ x: 55, y: 52 })
    expect(st().selection).toEqual(['B3', 'B4'])
    fireEvent.keyDown(document.body, { key: 'z', ...mod })
    expect(st().doc.components).toHaveLength(2)
    // cut removes the selection, paste again brings it back at the pointer
    st().setSelection(['B1'])
    fireEvent.keyDown(document.body, { key: 'x', ...mod })
    expect(st().doc.components.map((c) => c.id)).toEqual(['B2'])
    expect(st().clipboard).toHaveLength(1)
  })

  it('paste with the pointer off the canvas lands on the viewport centre (a grid point)', () => {
    st().resetDocument(docOf([comp('B1', 10, 10)], []))
    st().setSelection(['B1'])
    render(<Canvas />)
    fireEvent.keyDown(document.body, { key: 'c', ctrlKey: true })
    st().setPointer(null)
    fireEvent.keyDown(document.body, { key: 'v', ctrlKey: true })
    const added = st().doc.components[1]
    expect(Number.isInteger(added.position.x) && Number.isInteger(added.position.y)).toBe(true)
  })

  it('undo, redo and clipboard keys work with focus anywhere outside a text field', () => {
    st().resetDocument(docOf([comp('B1', 0, 0)], []))
    st().setSelection(['B1'])
    st().deleteSelection()
    const ev = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })
    expect(handleKeyDown(ev)).toBe(true)
    expect(ev.defaultPrevented).toBe(true)
    expect(st().doc.components).toHaveLength(1)
  })

  it('unrelated keys are not consumed', () => {
    const ev = new KeyboardEvent('keydown', { key: 'a', cancelable: true })
    expect(handleKeyDown(ev)).toBe(false)
    expect(ev.defaultPrevented).toBe(false)
    const ctrlA = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, cancelable: true })
    expect(handleKeyDown(ctrlA)).toBe(false)
    expect(ctrlA.defaultPrevented).toBe(false)
  })

  it('Esc: cancels a gesture first, then the pipe tool, then a placement, then clears the selection', () => {
    st().resetDocument(docOf([comp('B1', 0, 0)], []))
    st().setSelection(['B1'])
    render(<Canvas />)
    st().setGesture({ kind: 'move', delta: { x: 1, y: 1 } })
    st().setTool({ kind: 'place', object: 'coil' })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(st().gesture).toBeNull()
    expect(st().tool.kind).toBe('place')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(st().tool.kind).toBe('select')
    expect(st().selection).toEqual(['B1'])
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(st().selection).toEqual([])
    st().setTool({ kind: 'pipe', draft: null })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(st().tool.kind).toBe('select')
  })
})

describe('text-field guard: shortcuts do nothing and are not prevented while typing', () => {
  it.each(['input', 'textarea'])('keys in a %s keep their text behaviour', (tag) => {
    st().resetDocument(docOf([comp('B1', 10, 10)], []))
    st().setSelection(['B1'])
    render(
      <>
        <Canvas />
        {tag === 'input' ? <input data-testid="field" /> : <textarea data-testid="field" />}
      </>,
    )
    const field = screen.getByTestId('field')
    field.focus()
    for (const init of [
      { key: 'Delete' },
      { key: 'Backspace' },
      { key: 'ArrowLeft' },
      { key: 'Escape' },
      { key: 'z', ctrlKey: true },
      { key: 'y', metaKey: true },
      { key: 'c', ctrlKey: true },
      { key: 'x', metaKey: true },
      { key: 'v', ctrlKey: true },
    ]) {
      expect(fireEvent.keyDown(field, init)).toBe(true) // not prevented
    }
    expect(st().doc.components).toHaveLength(1)
    expect(pos('B1')).toEqual({ x: 10, y: 10 })
    expect(st().selection).toEqual(['B1'])
    expect(st().clipboard).toBeNull()
    expect(st().history.past).toHaveLength(0)
  })

  it('a real typing session in an input does not touch the drawing', async () => {
    st().resetDocument(docOf([comp('B1', 10, 10)], []))
    st().setSelection(['B1'])
    render(
      <>
        <Canvas />
        <input data-testid="field" />
      </>,
    )
    const user = userEvent.setup()
    await user.click(screen.getByTestId('field'))
    await user.keyboard('abc{Backspace}{ArrowLeft}{Delete}')
    expect(screen.getByTestId('field')).toHaveValue('a')
    expect(st().doc.components).toHaveLength(1)
  })
})
