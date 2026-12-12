// V2.1.1-T9 components move alone; connections are geometric (R30), on the real Canvas via pointer and key events.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component, Junction, SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'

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
const px = (g: number) => g * 20 * view.zoom
const node = (id: string) => screen.getByTestId(`node-${id}`)
const P = (x: number, y: number) => ({ x, y })

const boiler = (id: string, x: number, y: number): Component => ({ id, type: 'boiler', position: P(x, y), parameters: { supply_temp_f: 180 } })
const coil = (id: string, x: number, y: number): Component => ({
  id,
  type: 'coil',
  position: P(x, y),
  airside: { position: P(x, y) },
  parameters: { coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: 'heating' },
})
const junction = (id: string, x: number, y: number): Junction => ({ id, position: P(x, y) })

// B1 (10,10) out (12,10) --P1-- in (28,10) C1 (30,10);  J1 (20,20) with the open pipe P2 (20,20)-(20,26)-(24,26).
const DOC: SystemDescription = {
  ...EMPTY_DOC,
  components: [boiler('B1', 10, 10), coil('C1', 30, 10)],
  nodes: [junction('J1', 20, 20)],
  pipes: [
    { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [P(12, 10), P(28, 10)] },
    { id: 'P2', a: { id: 'J1' }, route: [P(20, 20), P(20, 26), P(24, 26)] },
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

const drag = (id: string, from: [number, number], to: [number, number]) => {
  st().setSelection([id])
  fireEvent.pointerDown(node(id), { button: 0, clientX: px(from[0]), clientY: px(from[1]) })
  fireEvent.pointerMove(node(id), { button: 0, clientX: px(to[0]), clientY: px(to[1]) })
  fireEvent.pointerUp(node(id), { button: 0, clientX: px(to[0]), clientY: px(to[1]) })
}
const pipe = (id: string) => st().doc.pipes.find((p) => p.id === id)!
const past = () => st().history.past.length

describe('V2.1.1-11: a dragged component leaves its pipes behind', () => {
  it('drag: the pipe keeps its route, the end it left is open, one undo step', () => {
    const route = pipe('P1').route
    drag('B1', [10, 10], [10, 14])
    expect(past()).toBe(1)
    expect(st().doc.components[0].position).toEqual(P(10, 14))
    expect(pipe('P1').route).toEqual(route)
    expect(pipe('P1').a).toBeUndefined()
    expect(pipe('P1').b).toEqual({ id: 'C1', port: 'in' })
    st().undo()
    expect(st().doc).toEqual(DOC)
  })

  it('nudge with the arrow keys: same rule, one undo step per press', () => {
    st().setSelection(['B1'])
    const canvas = screen.getByTestId('canvas')
    canvas.focus()
    fireEvent.keyDown(canvas, { key: 'ArrowDown' })
    expect(past()).toBe(1)
    expect(pipe('P1').route).toEqual(DOC.pipes[0].route)
    expect(pipe('P1').a).toBeUndefined()
    fireEvent.keyDown(canvas, { key: 'ArrowUp' })
    expect(past()).toBe(2) // back on the end: connected again
    expect(pipe('P1').a).toEqual({ id: 'B1', port: 'out' })
  })

  it('moving a connector onto a pipe end connects it, and the next Calculate request carries the reference', () => {
    drag('B1', [10, 10], [10, 14])
    expect(pipe('P1').a).toBeUndefined()
    drag('B1', [10, 14], [10, 10])
    expect(pipe('P1').a).toEqual({ id: 'B1', port: 'out' })
    const sent = JSON.parse(JSON.stringify(st().doc)) as SystemDescription // what calculate() posts
    expect(sent.pipes.find((p) => p.id === 'P1')!.a).toEqual({ id: 'B1', port: 'out' })
  })

  it('a junction drag carries its pipe (R30.3)', () => {
    drag('J1', [20, 20], [22, 20])
    expect(st().doc.nodes[0].position).toEqual(P(22, 20))
    expect(pipe('P2').a).toEqual({ id: 'J1' })
    expect(pipe('P2').route[0]).toEqual(P(22, 20))
    expect(past()).toBe(1)
  })

  it('the pipe of a component dragged together with that pipe travels with it and stays connected', () => {
    st().setSelection(['B1', 'P1', 'C1'])
    fireEvent.pointerDown(node('B1'), { button: 0, clientX: px(10), clientY: px(10) })
    fireEvent.pointerMove(node('B1'), { button: 0, clientX: px(10), clientY: px(13) })
    fireEvent.pointerUp(node('B1'), { button: 0, clientX: px(10), clientY: px(13) })
    expect(pipe('P1').route).toEqual([P(12, 13), P(28, 13)])
    expect(pipe('P1').a).toEqual({ id: 'B1', port: 'out' })
    expect(pipe('P1').b).toEqual({ id: 'C1', port: 'in' })
  })
})

describe('layout change from the Inspector model action never removes a section', () => {
  it('boiler: every route stays, open end, no notice, one undo step', () => {
    const routes = st().doc.pipes.map((p) => p.route)
    act(() => st().setConnectorLayout(['B1'], { sides: 'top-bottom' }))
    expect(past()).toBe(1)
    expect(st().doc.pipes.map((p) => p.route)).toEqual(routes)
    expect(pipe('P1').a).toBeUndefined()
    expect(st().notice).toBeNull()
  })

  it('coil (Water view) and coil air side (Airside view)', () => {
    act(() => st().setConnectorLayout(['C1'], { sides: 'top-bottom' }))
    expect(pipe('P1').route).toEqual(DOC.pipes[0].route)
    expect(pipe('P1').b).toBeUndefined()
    expect(st().notice).toBeNull()
  })
})
