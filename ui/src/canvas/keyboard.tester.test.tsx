// Tester tests for P2-T10 (independent of the developer's keyboard.test.tsx).
// Real Canvas, real store. Each case is also exercised in a real browser (see TEST_REPORT.md).
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Component, Junction, SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'

const st = () => useFluidStore.getState()
const comp = (id: string, x: number, y: number): Component => ({
  id,
  type: 'boiler',
  position: { x, y },
  parameters: { supply_temp_f: 180 },
})
const junction = (id: string, x: number, y: number): Junction => ({ id, position: { x, y } })
const docOf = (components: Component[], nodes: Junction[]): SystemDescription => ({ ...EMPTY_DOC, components, nodes })
const json = () => JSON.stringify(st().doc)

function mountFocused() {
  render(<Canvas />)
  const canvas = screen.getByTestId('canvas')
  canvas.focus()
  return canvas
}

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().setResult(null)
  useFluidStore.setState({ clipboard: null })
})

describe('P2-T10 tester: undo/redo restore the JSON exactly across change types', () => {
  it('nudge, paste, cut, delete: undo walks back and redo walks forward, byte for byte', () => {
    st().resetDocument(docOf([comp('B1', 2, 2), comp('B2', 8, 2)], [junction('J1', -4, -4)]))
    const canvas = mountFocused()
    const states = [json()]
    st().setSelection(['B1', 'J1'])
    fireEvent.keyDown(canvas, { key: 'ArrowLeft' })
    states.push(json())
    fireEvent.keyDown(canvas, { key: 'c', ctrlKey: true })
    st().setPointer({ x: 30, y: 30 })
    fireEvent.keyDown(canvas, { key: 'v', metaKey: true })
    states.push(json())
    fireEvent.keyDown(canvas, { key: 'x', metaKey: true })
    states.push(json())
    st().setSelection(['B2', 'J1'])
    fireEvent.keyDown(canvas, { key: 'Delete' })
    states.push(json())
    for (let i = states.length - 1; i >= 1; i--) {
      fireEvent.keyDown(canvas, { key: 'z', [i % 2 ? 'ctrlKey' : 'metaKey']: true })
      expect(json()).toBe(states[i - 1])
    }
    for (let i = 1; i < states.length; i++) {
      fireEvent.keyDown(canvas, { key: 'y', [i % 2 ? 'metaKey' : 'ctrlKey']: true })
      expect(json()).toBe(states[i])
    }
  })
})

describe('P2-T10 tester: shortcut guards', () => {
  it('Ctrl+Alt and Meta+Alt combinations are ignored and not prevented', () => {
    st().resetDocument(docOf([comp('B1', 2, 2)], []))
    st().setSelection(['B1'])
    const canvas = mountFocused()
    const before = json()
    for (const mod of ['ctrlKey', 'metaKey'] as const) {
      for (const key of ['z', 'y', 'c', 'x', 'v']) {
        expect(fireEvent.keyDown(canvas, { key, altKey: true, [mod]: true })).toBe(true)
      }
    }
    expect(json()).toBe(before)
    expect(st().history.past).toHaveLength(0)
  })

  it.each(['Delete', 'Backspace', 'ArrowRight', 'ArrowUp'])('%s inside a text input does not touch the drawing and is not prevented', (key) => {
    st().resetDocument(docOf([comp('B1', 2, 2)], [junction('J1', 5, 5)]))
    st().setSelection(['B1', 'J1'])
    render(
      <div className="canvas">
        <input data-testid="field" defaultValue="abc" />
      </div>,
    )
    const field = screen.getByTestId('field')
    const before = json()
    expect(fireEvent.keyDown(field, { key })).toBe(true)
    expect(json()).toBe(before)
    expect(st().selection).toEqual(['B1', 'J1'])
  })

  it.each([
    ['z', 'ctrlKey'],
    ['z', 'metaKey'],
    ['c', 'ctrlKey'],
    ['c', 'metaKey'],
    ['x', 'ctrlKey'],
    ['v', 'metaKey'],
  ] as const)('%s with %s inside a textarea keeps the native behaviour (not prevented, no app action)', (key, mod) => {
    st().resetDocument(docOf([comp('B1', 2, 2)], []))
    st().setSelection(['B1'])
    st().moveSelection({ x: 1, y: 0 })
    render(<textarea data-testid="ta" defaultValue="text" />)
    const before = json()
    expect(fireEvent.keyDown(screen.getByTestId('ta'), { key, [mod]: true })).toBe(true)
    expect(json()).toBe(before)
    expect(useFluidStore.getState().clipboard).toBeNull()
  })
})

describe('P2-T10 tester: Esc order and selection', () => {
  it('Esc clears the selection only when no gesture, pipe tool or placement is active', () => {
    st().resetDocument(docOf([comp('B1', 2, 2)], []))
    st().setSelection(['B1'])
    const canvas = mountFocused()
    st().setTool({ kind: 'place', object: 'junction' })
    fireEvent.keyDown(canvas, { key: 'Escape' })
    expect(st().tool.kind).toBe('select')
    expect(st().selection).toEqual(['B1'])
    fireEvent.keyDown(canvas, { key: 'Escape' })
    expect(st().selection).toEqual([])
  })

  it('arrow nudge of a mixed selection spanning the origin keeps every coordinate an integer after 100 presses', () => {
    st().resetDocument(docOf([comp('B1', -1, -1)], [junction('J1', 0, 0), junction('J2', 1, -1)]))
    st().setSelection(['B1', 'J1', 'J2'])
    const canvas = mountFocused()
    const keys = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft']
    for (let i = 0; i < 100; i++) fireEvent.keyDown(canvas, { key: keys[i % keys.length] })
    for (const o of [...st().doc.components, ...st().doc.nodes]) {
      expect(Number.isInteger(o.position.x)).toBe(true)
      expect(Number.isInteger(o.position.y)).toBe(true)
    }
    // 100 presses of the pattern L,U,R,D,L ×20 = net 20 left
    expect(st().doc.nodes[0].position).toEqual({ x: -20, y: 0 })
  })
})
