// P2-T14 tester tests: crossings, open ends and flow direction on the shipped
// example drawings (not on hand-built routes), plus T13 hit-path preservation.
import { readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { crossings } from '../model/geometry'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { openEnds } from '../results/issues'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'
import { CROSSING_GAP } from './PipeLayer'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const load = (name: string): SystemDescription => {
  const r = parseDrawing(read(`v2/valid/${name}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const st = () => useFluidStore.getState()
const mount = async () => {
  render(<Canvas />)
  await screen.findByTestId('pipe-layer')
}
const strokes = () =>
  Array.from(document.querySelectorAll('g[data-pipe-id]')).map((g) => [
    g.getAttribute('data-pipe-id')!,
    g.querySelector('path.pipe-path')!.getAttribute('d')!,
  ])

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
})

describe('P2-T14 tester: shipped examples', () => {
  it('P2-7: ac5-bent renders exactly one 12 px break per crossing, on the vertical pipe only', async () => {
    const doc = load('ac5-bent')
    const xs = crossings(doc)
    expect(xs.length).toBeGreaterThan(0)
    st().resetDocument(doc)
    await mount()
    let breaks = 0
    for (const [, d] of strokes()) {
      const pieces = d.split('M').slice(1).map((s) => s.match(/-?\d+(\.\d+)?/g)!.map(Number))
      for (let i = 1; i < pieces.length; i++) {
        const prev = pieces[i - 1].slice(-2)
        const next = pieces[i].slice(0, 2)
        expect(prev[0]).toBe(next[0]) // same x: the break lies in a vertical segment
        expect(Math.abs(next[1] - prev[1])).toBe(CROSSING_GAP)
        breaks++
      }
    }
    expect(breaks).toBe(xs.length)
  })

  it('P2-7: ac5-bent hit paths stay whole (T13 intact) despite the breaks', async () => {
    const doc = load('ac5-bent')
    st().resetDocument(doc)
    await mount()
    for (const p of doc.pipes) {
      const hits = Array.from(screen.getByTestId(`pipe-${p.id}`).querySelectorAll('path.pipe-hit'))
      expect(hits).toHaveLength(p.route.length - 1)
      for (const h of hits) expect((h.getAttribute('d') ?? '').match(/M/g)).toHaveLength(1)
    }
  })

  it('P2-7: drawings with junctions and no crossings render no breaks (ac5-backwards)', async () => {
    const doc = load('ac5-backwards')
    st().resetDocument(doc)
    await mount()
    const n = crossings(doc).length
    const breaks = strokes().reduce((a, [, d]) => a + (d.match(/M/g)!.length - 1), 0)
    expect(breaks).toBe(n)
  })

  it('P2-8: valid example drawings have no open ends; removing a pipe end creates exactly one', async () => {
    const doc = load('ac5-bent')
    expect(openEnds(doc)).toEqual([])
    const broken: SystemDescription = {
      ...doc,
      pipes: doc.pipes.map((p, i) => (i === 0 ? { ...p, b: undefined } : p)),
    }
    expect(openEnds(broken)).toHaveLength(1)
    st().resetDocument(broken)
    await mount()
    expect(document.querySelectorAll('.pipe-open-end')).toHaveLength(1)
  })

  it('P2-9: mixed engine directions render each arrow its own way, and none without a result', async () => {
    const doc = load('ac5-backwards')
    st().resetDocument(doc)
    await mount()
    expect(document.querySelectorAll('.pipe-arrow')).toHaveLength(0)
    const results: CalculationResult['results'] = {}
    doc.pipes.forEach((p, i) => {
      results[p.id] = {
        kind: 'pipe',
        direction: i % 2 ? 'b_to_a' : 'a_to_b',
        mass_flow_lb_hr: 1,
        gpm: 1,
        temp_f: 100,
      } as never
    })
    act(() => st().setResult({ version: 2, status: 'ok', results, errors: [], warnings: [] } as never))
    const arrows = Array.from(document.querySelectorAll('.pipe-arrow'))
    expect(arrows).toHaveLength(doc.pipes.length)
    doc.pipes.forEach((p, i) => {
      const a = screen.getByTestId(`pipe-arrow-${p.id}`)
      expect(a.getAttribute('data-direction')).toBe(i % 2 ? 'b_to_a' : 'a_to_b')
    })
    act(() => st().setResult(null))
    expect(document.querySelectorAll('.pipe-arrow')).toHaveLength(0)
  })
})
