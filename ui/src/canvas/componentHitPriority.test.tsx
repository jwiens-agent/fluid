// Component click priority: a press inside a component's box selects the
// component even when a pipe segment is drawn over it (the AC5 parallel-coils
// example). Pipes outside boxes and the pipe tool are unchanged.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import type { SystemDescription } from '../model/schema'
import { useFluidStore } from '../store'
import { Canvas } from './Canvas'

// jsdom never measures nodes, so React Flow never calls `onInit`: hand the Canvas a 1:1 viewport.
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
const parsed = parseDrawing(
  JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/ac5-parallel-coils.json`, 'utf8')),
)
if ('message' in parsed) throw new Error(parsed.message)
const DOC: SystemDescription = parsed.doc

const px = (g: number) => g * 20
const node = (id: string) => screen.getByTestId(`node-${id}`)
const hit = (pipe: string, seg: number) =>
  document.querySelector(`[data-pipe-id="${pipe}"][data-segment="${seg}"]`) as Element
const down = (el: Element, gx: number, gy: number, init: object = {}) =>
  fireEvent.pointerDown(el, { button: 0, clientX: px(gx), clientY: px(gy), ...init })
const move = (el: Element, gx: number, gy: number) =>
  fireEvent.pointerMove(el, { button: 0, clientX: px(gx), clientY: px(gy) })
const up = (el: Element, gx: number, gy: number, init: object = {}) =>
  fireEvent.pointerUp(el, { button: 0, clientX: px(gx), clientY: px(gy), ...init })

beforeEach(() => {
  // Component boxes measure 80×40 around their grid centre (x−2, y−1 top-left).
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const id = (this as HTMLElement).dataset?.nodeId
    const c = this.classList?.contains('component-node') ? DOC.components.find((k) => k.id === id) : undefined
    const [left, top, w, h] = c ? [px(c.position.x - 2), px(c.position.y - 1), 80, 40] : [0, 0, 0, 0]
    return { left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON: () => ({}) }
  })
  st().resetDocument(DOC)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setResult(null)
  render(<Canvas />)
})
afterEach(() => vi.restoreAllMocks())

// A pipe segment passes through each box: P8 (B1), P5 (C1), P6 (C2), P7 (C3).
const CASES: [string, string][] = [
  ['B1', 'P8'],
  ['C1', 'P5'],
  ['C2', 'P6'],
  ['C3', 'P7'],
]

describe('a press in the middle of a component box', () => {
  it.each(CASES)('selects %s, not pipe %s lying over it', (id, pipe) => {
    const comp = DOC.components.find((c) => c.id === id)!
    const seg = hit(pipe, 0)
    expect(seg).toBeTruthy()
    down(seg, comp.position.x, comp.position.y)
    up(seg, comp.position.x, comp.position.y)
    expect(st().selection).toEqual([id])
    expect(st().segments).toEqual([])
  })

  it('Ctrl-click toggles the component into the selection, leaving the pipe alone', () => {
    st().setSelection(['B1'])
    const seg = hit('P5', 0)
    down(seg, 22, 11, { ctrlKey: true })
    up(seg, 22, 11, { ctrlKey: true })
    expect(st().selection).toEqual(['B1', 'C1'])
    expect(st().segments).toEqual([])
  })

  it('a drag moves the component, not the pipe segment', () => {
    const seg = hit('P5', 0)
    down(seg, 22, 11)
    move(seg, 22, 13)
    up(seg, 22, 13)
    expect(st().selection).toContain('C1')
    expect(st().doc.components.find((c) => c.id === 'C1')!.position).toEqual({ x: 22, y: 13 })
    expect(st().doc.nodes.find((n) => n.id === 'J1')!.position).toEqual({ x: 13, y: 10 })
  })

  it('a drag of a selection containing the component moves the whole selection', () => {
    st().setSelection(['C1', 'C2'])
    const seg = hit('P5', 0)
    down(seg, 22, 11)
    move(seg, 24, 11)
    up(seg, 24, 11)
    const pos = (id: string) => st().doc.components.find((c) => c.id === id)!.position
    expect(pos('C1')).toEqual({ x: 24, y: 11 })
    expect(pos('C2')).toEqual({ x: 24, y: 15 })
  })
})

describe('everything else is unchanged', () => {
  it('a press on a pipe outside any box still selects the pipe segment', () => {
    // P5's vertical run at x = 18 is outside every box (C1 spans x 20..24).
    const seg = hit('P5', 1)
    down(seg, 18, 13)
    up(seg, 18, 13)
    expect(st().segments).toEqual([{ pipeId: 'P5', index: 1 }])
    expect(st().selection).toEqual([])
  })

  it('a plain click on a node still selects it', () => {
    down(node('C2'), 22, 15)
    up(node('C2'), 22, 15)
    expect(st().selection).toEqual(['C2'])
  })

  it('with the pipe tool, a press on a port still starts a pipe', () => {
    // Free C1's out port (24, 11) by removing P5; a pipe press there starts a draft.
    act(() => st().resetDocument({ ...DOC, pipes: DOC.pipes.filter((p) => p.id !== 'P5') }))
    st().setTool({ kind: 'pipe', draft: null })
    down(node('C1'), 24, 11)
    up(node('C1'), 24, 11)
    const tool = st().tool
    expect(tool.kind).toBe('pipe')
    expect(tool.kind === 'pipe' && tool.draft).not.toBeNull()
    expect(st().selection).toEqual([])
  })

  it('box selection from the pane still works', () => {
    const pane = document.querySelector('.react-flow__pane') as Element
    down(pane, 0, 0)
    move(pane, 40, 40)
    up(pane, 40, 40)
    expect(st().selection).toEqual(expect.arrayContaining(['B1', 'C1', 'C2', 'C3']))
  })
})
