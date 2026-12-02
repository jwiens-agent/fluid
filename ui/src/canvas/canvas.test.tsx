// P2-T9 canvas tests: viewport-only React Flow, node px from grid, one SVG
// path per pipe, colours, click selection through the dispatcher, palette,
// notice, keyboard guard.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { useTheme } from '../theme/theme'
import { Canvas } from './Canvas'
import { CLICK_SLOP_PX, hitFromTarget, installKeyboard, isEditableTarget } from './gestures'
import { NOTICE_MS } from './Notice'
import { toFlowNodes } from './nodes'
import { Palette } from './Palette'
import { labelPoint, routePath } from './PipeLayer'
import { freeGridPoint } from './viewport'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const load = (name: string): SystemDescription => {
  const r = parseDrawing(read(`v2/valid/${name}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const BENT = load('ac5-bent')
const AC5_RESULT = read<CalculationResult>('v2/results/ac5.result.json')
const st = () => useFluidStore.getState()

function mount() {
  return render(
    <>
      <Palette />
      <Canvas />
    </>,
  )
}

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().showNotice(null)
})
afterEach(() => {
  vi.useRealTimers()
})

const wrapper = (id: string) => screen.getByTestId(`node-${id}`).closest('.react-flow__node') as HTMLElement
const pipePath = (id: string) => screen.getByTestId(`pipe-${id}`).querySelector('path.pipe-path') as SVGPathElement

describe('node adapter (grid → flow px)', () => {
  it('places a component by its centre: top-left ((x−2)·20, (y−1)·20), 80×40', () => {
    const nodes = toFlowNodes(BENT, [])
    const c1 = nodes.find((n) => n.id === 'C1')!
    expect(c1.position).toEqual({ x: 400, y: 200 }) // C1 at (22, 11)
    expect([c1.width, c1.height]).toEqual([80, 40])
  })

  it('places a junction by its point: top-left (x·20−10, y·20−10), 20×20, no origin', () => {
    const nodes = toFlowNodes(BENT, [])
    const j1 = nodes.find((n) => n.id === 'J1')!
    expect(j1.position).toEqual({ x: 250, y: 190 }) // J1 at (13, 10)
    expect([j1.width, j1.height]).toEqual([20, 20])
    for (const n of nodes) expect(n).not.toHaveProperty('origin')
  })

  it('negative coordinates and selection flags', () => {
    const doc: SystemDescription = {
      ...EMPTY_DOC,
      components: [{ id: 'B1', type: 'boiler', position: { x: -5, y: -3 }, parameters: { supply_temp_f: 180 } }],
    }
    const [n] = toFlowNodes(doc, ['B1'])
    expect(n.position).toEqual({ x: -140, y: -80 })
    expect(n.data.selected).toBe(true)
  })
})

describe('rendering a v2 document', () => {
  beforeEach(() => st().resetDocument(BENT))

  it('renders every component and junction at the right px', () => {
    mount()
    expect(document.querySelectorAll('.react-flow__node')).toHaveLength(BENT.components.length + BENT.nodes.length)
    expect(wrapper('B1').style.transform).toBe('translate(100px,200px)') // B1 at (7, 11)
    expect(wrapper('C3').style.transform).toBe('translate(400px,360px)') // C3 at (22, 19)
    expect(wrapper('J2').style.transform).toBe('translate(250px,390px)') // J2 at (13, 20)
  })

  it('renders one SVG path per pipe through the route points', async () => {
    mount()
    expect(await screen.findByTestId('pipe-layer')).toBeInTheDocument()
    expect(document.querySelectorAll('path.pipe-path')).toHaveLength(BENT.pipes.length)
    for (const p of BENT.pipes) {
      const d = pipePath(p.id).getAttribute('d')!
      expect(d).toBe(routePath(p.route))
      expect(d.match(/[ML]/g)).toHaveLength(p.route.length)
      expect(d.startsWith(`M${p.route[0].x * 20} ${p.route[0].y * 20}`)).toBe(true)
    }
    // at least one bent pipe (more than two points)
    expect(BENT.pipes.some((p) => p.route.length > 2)).toBe(true)
  })

  it('applies a pipe colour and falls back to the theme default', async () => {
    mount()
    await screen.findByTestId('pipe-layer')
    for (const p of BENT.pipes) {
      expect(pipePath(p.id).style.stroke).toBe(p.color ?? 'var(--pipe-default)')
    }
    expect(BENT.pipes.some((p) => p.color === undefined)).toBe(true)
    expect(BENT.pipes.some((p) => p.color !== undefined)).toBe(true)
  })

  it('applies a component colour to its outline and type label (not the fill)', () => {
    mount()
    const b1 = screen.getByTestId('node-B1')
    expect(b1).toHaveClass('colored')
    expect(b1.style.getPropertyValue('--component-color')).toBe('#e5484d')
    const plain: SystemDescription = { ...BENT, components: BENT.components.map((c) => ({ ...c, color: undefined })) }
    act(() => st().resetDocument(plain))
    expect(screen.getByTestId('node-B1')).not.toHaveClass('colored')
  })

  it('shows the component name, or its id when it has none', () => {
    mount()
    expect(within(screen.getByTestId('node-C1')).getByText('Coil 1')).toBeInTheDocument()
    act(() => void st().rename('C1', ''))
    expect(within(screen.getByTestId('node-C1')).getByText('C1')).toBeInTheDocument()
  })

  it('draws a selected pipe with a halo and selected nodes with the selected class', async () => {
    mount()
    await screen.findByTestId('pipe-layer')
    expect(document.querySelectorAll('.pipe-halo')).toHaveLength(0)
    act(() => st().setSelection(['P1', 'C1']))
    expect(screen.getByTestId('pipe-P1').querySelectorAll('.pipe-halo, .pipe-halo-outer')).toHaveLength(2)
    expect(screen.getByTestId('node-C1')).toHaveClass('selected')
    expect(screen.getByTestId('node-C2')).not.toHaveClass('selected')
  })

  it('draws the moved document while a move gesture runs, without changing doc', async () => {
    mount()
    await screen.findByTestId('pipe-layer')
    const before = st().doc
    act(() => {
      st().setSelection(['C1'])
      st().setGesture({ kind: 'move', delta: { x: 2, y: 0 } })
    })
    expect(wrapper('C1').style.transform).toBe('translate(440px,200px)')
    expect(st().doc).toBe(before)
    act(() => st().setGesture(null))
    expect(wrapper('C1').style.transform).toBe('translate(400px,200px)')
  })

  it('deleting through the store removes the node and its pipes from the canvas', async () => {
    mount()
    await screen.findByTestId('pipe-layer')
    act(() => {
      st().setSelection(['C1'])
      st().deleteSelection()
    })
    expect(screen.queryByTestId('node-C1')).not.toBeInTheDocument()
    expect(document.querySelectorAll('path.pipe-path').length).toBeLessThan(BENT.pipes.length)
  })
})

describe('React Flow is viewport-only (E10)', () => {
  beforeEach(() => st().resetDocument(BENT))

  it('has no handles, no edges, and nodes are not draggable, selectable or connectable', () => {
    mount()
    expect(document.querySelectorAll('.react-flow__handle')).toHaveLength(0)
    expect(document.querySelectorAll('.react-flow__edge')).toHaveLength(0)
    for (const n of Array.from(document.querySelectorAll('.react-flow__node'))) {
      expect(n).not.toHaveClass('draggable')
      expect(n).not.toHaveClass('selectable')
      expect(n).not.toHaveClass('connectable')
      expect(n).not.toHaveAttribute('tabindex', '0')
    }
  })

  it('draws the 20 px line background', () => {
    mount()
    expect(document.querySelector('.react-flow__background')).toBeInTheDocument()
    expect(document.querySelector('.react-flow__background pattern')).toBeInTheDocument()
  })

  it('does not select, drag or delete by itself', async () => {
    const user = userEvent.setup()
    mount()
    const before = st().doc
    const node = screen.getByTestId('node-C1')
    // React Flow's own click-select / delete / keyboard-move paths do nothing to our store.
    await user.click(screen.getByTestId('canvas'))
    await user.keyboard('{Delete}{ArrowRight}{Backspace}')
    fireEvent.mouseDown(node)
    fireEvent.mouseMove(node, { clientX: 100, clientY: 100 })
    fireEvent.mouseUp(node)
    expect(st().doc).toBe(before)
    expect(st().history.past).toHaveLength(0)
  })

  it('follows the theme: colorMode is the resolved theme', () => {
    act(() => useTheme.getState().setPreference('dark'))
    mount()
    expect(document.querySelector('.react-flow')).toHaveClass('dark')
    act(() => useTheme.getState().setPreference('light'))
    expect(document.querySelector('.react-flow')).toHaveClass('light')
    act(() => useTheme.getState().setPreference('system'))
  })

  it('the canvas container takes focus on pointerdown', () => {
    mount()
    const canvas = screen.getByTestId('canvas')
    expect(canvas).toHaveAttribute('tabindex', '0')
    fireEvent.pointerDown(screen.getByTestId('node-C1'), { button: 0 })
    expect(document.activeElement).toBe(canvas)
  })
})

describe('click selection through the dispatcher', () => {
  beforeEach(() => st().resetDocument(BENT))
  const down = (el: Element, init: Record<string, unknown> = {}) =>
    fireEvent.pointerDown(el, { button: 0, ...init })

  it('plain click selects only the object', () => {
    mount()
    down(screen.getByTestId('node-C1'))
    expect(st().selection).toEqual(['C1'])
    down(screen.getByTestId('node-J1'))
    expect(st().selection).toEqual(['J1'])
  })

  it('Ctrl/Cmd+click adds and Shift+click removes', () => {
    mount()
    down(screen.getByTestId('node-C1'))
    down(screen.getByTestId('node-C2'), { ctrlKey: true })
    down(screen.getByTestId('node-B1'), { metaKey: true })
    expect(st().selection).toEqual(['C1', 'C2', 'B1'])
    down(screen.getByTestId('node-C2'), { shiftKey: true })
    expect(st().selection).toEqual(['C1', 'B1'])
  })

  it('a click is not a history entry and keeps the result', () => {
    st().setResult(AC5_RESULT)
    mount()
    down(screen.getByTestId('node-C1'))
    expect(st().history.past).toHaveLength(0)
    expect(st().result).toBe(AC5_RESULT)
  })

  it('a pipe segment click selects the pipe and the segment; modifiers add and remove the pipe', async () => {
    mount()
    await screen.findByTestId('pipe-layer')
    const hit = (pipe: string, i: number) =>
      document.querySelector(`.pipe-hit[data-pipe-id="${pipe}"][data-segment="${i}"]`) as Element
    expect(hit('P1', 0)).not.toBeNull()
    down(hit('P1', 1))
    expect(st().selection).toEqual(['P1'])
    expect(st().activeSegment).toEqual({ pipeId: 'P1', index: 1 })
    down(screen.getByTestId('node-C1'), { ctrlKey: true })
    expect(st().selection).toEqual(['P1', 'C1'])
    down(hit('P1', 0), { shiftKey: true })
    expect(st().selection).toEqual(['C1'])
    expect(st().activeSegment).toBeNull()
  })

  it('every segment of every pipe has a hit path', async () => {
    mount()
    await screen.findByTestId('pipe-layer')
    const total = BENT.pipes.reduce((n, p) => n + p.route.length - 1, 0)
    expect(document.querySelectorAll('.pipe-hit')).toHaveLength(total)
  })

  it('a click on empty canvas (moved < 4 px) clears the selection', () => {
    st().setSelection(['C1', 'C2'])
    mount()
    const pane = document.querySelector('.react-flow__pane') as Element
    down(pane, { clientX: 10, clientY: 10 })
    fireEvent.pointerUp(pane, { button: 0, clientX: 10 + CLICK_SLOP_PX - 1, clientY: 10 })
    expect(st().selection).toEqual([])
  })

  it('a drag on empty canvas (moved ≥ 4 px) does not clear the selection', () => {
    st().setSelection(['C1'])
    mount()
    const pane = document.querySelector('.react-flow__pane') as Element
    down(pane, { clientX: 10, clientY: 10 })
    fireEvent.pointerUp(pane, { button: 0, clientX: 10 + CLICK_SLOP_PX, clientY: 10 })
    expect(st().selection).toEqual(['C1'])
  })

  it('the middle button does not select (it pans)', () => {
    st().setSelection(['C1'])
    mount()
    fireEvent.pointerDown(screen.getByTestId('node-C2'), { button: 1 })
    fireEvent.pointerUp(document.querySelector('.react-flow__pane') as Element, { button: 1 })
    expect(st().selection).toEqual(['C1'])
  })

  it('other tools do not run the default select behaviour (stubs do nothing)', () => {
    st().setTool({ kind: 'pipe', draft: null })
    mount()
    down(screen.getByTestId('node-C1'))
    expect(st().selection).toEqual([])
    st().setTool({ kind: 'place', object: 'coil' })
    down(screen.getByTestId('node-C1'))
    expect(st().selection).toEqual([])
  })
})

describe('pointer tracking', () => {
  it('stores the pointer grid point over the canvas and clears it on leave', () => {
    mount()
    const canvas = screen.getByTestId('canvas')
    fireEvent.pointerMove(canvas, { clientX: 0, clientY: 0 })
    expect(st().pointer).not.toBeNull()
    expect(Number.isInteger(st().pointer!.x)).toBe(true)
    fireEvent.pointerLeave(canvas)
    expect(st().pointer).toBeNull()
  })
})

describe('hit testing and the keyboard guard', () => {
  it('hitFromTarget finds nodes, segments and the pane', () => {
    document.body.innerHTML =
      '<div data-node-id="C1"><span id="a"></span></div><svg><path id="s" data-pipe-id="P2" data-segment="3"/></svg><div id="p"></div>'
    expect(hitFromTarget(document.getElementById('a'))).toEqual({ kind: 'node', id: 'C1' })
    expect(hitFromTarget(document.getElementById('s'))).toEqual({ kind: 'segment', pipeId: 'P2', index: 3 })
    expect(hitFromTarget(document.getElementById('p'))).toEqual({ kind: 'pane' })
    expect(hitFromTarget(null)).toEqual({ kind: 'pane' })
    document.body.innerHTML = ''
  })

  it('isEditableTarget covers input, textarea, select and contenteditable', () => {
    document.body.innerHTML =
      '<input id="i"><textarea id="t"></textarea><select id="s"></select><div contenteditable="true"><b id="c"></b></div><button id="b"></button>'
    for (const id of ['i', 't', 's', 'c']) expect(isEditableTarget(document.getElementById(id))).toBe(true)
    expect(isEditableTarget(document.getElementById('b'))).toBe(false)
    expect(isEditableTarget(window)).toBe(false)
    document.body.innerHTML = ''
  })

  it('installKeyboard passes keydown to the handler except from text fields, and cleans up', () => {
    const handler = vi.fn(() => true)
    const off = installKeyboard(handler)
    document.body.innerHTML = '<input id="i"><button id="b"></button>'
    fireEvent.keyDown(document.getElementById('b')!, { key: 'a' })
    expect(handler).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document.getElementById('i')!, { key: 'a' })
    expect(handler).toHaveBeenCalledTimes(1)
    off()
    fireEvent.keyDown(document.getElementById('b')!, { key: 'a' })
    expect(handler).toHaveBeenCalledTimes(1)
    document.body.innerHTML = ''
  })

  it('the stub keyboard handler does nothing: no arrow moves, no delete', async () => {
    st().resetDocument(BENT)
    st().setSelection(['C1'])
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByTestId('canvas'))
    await user.keyboard('{ArrowRight}{Delete}')
    expect(st().doc).toBe(BENT)
  })
})

describe('palette', () => {
  it.each([
    ['Boiler', 'boiler'],
    ['Chiller', 'chiller'],
    ['Coil', 'coil'],
    ['Junction', 'junction'],
  ])('clicking %s adds a %s through addObject at integer grid coordinates', async (label, type) => {
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByRole('button', { name: label }))
    const objs = type === 'junction' ? st().doc.nodes : st().doc.components
    expect(objs).toHaveLength(1)
    if (type !== 'junction') expect((objs[0] as unknown as { type: string }).type).toBe(type)
    expect(Number.isInteger(objs[0].position.x) && Number.isInteger(objs[0].position.y)).toBe(true)
    expect(Object.is(objs[0].position.x, -0)).toBe(false)
    expect(st().selection).toEqual([objs[0].id])
    expect(st().history.past).toHaveLength(1)
    expect(screen.getByTestId(`node-${objs[0].id}`)).toBeInTheDocument()
  })

  it('a second click does not stack on the first object', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByRole('button', { name: 'Boiler' }))
    await user.click(screen.getByRole('button', { name: 'Boiler' }))
    const [a, b] = st().doc.components
    expect(a.position).not.toEqual(b.position)
  })

  it('freeGridPoint rounds and nudges past taken points', () => {
    expect(freeGridPoint({ x: 1.4, y: 2.6 }, [])).toEqual({ x: 1, y: 3 })
    expect(freeGridPoint({ x: 1, y: 1 }, [{ x: 1, y: 1 }])).toEqual({ x: 2, y: 2 })
    expect(Object.is(freeGridPoint({ x: -0.2, y: 0 }, []).x, -0)).toBe(false)
  })
})

describe('result labels', () => {
  it('after Calculate each pipe carries a label at its longest segment; none without a result', async () => {
    st().resetDocument(load('ac5-parallel-coils'))
    mount()
    await screen.findByTestId('pipe-layer')
    expect(document.querySelectorAll('.pipe-label')).toHaveLength(0)
    act(() => st().setResult(AC5_RESULT))
    const labels = document.querySelectorAll('.pipe-label')
    expect(labels).toHaveLength(st().doc.pipes.length)
    expect(labels[0].textContent).toMatch(/^[\d,]+ lb\/hr · \d[\d,]*\.\d\d GPM · \d+\.\d F$/)
  })

  it('labelPoint is the midpoint of the longest segment', () => {
    expect(labelPoint([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 10 }])).toEqual({ x: 40, y: 100 })
    expect(labelPoint([{ x: 0, y: 0 }, { x: 4, y: 0 }])).toEqual({ x: 40, y: 0 })
  })
})

describe('notice', () => {
  it('shows the store notice and clears it after 4 s', () => {
    vi.useFakeTimers()
    mount()
    expect(screen.queryByTestId('canvas-notice')).not.toBeInTheDocument()
    act(() => st().showNotice('Connector C1 in already has a pipe'))
    expect(screen.getByTestId('canvas-notice')).toHaveTextContent('Connector C1 in already has a pipe')
    act(() => void vi.advanceTimersByTime(NOTICE_MS - 1))
    expect(screen.getByTestId('canvas-notice')).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.queryByTestId('canvas-notice')).not.toBeInTheDocument()
    expect(st().notice).toBeNull()
  })

  it('a newer notice restarts the 4 s window', () => {
    vi.useFakeTimers()
    mount()
    act(() => st().showNotice('one'))
    act(() => void vi.advanceTimersByTime(3000))
    act(() => st().showNotice('two'))
    act(() => void vi.advanceTimersByTime(3000))
    expect(screen.getByTestId('canvas-notice')).toHaveTextContent('two')
    act(() => void vi.advanceTimersByTime(1000))
    expect(screen.queryByTestId('canvas-notice')).not.toBeInTheDocument()
  })
})
