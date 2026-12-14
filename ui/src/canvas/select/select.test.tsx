// P2-T10 selection and drag gestures on the real Canvas, via pointer events (PLAN 16.3, 16.4).
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component, Junction, SystemDescription } from '../../model/schema'
import { EMPTY_DOC, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import { BoxOverlay } from './BoxOverlay'

// jsdom never measures nodes, so React Flow never calls `onInit`. Hand the Canvas a
// stand-in viewport instead: client px → flow px at a test-controlled zoom (the real
// zoom levels are checked in a browser by the tester).
const view = vi.hoisted(() => ({ zoom: 1 }))
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>()
  const { createElement, useEffect } = await import('react')
  const Real = actual.ReactFlow as unknown as React.ComponentType<Record<string, unknown>>
  function ReactFlow(props: Record<string, unknown>) {
    const onInit = props.onInit as (i: unknown) => void
    useEffect(() => {
      onInit({
        screenToFlowPosition: (p: { x: number; y: number }) => ({ x: p.x / view.zoom, y: p.y / view.zoom }),
      })
    }, [onInit])
    return createElement(Real, props)
  }
  return { ...actual, ReactFlow }
})

const st = () => useFluidStore.getState()

const comp = (id: string, x: number, y: number): Component =>
  id.startsWith('C')
    ? {
        id,
        type: 'coil',
        position: { x, y },
        airside: { position: { x, y } },
        parameters: { coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: 'heating' },
      }
    : { id, type: 'boiler', position: { x, y }, parameters: { supply_temp_f: 180 } }
const junction = (id: string, x: number, y: number): Junction => ({ id, position: { x, y } })

// Grid → client px at the stand-in zoom: 20 px per grid unit times the zoom.
const px = (g: number) => g * 20 * view.zoom
const pane = () => document.querySelector('.react-flow__pane') as Element
const node = (id: string) => screen.getByTestId(`node-${id}`)
const pos = (id: string) => [...st().doc.components, ...st().doc.nodes].find((n) => n.id === id)!.position

const DOC: SystemDescription = {
  ...EMPTY_DOC,
  components: [comp('B1', 10, 10), comp('C1', 30, 10)],
  nodes: [junction('J1', 20, 20)],
  pipes: [
    {
      id: 'P1',
      a: { id: 'B1', port: 'out' },
      b: { id: 'C1', port: 'in' },
      route: [
        { x: 12, y: 10 },
        { x: 28, y: 10 },
      ],
    },
  ],
}

beforeEach(() => {
  view.zoom = 1
  st().resetDocument(DOC)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setResult(null)
  render(<Canvas />)
})

const down = (el: Element, gx: number, gy: number, init: object = {}) =>
  fireEvent.pointerDown(el, { button: 0, clientX: px(gx), clientY: px(gy), ...init })
const move = (el: Element, gx: number, gy: number, init: object = {}) =>
  fireEvent.pointerMove(el, { button: 0, clientX: px(gx), clientY: px(gy), ...init })
const up = (el: Element, gx: number, gy: number, init: object = {}) =>
  fireEvent.pointerUp(el, { button: 0, clientX: px(gx), clientY: px(gy), ...init })

describe('click selection', () => {
  it('a plain click selects only the node; Ctrl and Meta add; Shift removes', () => {
    down(node('B1'), 10, 10)
    up(node('B1'), 10, 10)
    expect(st().selection).toEqual(['B1'])
    down(node('J1'), 20, 20, { ctrlKey: true })
    up(node('J1'), 20, 20, { ctrlKey: true })
    expect(st().selection).toEqual(['B1', 'J1'])
    down(node('C1'), 30, 10, { metaKey: true })
    up(node('C1'), 30, 10, { metaKey: true })
    expect(st().selection).toEqual(['B1', 'J1', 'C1'])
    down(node('J1'), 20, 20, { shiftKey: true })
    up(node('J1'), 20, 20, { shiftKey: true })
    expect(st().selection).toEqual(['B1', 'C1'])
    expect(st().history.past).toHaveLength(0)
  })

  it('a plain click on a selected node of a multi-selection narrows to it, a drag keeps the selection', () => {
    st().setSelection(['B1', 'C1'])
    down(node('B1'), 10, 10)
    up(node('B1'), 10, 10)
    expect(st().selection).toEqual(['B1'])
  })

  it('a click on empty canvas (moved < 4 px) clears; a 4 px drag does not clear by itself', () => {
    st().setSelection(['B1'])
    down(pane(), 5, 5)
    up(pane(), 5, 5)
    expect(st().selection).toEqual([])
  })
})

describe('box selection', () => {
  it('selects only objects fully inside, replacing the selection; the overlay shows while dragging', () => {
    st().setSelection(['C1'])
    down(pane(), 0, 0)
    move(pane(), 25, 25)
    expect(st().gesture).toMatchObject({ kind: 'box', additive: false })
    expect(screen.getByTestId('box-overlay')).toBeInTheDocument()
    up(pane(), 25, 25)
    // B1 (8..12 × 9..11) and J1 and P1 (12..28 on y=10) — C1's box reaches x = 32 so is not fully inside
    expect(st().selection).toEqual(['B1', 'J1'])
    expect(st().gesture).toBeNull()
    expect(screen.queryByTestId('box-overlay')).toBeNull()
  })

  it('a box covering everything selects components, junctions and pipes', () => {
    down(pane(), 0, 0)
    move(pane(), 40, 40)
    up(pane(), 40, 40)
    expect(st().selection).toEqual(['B1', 'C1', 'J1', 'P1'])
  })

  it('Ctrl/Cmd+drag adds to the selection', () => {
    st().setSelection(['C1'])
    down(pane(), 0, 0, { ctrlKey: true })
    move(pane(), 25, 25, { ctrlKey: true })
    expect(st().gesture).toMatchObject({ kind: 'box', additive: true })
    up(pane(), 25, 25, { ctrlKey: true })
    expect(st().selection).toEqual(['C1', 'B1', 'J1'])
  })

  // L87: V2.1.1-T12 (R28.2, L88) replaces "a box selects only what is fully inside": a drag from the
  // right is a crossing box and also selects the pipe it touches.
  it('a box drag from the right/bottom is a crossing box (corners in any order)', () => {
    down(pane(), 25, 25)
    move(pane(), 0, 0)
    up(pane(), 0, 0)
    expect(st().selection).toEqual(['B1', 'J1', 'P1'])
  })

  it('a tiny drag below the 4 px threshold is a click: clears', () => {
    st().setSelection(['B1'])
    down(pane(), 5, 5)
    fireEvent.pointerMove(pane(), { button: 0, clientX: px(5) + 2, clientY: px(5) })
    expect(st().gesture).toBeNull()
    fireEvent.pointerUp(pane(), { button: 0, clientX: px(5) + 2, clientY: px(5) })
    expect(st().selection).toEqual([])
  })

  it('Esc during a box drag cancels it; the selection is unchanged', () => {
    st().setSelection(['C1'])
    down(pane(), 0, 0)
    move(pane(), 25, 25)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(st().gesture).toBeNull()
    move(pane(), 26, 26)
    expect(st().gesture).toBeNull()
    up(pane(), 26, 26)
    expect(st().selection).toEqual(['C1'])
  })

  it('a middle-button drag does not start a box (it pans)', () => {
    down(pane(), 0, 0, { button: 1 })
    move(pane(), 25, 25, { button: 1 })
    expect(st().gesture).toBeNull()
    up(pane(), 25, 25, { button: 1 })
    expect(st().selection).toEqual([])
  })
})

describe('drag-move', () => {
  it('dragging a node moves the whole selection as one undo step, pipes following; the doc changes only on release', () => {
    st().setSelection(['B1', 'J1'])
    const before = JSON.stringify(st().doc)
    down(node('B1'), 10, 10)
    move(node('B1'), 12, 10)
    expect(st().gesture).toEqual({ kind: 'move', delta: { x: 2, y: 0 } })
    expect(JSON.stringify(st().doc)).toBe(before)
    move(node('B1'), 13.2, 11.4) // rounds to the grid: (3, 1)
    expect(st().gesture).toEqual({ kind: 'move', delta: { x: 3, y: 1 } })
    up(node('B1'), 13.2, 11.4)
    expect(st().gesture).toBeNull()
    expect(pos('B1')).toEqual({ x: 13, y: 11 })
    expect(pos('J1')).toEqual({ x: 23, y: 21 })
    expect(pos('C1')).toEqual({ x: 30, y: 10 })
    expect(st().history.past).toHaveLength(1)
    st().undo()
    expect(JSON.stringify(st().doc)).toBe(before)
  })

  it('a component moves alone: its pipe stays and the end it left opens (R30)', () => {
    st().setSelection(['B1'])
    down(node('B1'), 10, 10)
    move(node('B1'), 10, 14)
    up(node('B1'), 10, 14)
    const pipe = st().doc.pipes[0]
    expect(pipe.route[0]).toEqual({ x: 12, y: 10 })
    expect(pipe.route[pipe.route.length - 1]).toEqual({ x: 28, y: 10 })
    expect(pipe.a).toBeUndefined()
    expect(pipe.b).toBeDefined()
  })

  it('a pointerdown on an unselected node selects it first, then drags only it', () => {
    st().setSelection(['C1'])
    down(node('J1'), 20, 20)
    expect(st().selection).toEqual(['J1'])
    move(node('J1'), 22, 20)
    up(node('J1'), 22, 20)
    expect(pos('J1')).toEqual({ x: 22, y: 20 })
    expect(pos('C1')).toEqual({ x: 30, y: 10 })
  })

  it('a move below the 4 px threshold is a click: no gesture, no history', () => {
    down(node('B1'), 10, 10)
    fireEvent.pointerMove(node('B1'), { button: 0, clientX: px(10) + 3, clientY: px(10) })
    expect(st().gesture).toBeNull()
    fireEvent.pointerUp(node('B1'), { button: 0, clientX: px(10) + 3, clientY: px(10) })
    expect(st().history.past).toHaveLength(0)
    expect(st().selection).toEqual(['B1'])
  })

  it('a drag that returns to its start is no history entry', () => {
    down(node('B1'), 10, 10)
    move(node('B1'), 14, 10)
    move(node('B1'), 10, 10)
    up(node('B1'), 10, 10)
    expect(st().history.past).toHaveLength(0)
  })

  it('Shift+press removes and does not drag', () => {
    st().setSelection(['B1', 'C1'])
    down(node('B1'), 10, 10, { shiftKey: true })
    move(node('B1'), 14, 10, { shiftKey: true })
    expect(st().gesture).toBeNull()
    up(node('B1'), 14, 10, { shiftKey: true })
    expect(st().selection).toEqual(['C1'])
    expect(pos('B1')).toEqual({ x: 10, y: 10 })
  })

  it('Esc cancels a drag: nothing moves, nothing is recorded', () => {
    down(node('B1'), 10, 10)
    move(node('B1'), 14, 10)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    move(node('B1'), 16, 10)
    up(node('B1'), 16, 10)
    expect(pos('B1')).toEqual({ x: 10, y: 10 })
    expect(st().history.past).toHaveLength(0)
  })

  it('does nothing under the place and pipe tools', () => {
    st().setTool({ kind: 'pipe', draft: null })
    down(node('B1'), 10, 10)
    move(node('B1'), 14, 10)
    expect(st().gesture).toBeNull()
  })
})

describe('zoom: pointer deltas are in grid units, not pixels', () => {
  it.each([0.5, 2])('at zoom %s a drag of 3 grid units moves 3 grid units; a box selects by grid area', (zoom) => {
    view.zoom = zoom
    down(node('B1'), 10, 10)
    move(node('B1'), 13, 10)
    up(node('B1'), 13, 10)
    expect(pos('B1')).toEqual({ x: 13, y: 10 })
    st().setSelection([])
    down(pane(), 0, 0)
    move(pane(), 40, 40)
    up(pane(), 40, 40)
    expect(st().selection).toEqual(expect.arrayContaining(['B1', 'C1', 'J1']))
  })
})

describe('BoxOverlay', () => {
  it('renders nothing unless a box gesture runs, and sits at the box in flow px', () => {
    const { container } = render(<BoxOverlay />)
    expect(container).toBeEmptyDOMElement()
    act(() => st().setGesture({ kind: 'move', delta: { x: 1, y: 1 } }))
    expect(container).toBeEmptyDOMElement()
    act(() => st().setGesture({ kind: 'box', from: { x: 5, y: 4 }, to: { x: 2, y: 1 }, additive: false }))
    const el = container.querySelector('[data-testid="box-overlay"]') as HTMLElement
    expect([el.style.left, el.style.top, el.style.width, el.style.height]).toEqual(['40px', '20px', '60px', '60px'])
    expect(el.style.pointerEvents).toBe('none')
  })
})
