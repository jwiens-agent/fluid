// P2-T13 tester cases: the Inspector follows a segment click, a drag released
// over another pipe never connects (through real hit paths), every segment of a
// pipe has a hit path, and the R-VALID refusal is visible as a notice in the DOM.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../../model/checkDrawing'
import type { SystemDescription } from '../../model/schema'
import { Inspector } from '../../inspector/Inspector'
import { EMPTY_DOC, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import { NOTICE_SEGMENT_REFUSED } from './segmentGestures'

const load = (name: string): SystemDescription => {
  const r = parseDrawing(
    JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/${name}.json`, 'utf8')),
  )
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const BENT = load('ac5-bent')
const st = () => useFluidStore.getState()
const hit = (pipe: string, i: number) =>
  document.querySelector(`.pipe-hit[data-pipe-id="${pipe}"][data-segment="${i}"]`) as Element

beforeEach(() => {
  st().resetDocument(BENT)
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().showNotice(null)
  st().setSelection([])
})

describe('tester: segment click and the Inspector', () => {
  it('every segment of P1 has a hit path; clicking each one selects P1, highlights it and shows pipe P1 in the Inspector', async () => {
    render(
      <>
        <Canvas />
        <Inspector />
      </>,
    )
    await screen.findByTestId('pipe-layer')
    const n = BENT.pipes[0].route.length - 1
    expect(n).toBe(4)
    for (let i = 0; i < n; i++) {
      const el = hit('P1', i)
      expect(el).toBeTruthy()
      fireEvent.pointerDown(el, { button: 0, clientX: 100, clientY: 100 })
      fireEvent.pointerUp(el, { button: 0, clientX: 100, clientY: 100 })
      expect(st().selection).toEqual(['P1'])
      expect(st().activeSegment).toEqual({ pipeId: 'P1', index: i })
      expect(screen.getByTestId('pipe-active-P1')).toBeTruthy()
      expect(screen.getByTestId('inspector-id').textContent).toBe('P1')
      expect(screen.getByRole('heading', { name: 'pipe' })).toBeTruthy()
    }
    expect(st().history.past).toHaveLength(0)
  })

  it('clicking a segment of another pipe moves the Inspector to that pipe', async () => {
    render(
      <>
        <Canvas />
        <Inspector />
      </>,
    )
    await screen.findByTestId('pipe-layer')
    fireEvent.pointerDown(hit('P1', 1), { button: 0, clientX: 0, clientY: 0 })
    fireEvent.pointerUp(hit('P1', 1), { button: 0, clientX: 0, clientY: 0 })
    expect(screen.getByTestId('inspector-id').textContent).toBe('P1')
    fireEvent.pointerDown(hit('P2', 2), { button: 0, clientX: 0, clientY: 0 })
    fireEvent.pointerUp(hit('P2', 2), { button: 0, clientX: 0, clientY: 0 })
    expect(screen.getByTestId('inspector-id').textContent).toBe('P2')
    expect(st().selection).toEqual(['P2'])
  })
})

describe('tester: a drag released over another pipe never connects (real hit paths)', () => {
  it('dragging P1 sideways across P2/P3/P4 and a coil column changes only P1 route, never a/b, nodes or pipe count', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const ends = (d: SystemDescription) =>
      JSON.stringify([d.pipes.map((p) => [p.id, p.a, p.b]), d.nodes, d.components, d.pipes.length])
    const el = hit('P1', 1)
    // 12 cells right: x=10 -> x=22, past the P2..P4 routes and onto the coil column
    fireEvent.pointerDown(el, { button: 0, clientX: 200, clientY: 180 })
    fireEvent.pointerMove(el, { clientX: 440, clientY: 180 })
    fireEvent.pointerUp(el, { button: 0, clientX: 440, clientY: 180 })
    const d = st().doc
    expect(ends(d)).toBe(ends(BENT))
    expect(d.pipes.slice(1)).toEqual(BENT.pipes.slice(1))
    expect(d.pipes[0].route).not.toEqual(BENT.pipes[0].route)
    expect(st().history.past).toHaveLength(1)
  })
})

describe('tester: R-VALID refusal through the DOM', () => {
  it('a drag past the range edge is refused, leaves the doc alone and renders the notice', async () => {
    const EDGE = 999_999
    const doc: SystemDescription = {
      ...EMPTY_DOC,
      pipes: [{ id: 'P1', route: [{ x: 0, y: EDGE }, { x: 5, y: EDGE }] }],
    }
    st().resetDocument(doc)
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const el = hit('P1', 0)
    fireEvent.pointerDown(el, { button: 0, clientX: 40, clientY: 0 })
    fireEvent.pointerMove(el, { clientX: 40, clientY: 60 }) // 3 cells down
    fireEvent.pointerUp(el, { button: 0, clientX: 40, clientY: 60 })
    expect(st().doc).toBe(doc)
    expect(st().history.past).toHaveLength(0)
    expect(st().gesture).toBeNull()
    expect((await screen.findByTestId('canvas-notice')).textContent).toBe(NOTICE_SEGMENT_REFUSED)
    act(() => st().showNotice(null))
  })
})
