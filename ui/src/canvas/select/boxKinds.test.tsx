// V2.1.1-T12 (R28.2, L88): window and crossing boxes, the overlay kind and style, additive boxes,
// and the current view only.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { boxKind, boxSelect, objectsInBox } from '../../model/selection'
import type { Component, Junction, SystemDescription } from '../../model/schema'
import { EMPTY_DOC, selectViewDoc, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import { BoxOverlay } from './BoxOverlay'

// Same stand-in viewport as select.test.tsx: client px → flow px at zoom 1.
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>()
  const { createElement, useEffect } = await import('react')
  const Real = actual.ReactFlow as unknown as React.ComponentType<Record<string, unknown>>
  function ReactFlow(props: Record<string, unknown>) {
    const onInit = props.onInit as (i: unknown) => void
    useEffect(() => {
      onInit({ screenToFlowPosition: (p: { x: number; y: number }) => ({ x: p.x, y: p.y }) })
    }, [onInit])
    return createElement(Real, props)
  }
  return { ...actual, ReactFlow }
})

const st = () => useFluidStore.getState()
const px = (g: number) => g * 20
const pane = () => document.querySelector('.react-flow__pane') as Element
const down = (gx: number, gy: number, init: object = {}) =>
  fireEvent.pointerDown(pane(), { button: 0, clientX: px(gx), clientY: px(gy), ...init })
const move = (gx: number, gy: number, init: object = {}) =>
  fireEvent.pointerMove(pane(), { button: 0, clientX: px(gx), clientY: px(gy), ...init })
const up = (gx: number, gy: number, init: object = {}) =>
  fireEvent.pointerUp(pane(), { button: 0, clientX: px(gx), clientY: px(gy), ...init })

const boiler = (id: string, x: number, y: number): Component => ({
  id,
  type: 'boiler',
  position: { x, y },
  parameters: { supply_temp_f: 180 },
})
const junction = (id: string, x: number, y: number): Junction => ({ id, position: { x, y } })

// B1 box 8..12 × 9..11. J1 at (20,20). P1 runs (12,10) → (28,10) → (28,16): an L-shape.
// P2 is a short pipe wholly inside the small window; P3 lies far away (y = 36).
const DOC: SystemDescription = {
  ...EMPTY_DOC,
  components: [boiler('B1', 10, 10)],
  nodes: [junction('J1', 20, 20)],
  pipes: [
    {
      id: 'P1',
      a: { id: 'B1', port: 'out' },
      route: [
        { x: 12, y: 10 },
        { x: 28, y: 10 },
        { x: 28, y: 16 },
      ],
    },
    { id: 'P2', route: [{ x: 14, y: 13 }, { x: 18, y: 13 }] },
    { id: 'P3', route: [{ x: 5, y: 36 }, { x: 9, y: 36 }] },
  ],
}

describe('box kind follows the drag direction (L88)', () => {
  it('left-to-right is a window, right-to-left a crossing; a vertical drag is a window', () => {
    expect(boxKind({ x: 0, y: 0 }, { x: 5, y: 5 })).toBe('window')
    expect(boxKind({ x: 5, y: 5 }, { x: 0, y: 0 })).toBe('crossing')
    expect(boxKind({ x: 5, y: 0 }, { x: 5, y: 9 })).toBe('window')
  })
})

describe('window box: only objects completely inside', () => {
  it('selects a pipe only when every segment is inside', () => {
    // Covers P1's first segment and corner but not (28,16): P1 is not selected.
    expect(objectsInBox(DOC, { x: 0, y: 0 }, { x: 30, y: 14 })).toEqual(['B1', 'P2'])
    // Covers all of P1.
    expect(objectsInBox(DOC, { x: 0, y: 0 }, { x: 30, y: 17 })).toEqual(['B1', 'P1', 'P2'])
    // Edges count as inside.
    expect(objectsInBox(DOC, { x: 14, y: 13 }, { x: 18, y: 14 })).toEqual(['P2'])
    expect(objectsInBox(DOC, { x: 14, y: 12 }, { x: 18, y: 13 })).toEqual(['P2'])
  })
})

describe('crossing box: everything it touches', () => {
  it('selects the whole pipe when any one segment crosses it, even with every vertex outside', () => {
    // Inside the first segment of P1 (y = 10) between its vertices: no vertex in the box.
    const ids = objectsInBox(DOC, { x: 24, y: 12 }, { x: 20, y: 8 }, 'crossing')
    expect(ids).toEqual(['P1'])
    // The same box dragged left to right is a window and selects nothing.
    expect(objectsInBox(DOC, { x: 20, y: 8 }, { x: 24, y: 12 })).toEqual([])
  })

  it('selects a component whose box it overlaps, a junction inside it, and nothing far away', () => {
    expect(objectsInBox(DOC, { x: 9, y: 12 }, { x: 8, y: 9 }, 'crossing')).toEqual(['B1'])
    expect(objectsInBox(DOC, { x: 21, y: 21 }, { x: 19, y: 19 }, 'crossing')).toEqual(['J1'])
    expect(objectsInBox(DOC, { x: 40, y: 40 }, { x: 38, y: 38 }, 'crossing')).toEqual([])
  })

  it('touching an edge counts; a zero-width box selects nothing', () => {
    expect(objectsInBox(DOC, { x: 28, y: 16 }, { x: 26, y: 18 }, 'crossing')).toEqual(['P1'])
    expect(objectsInBox(DOC, { x: 20, y: 0 }, { x: 20, y: 40 }, 'crossing')).toEqual([])
  })

  it('boxSelect picks the kind from the corners', () => {
    const doc = selectViewDocOf(DOC)
    expect(boxSelect(doc, [], { x: 24, y: 8 }, { x: 20, y: 12 }, false)).toEqual(['P1'])
    expect(boxSelect(doc, [], { x: 20, y: 8 }, { x: 24, y: 12 }, false)).toEqual([])
  })
})

function selectViewDocOf(d: SystemDescription) {
  st().resetDocument(d)
  return selectViewDoc(st())
}

describe('overlay', () => {
  beforeEach(() => {
    st().resetDocument(DOC)
    st().setGesture(null)
  })

  it('a window box is solid with data-box-kind="window"', () => {
    act(() => st().setGesture({ kind: 'box', from: { x: 1, y: 1 }, to: { x: 6, y: 5 }, additive: false }))
    render(<BoxOverlay />)
    const el = screen.getByTestId('box-overlay') as HTMLElement
    expect(el.getAttribute('data-box-kind')).toBe('window')
    expect(el.style.border).toContain('solid')
  })

  it('a crossing box is dashed with data-box-kind="crossing"', () => {
    act(() => st().setGesture({ kind: 'box', from: { x: 6, y: 5 }, to: { x: 1, y: 1 }, additive: false }))
    render(<BoxOverlay />)
    const el = screen.getByTestId('box-overlay') as HTMLElement
    expect(el.getAttribute('data-box-kind')).toBe('crossing')
    expect(el.style.border).toContain('dashed')
  })

  it('the kind and style flip live when the drag crosses back over its start', () => {
    render(<BoxOverlay />)
    act(() => st().setGesture({ kind: 'box', from: { x: 6, y: 5 }, to: { x: 9, y: 8 }, additive: false }))
    expect(screen.getByTestId('box-overlay').getAttribute('data-box-kind')).toBe('window')
    act(() => st().setGesture({ kind: 'box', from: { x: 6, y: 5 }, to: { x: 2, y: 8 }, additive: false }))
    expect(screen.getByTestId('box-overlay').getAttribute('data-box-kind')).toBe('crossing')
  })
})

describe('dragging on the canvas', () => {
  beforeEach(() => {
    st().resetDocument(DOC)
    st().setView('water')
    st().setTool({ kind: 'select' })
    st().setGesture(null)
    st().setResult(null)
    render(<Canvas />)
  })

  it('right-to-left shows a dashed crossing box and selects whole pipes it touches', () => {
    down(30, 12)
    move(22, 9)
    expect(screen.getByTestId('box-overlay').getAttribute('data-box-kind')).toBe('crossing')
    up(22, 9)
    expect(st().selection).toEqual(['P1'])
    expect(st().segments).toEqual([])
    expect(screen.queryByTestId('box-overlay')).toBeNull()
  })

  it('left-to-right shows a solid window box and does not select a pipe it only touches', () => {
    down(22, 9)
    move(30, 12)
    expect(screen.getByTestId('box-overlay').getAttribute('data-box-kind')).toBe('window')
    up(30, 12)
    expect(st().selection).toEqual([])
  })

  it('Ctrl/Cmd+drag adds to the selection, for both kinds', () => {
    st().setSelection(['P3'])
    down(30, 12, { ctrlKey: true })
    move(22, 9, { ctrlKey: true })
    up(22, 9, { ctrlKey: true })
    expect(st().selection).toEqual(['P3', 'P1'])
    down(0, 0, { metaKey: true })
    move(19, 15, { metaKey: true })
    up(19, 15, { metaKey: true })
    expect(st().selection).toEqual(['P3', 'P1', 'B1', 'P2'])
  })

  it('a plain box replaces the selection', () => {
    st().setSelection(['P3'])
    down(30, 12)
    move(22, 9)
    up(22, 9)
    expect(st().selection).toEqual(['P1'])
  })
})

describe('current view only', () => {
  const AIR: SystemDescription = {
    ...DOC,
    ducts: [{ id: 'D1', route: [{ x: 14, y: 13 }, { x: 18, y: 13 }] }],
  }

  it('a box in Water never selects a duct, and in Airside never selects a pipe', () => {
    st().resetDocument(AIR)
    st().setView('water')
    expect(boxSelect(selectViewDoc(st()), [], { x: 10, y: 8 }, { x: 20, y: 14 }, false)).toEqual(['P2'])
    st().setView('airside')
    expect(boxSelect(selectViewDoc(st()), [], { x: 10, y: 8 }, { x: 20, y: 14 }, false)).toEqual(['D1'])
    expect(boxSelect(selectViewDoc(st()), [], { x: 0, y: 0 }, { x: 40, y: 40 }, false)).toEqual(['D1'])
    st().setView('water')
  })
})
