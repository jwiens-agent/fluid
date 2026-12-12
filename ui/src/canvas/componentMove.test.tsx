// V2.1.1-T9 components move alone; connections are geometric (R30), on the real Canvas via pointer and key events.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import { portAnchor } from '../model/geometry'
import type { CoilComponent, Component, Junction, SystemDescription } from '../model/schema'
import { CalculateButton } from '../results/CalculateButton'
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
  st().setView('water')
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

  it('moving a connector onto a pipe end connects it, and the next Calculate request carries the reference', async () => {
    drag('B1', [10, 10], [10, 14])
    expect(pipe('P1').a).toBeUndefined()
    drag('B1', [10, 14], [10, 10])
    expect(pipe('P1').a).toEqual({ id: 'B1', port: 'out' })
    // Press Calculate with the API mocked, and read the body that was posted.
    const result = { version: 3, status: 'ok', results: {}, errors: [], warnings: [] }
    const fetchMock = vi.fn(async () => ({ status: 200, json: async () => result }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<CalculateButton />)
      fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { method: string; body: string }]
      expect([url, init.method]).toEqual(['/api/v1/calculate', 'POST'])
      const posted = (JSON.parse(init.body) as SystemDescription).pipes.find((p) => p.id === 'P1')!
      expect(posted.a).toEqual({ id: 'B1', port: 'out' })
      expect(posted.b).toEqual({ id: 'C1', port: 'in' })
    } finally {
      vi.unstubAllGlobals()
    }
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

  it('coil in the Water view: the route stays, the coil end opens, no notice', () => {
    act(() => st().setConnectorLayout(['C1'], { sides: 'top-bottom' }))
    expect(pipe('P1').route).toEqual(DOC.pipes[0].route)
    expect(pipe('P1').b).toBeUndefined()
    expect(st().notice).toBeNull()
  })

  it('Air side coil in the Airside view: the duct keeps its route and its coil end opens (AC2)', () => {
    const c: CoilComponent = {
      id: 'C2',
      type: 'coil',
      position: P(40, 10),
      airside: { position: P(40, 30) },
      parameters: { coil_type: 'air_side', mode: 'heating', leaving_air_temp_f: 100, nominal: { capacity_btu_hr: 60000, water_gpm: 12, air_cfm: 2500, entering_water_temp_f: 180, entering_air_temp_f: 60 }, configuration: 'counter_flow', r_nominal: 0.6666666666666666, n_w: 0.85, n_a: 0.8 },
    }
    const room = { id: 'R1', position: P(70, 30), parameters: { mode: 'cooling' as const, load_btu_hr: 12000, setpoint_f: 75 } }
    const b = boiler('B2', 10, 10)
    const air: SystemDescription = {
      ...EMPTY_DOC,
      components: [b, c],
      rooms: [room],
      pipes: [{ id: 'W1', a: { id: 'B2', port: 'out' }, b: { id: 'C2', port: 'in' }, route: [portAnchor(b, 'out'), portAnchor(c, 'in')].flatMap((p, i, a) => (i === 0 && p.y !== a[1].y ? [p, P(p.x, a[1].y)] : [p])) }],
      ducts: [{ id: 'D1', a: { id: 'C2', port: 'out' }, b: { id: 'R1', port: 'in' }, route: [portAnchor({ position: c.airside.position }, 'out'), portAnchor(room, 'in')] }],
    }
    st().resetDocument(air)
    st().setView('airside')
    expect(parseDrawing(JSON.parse(JSON.stringify(air))).ok).toBe(true)
    const duct = () => st().doc.ducts!.find((d) => d.id === 'D1')!
    expect(duct().a).toEqual({ id: 'C2', port: 'out' })
    const waterPipes = st().doc.pipes
    act(() => st().setConnectorLayout(['C2'], { sides: 'top-bottom' }))
    expect(past()).toBe(1)
    expect(st().doc.components.find((x) => x.id === 'C2')).not.toEqual(air.components[1]) // the layout did change
    expect(duct().route).toEqual(air.ducts![0].route)
    expect(duct().a).toBeUndefined()
    expect(duct().b).toEqual({ id: 'R1', port: 'in' })
    expect(st().doc.pipes).toEqual(waterPipes) // water pipes untouched
    expect(st().notice).toBeNull()
    act(() => st().undo())
    expect(st().doc).toEqual(air)
    expect(duct().a).toEqual({ id: 'C2', port: 'out' })
  })
})

describe('step 7 of the owner guide, walked', () => {
  it('boiler + coil + one pipe piece selected and dragged: all three move, the pipe ends stay put and open; one undo restores', () => {
    const route = pipe('P1').route
    // Click the boiler, Ctrl+click the coil, Ctrl+click the pipe piece (a segment), then drag the group down.
    fireEvent.pointerDown(node('B1'), { button: 0, clientX: px(10), clientY: px(10) })
    fireEvent.pointerUp(node('B1'), { button: 0, clientX: px(10), clientY: px(10) })
    fireEvent.pointerDown(node('C1'), { button: 0, ctrlKey: true, clientX: px(30), clientY: px(10) })
    fireEvent.pointerUp(node('C1'), { button: 0, ctrlKey: true, clientX: px(30), clientY: px(10) })
    st().addSegment({ pipeId: 'P1', index: 0 })
    expect(st().selection).toEqual(['B1', 'C1'])
    expect(st().segments).toEqual([{ pipeId: 'P1', index: 0 }])
    fireEvent.pointerDown(node('B1'), { button: 0, clientX: px(10), clientY: px(10) })
    fireEvent.pointerMove(node('B1'), { button: 0, clientX: px(10), clientY: px(13) })
    fireEvent.pointerUp(node('B1'), { button: 0, clientX: px(10), clientY: px(13) })
    expect(past()).toBe(1)
    expect(st().doc.components.map((c) => c.position)).toEqual([P(10, 13), P(30, 13)])
    // the pipe piece moved with the group, but its ends stay on the old connector spots with jogs
    const p = pipe('P1')
    expect(p.route[0]).toEqual(P(12, 10))
    expect(p.route[p.route.length - 1]).toEqual(P(28, 10))
    expect(p.route.length).toBeGreaterThan(2)
    expect(p.route).not.toEqual(route)
    expect(p.a).toBeUndefined()
    expect(p.b).toBeUndefined()
    act(() => st().undo())
    expect(st().doc).toEqual(DOC)
    expect(pipe('P1').a).toEqual({ id: 'B1', port: 'out' })
    expect(pipe('P1').b).toEqual({ id: 'C1', port: 'in' })
  })
})
