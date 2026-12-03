// P2-T14 tests: crossing gaps, open-end caps, flow arrows (PipeLayer), the
// Drawing group of the IssuesPanel, and the 500-pipe crossing time budget.
import { readFileSync } from 'node:fs'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { crossings } from '../model/geometry'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, GridPoint, Pipe, SystemDescription } from '../model/schema'
import { IssuesPanel } from '../results/IssuesPanel'
import { OPEN_END_MESSAGE, openEnds } from '../results/issues'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'
import { CROSSING_GAP, gapMap, labelPoint, strokePath } from './PipeLayer'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const load = (name: string): SystemDescription => {
  const r = parseDrawing(read(`v2/valid/${name}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const AC5_RESULT = read<CalculationResult>('v2/results/ac5.result.json')
const st = () => useFluidStore.getState()

const pt = (x: number, y: number): GridPoint => ({ x, y })
const pipe = (id: string, route: GridPoint[], ends: { a?: string; b?: string } = {}): Pipe => ({
  id,
  route,
  ...(ends.a ? { a: { id: ends.a } } : {}),
  ...(ends.b ? { b: { id: ends.b } } : {}),
})
const docOf = (pipes: Pipe[], nodes: SystemDescription['nodes'] = []): SystemDescription => ({
  ...EMPTY_DOC,
  nodes,
  pipes,
})

/** H runs left to right at y=5; V runs top to bottom at x=10 and crosses it. */
const H = pipe('P1', [pt(5, 5), pt(15, 5)])
const V = pipe('P2', [pt(10, 0), pt(10, 10)])

async function mount() {
  render(<Canvas />)
  await screen.findByTestId('pipe-layer')
}
const strokeOf = (id: string) =>
  screen.getByTestId(`pipe-${id}`).querySelector('path.pipe-path')!.getAttribute('d')!

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
})

describe('crossing gaps (P2-7)', () => {
  it('strokePath breaks the vertical segment by 12 px centred on the crossing', () => {
    const gaps = gapMap(docOf([H, V]))
    expect(strokePath(V.route, gaps.get('P2'))).toBe('M200 0 L200 94 M200 106 L200 200')
    expect(CROSSING_GAP).toBe(12)
    // the horizontal pipe is never broken
    expect(gaps.has('P1')).toBe(false)
    expect(strokePath(H.route, gaps.get('P1'))).toBe('M100 100 L300 100')
  })

  it('handles an upward vertical segment and two crossings in one segment', () => {
    const up = pipe('P2', [pt(10, 10), pt(10, 0)])
    const h2 = pipe('P3', [pt(5, 8), pt(15, 8)])
    const gaps = gapMap(docOf([H, h2, up]))
    expect(strokePath(up.route, gaps.get('P2'))).toBe('M200 200 L200 166 M200 154 L200 106 M200 94 L200 0')
  })

  it('draws the gap on the canvas for a crossing, with the hit paths intact', async () => {
    st().resetDocument(docOf([H, V]))
    await mount()
    expect(strokeOf('P2')).toBe('M200 0 L200 94 M200 106 L200 200')
    expect(strokeOf('P1')).toBe('M100 100 L300 100')
    // P2-T13 hit path still covers the whole segment
    const hit = screen.getByTestId('pipe-P2').querySelector('path.pipe-hit')!
    expect(hit.getAttribute('d')).toBe('M200 0 L200 200')
  })

  it('draws no gap at a junction', async () => {
    const J = { id: 'J1', position: pt(10, 5) }
    const h1 = pipe('P1', [pt(5, 5), pt(10, 5)], { b: 'J1' })
    const h2 = pipe('P3', [pt(10, 5), pt(15, 5)], { a: 'J1' })
    const v1 = pipe('P2', [pt(10, 0), pt(10, 5)], { b: 'J1' })
    const v2 = pipe('P4', [pt(10, 5), pt(10, 10)], { a: 'J1' })
    // a junction sitting on a would-be crossing is not a crossing
    expect(crossings(docOf([H, V], [J]))).toEqual([])
    st().resetDocument(docOf([h1, h2, v1, v2], [J]))
    await mount()
    for (const id of ['P1', 'P2', 'P3', 'P4']) expect(strokeOf(id)).not.toMatch(/M.*M/)
  })

  it('a bend or T-touch is not a crossing', () => {
    const t = pipe('P2', [pt(10, 5), pt(10, 10)])
    expect(gapMap(docOf([H, t])).size).toBe(0)
  })
})

describe('open ends (P2-8)', () => {
  it('openEnds lists the unconnected end points from the document', () => {
    const p = pipe('P1', [pt(1, 1), pt(5, 1), pt(5, 4)], { a: 'B1' })
    expect(openEnds(docOf([p]))).toEqual([{ pipeId: 'P1', end: 'b', point: pt(5, 4) }])
    expect(openEnds(docOf([pipe('P1', [pt(1, 1), pt(5, 1)])])).map((o) => o.end)).toEqual(['a', 'b'])
    expect(openEnds(docOf([pipe('P1', [pt(1, 1), pt(5, 1)], { a: 'B1', b: 'C1' })]))).toEqual([])
  })

  it('shows a red cap with a tooltip at each open end, before Calculate, until connected', async () => {
    st().resetDocument(docOf([pipe('P1', [pt(1, 1), pt(5, 1)], { a: 'J1' })], [{ id: 'J1', position: pt(1, 1) }]))
    await mount()
    const cap = screen.getByTestId('open-end-P1-b')
    expect(screen.queryByTestId('open-end-P1-a')).not.toBeInTheDocument()
    expect(cap.querySelector('title')!.textContent).toBe(OPEN_END_MESSAGE)
    const c = cap.querySelector('circle')!
    expect([c.getAttribute('cx'), c.getAttribute('cy')]).toEqual(['100', '20'])
    expect(c.style.stroke).toBe('var(--error)')
    // connect it: the cap goes away
    act(() => st().resetDocument(docOf([pipe('P1', [pt(1, 1), pt(5, 1)], { a: 'J1', b: 'J2' })], [
      { id: 'J1', position: pt(1, 1) },
      { id: 'J2', position: pt(5, 1) },
    ])))
    expect(document.querySelectorAll('.pipe-open-end')).toHaveLength(0)
  })
})

describe('flow direction (P2-9)', () => {
  const tipOf = (id: string) => {
    const first = screen.getByTestId(`pipe-arrow-${id}`).getAttribute('points')!.split(' ')[0]
    const [x, y] = first.split(',').map(Number)
    return { x, y }
  }

  it('draws no arrows before Calculate and removes them when the result is cleared', async () => {
    st().resetDocument(load('ac5-parallel-coils'))
    await mount()
    expect(document.querySelectorAll('.pipe-arrow')).toHaveLength(0)
    act(() => st().setResult(AC5_RESULT))
    expect(document.querySelectorAll('.pipe-arrow')).toHaveLength(st().doc.pipes.length)
    act(() => st().setResult(null))
    expect(document.querySelectorAll('.pipe-arrow')).toHaveLength(0)
  })

  it('an edit clears the result and with it the arrows', async () => {
    st().resetDocument(load('ac5-parallel-coils'))
    await mount()
    act(() => st().setResult(AC5_RESULT))
    expect(document.querySelectorAll('.pipe-arrow').length).toBeGreaterThan(0)
    act(() => {
      st().select('C1')
      st().moveSelection(pt(2, 0))
    })
    expect(document.querySelectorAll('.pipe-arrow')).toHaveLength(0)
  })

  it('points along the engine direction on the longest segment, whichever way the pipe was drawn', async () => {
    const mk = (direction: 'a_to_b' | 'b_to_a'): CalculationResult => ({
      ...AC5_RESULT,
      results: {
        P1: { kind: 'pipe', direction, mass_flow_lb_hr: 100, gpm: 1, temp_f: 150 },
        P2: { kind: 'pipe', direction, mass_flow_lb_hr: 100, gpm: 1, temp_f: 150 },
      },
    })
    const fwd = pipe('P1', [pt(5, 5), pt(15, 5)], { a: 'B1', b: 'C1' }) // drawn left to right
    const back = pipe('P2', [pt(15, 9), pt(5, 9)], { a: 'C1', b: 'B1' }) // same flow, drawn right to left
    st().resetDocument(docOf([fwd, back]))
    await mount()
    act(() => st().setResult(mk('a_to_b')))
    // P1 a_to_b: rightwards; P2 a_to_b: leftwards
    expect(tipOf('P1').x).toBeGreaterThan(labelPoint(fwd.route).x)
    expect(tipOf('P2').x).toBeLessThan(labelPoint(back.route).x)
    act(() => st().setResult(mk('b_to_a')))
    expect(tipOf('P1').x).toBeLessThan(labelPoint(fwd.route).x)
    expect(tipOf('P2').x).toBeGreaterThan(labelPoint(back.route).x)
    expect(screen.getByTestId('pipe-arrow-P2').dataset.direction).toBe('b_to_a')
  })

  it('ac5-backwards: every pipe shows the engine direction (fixed result, all b_to_a)', async () => {
    const doc = load('ac5-backwards')
    const results: CalculationResult['results'] = {}
    for (const p of doc.pipes) {
      results[p.id] = { kind: 'pipe', direction: 'b_to_a', mass_flow_lb_hr: 100, gpm: 1, temp_f: 150 }
    }
    st().resetDocument(doc)
    await mount()
    act(() => st().setResult({ ...AC5_RESULT, results }))
    expect(document.querySelectorAll('.pipe-arrow')).toHaveLength(doc.pipes.length)
    for (const p of doc.pipes) {
      const a = screen.getByTestId(`pipe-arrow-${p.id}`)
      expect(a.dataset.direction).toBe('b_to_a')
      // arrow tip lies towards the route start (b to a)
      const at = labelPoint(p.route)
      const tip = tipOf(p.id)
      const first = p.route[0]
      const dist = (q: { x: number; y: number }) => Math.abs(q.x - first.x * 20) + Math.abs(q.y - first.y * 20)
      expect(dist(tip)).toBeLessThan(dist(at))
    }
  })

  it('result labels sit beside the arrow, not on the pipe midpoint (junction dots stay visible)', async () => {
    const fwd = pipe('P1', [pt(5, 5), pt(15, 5)], { a: 'B1', b: 'C1' })
    const vert = pipe('P2', [pt(20, 2), pt(20, 12)], { a: 'B1', b: 'C1' })
    st().resetDocument(docOf([fwd, vert]))
    await mount()
    act(() =>
      st().setResult({
        ...AC5_RESULT,
        results: {
          P1: { kind: 'pipe', direction: 'a_to_b', mass_flow_lb_hr: 100, gpm: 1, temp_f: 150 },
          P2: { kind: 'pipe', direction: 'a_to_b', mass_flow_lb_hr: 100, gpm: 1, temp_f: 150 },
        },
      }),
    )
    const label = (id: string) => screen.getByTestId(`pipe-${id}`).querySelector('text.pipe-label')!
    expect(Number(label('P1').getAttribute('y'))).toBeLessThan(labelPoint(fwd.route).y)
    expect(Number(label('P2').getAttribute('x'))).toBeGreaterThan(labelPoint(vert.route).x)
  })
})

describe('Issues panel Drawing group (P2-8)', () => {
  const openDoc = () => docOf([pipe('P1', [pt(1, 1), pt(5, 1)], { a: 'J1' })], [{ id: 'J1', position: pt(1, 1) }])

  it('lists open ends before Calculate and selects the pipe on click', async () => {
    const user = userEvent.setup()
    st().resetDocument(openDoc())
    render(<IssuesPanel />)
    const group = screen.getByTestId('issues-drawing')
    expect(within(group).getByText('Drawing')).toBeInTheDocument()
    expect(group).toHaveTextContent(OPEN_END_MESSAGE)
    expect(screen.getByText('No calculation yet. Press Calculate.')).toBeInTheDocument()
    await user.click(within(group).getByRole('button'))
    expect(st().selection).toEqual(['P1'])
  })

  it('has no Drawing group when every end is connected, and it clears once connected', () => {
    st().resetDocument(openDoc())
    render(<IssuesPanel />)
    expect(screen.getByTestId('issues-drawing')).toBeInTheDocument()
    act(() => st().resetDocument(docOf([pipe('P1', [pt(1, 1), pt(5, 1)], { a: 'J1', b: 'J2' })])))
    expect(screen.queryByTestId('issues-drawing')).not.toBeInTheDocument()
  })

  it("does not list the engine's pipe_open_end twice for the same pipe", () => {
    st().resetDocument(openDoc())
    st().setResult({
      version: 2,
      status: 'invalid',
      results: {},
      errors: [
        { code: 'pipe_open_end', message: 'Pipe P1: end b is not connected.', object_id: 'P1', field: null, related_ids: [] },
        { code: 'not_converged', message: 'The solver did not converge.', object_id: null, field: null, related_ids: [] },
      ],
      warnings: [],
    })
    render(<IssuesPanel />)
    expect(screen.queryByText('Pipe P1: end b is not connected.')).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2) // one drawing row + the system error
    expect(screen.getByText('The solver did not converge.')).toBeInTheDocument()
  })

  it('keeps the engine pipe_open_end when the document has no open end for that pipe', () => {
    st().resetDocument(docOf([pipe('P1', [pt(1, 1), pt(5, 1)], { a: 'J1', b: 'J2' })]))
    st().setResult({
      version: 2,
      status: 'invalid',
      results: {},
      errors: [{ code: 'pipe_open_end', message: 'Pipe P1: end b is not connected.', object_id: 'P1', field: null, related_ids: [] }],
      warnings: [],
    })
    render(<IssuesPanel />)
    expect(screen.getByText('Pipe P1: end b is not connected.')).toBeInTheDocument()
  })

  it('shows "No issues." only when there is neither a drawing nor an engine issue', () => {
    st().resetDocument(openDoc())
    st().setResult(AC5_RESULT)
    render(<IssuesPanel />)
    expect(screen.queryByText('No issues.')).not.toBeInTheDocument()
    expect(screen.getByTestId('issues-drawing')).toBeInTheDocument()
  })
})

describe('performance', () => {
  it('detects crossings of 500 pipes in under 50 ms', { timeout: 30000 }, () => {
    // 250 horizontal and 250 vertical pipes: every pair crosses.
    const pipes: Pipe[] = []
    for (let i = 0; i < 250; i++) pipes.push(pipe(`H${i}`, [pt(0, i + 1), pt(300, i + 1)]))
    for (let i = 0; i < 250; i++) pipes.push(pipe(`V${i}`, [pt(i + 1, 0), pt(i + 1, 300)]))
    const doc = docOf(pipes)
    crossings(doc) // warm up the JIT
    const t0 = performance.now()
    const found = crossings(doc)
    const ms = performance.now() - t0
    expect(found).toHaveLength(250 * 250)
    expect(ms).toBeLessThan(50)
  })
})
