// P3.1-T1 tests (PLAN 36.5): constant 10 pt result text. resultScale, the
// imperative --result-scale binding, the canvas.css declarations and the
// label placement. Vitest has no layout, so the on-screen size is checked by
// the tester in a real browser.
import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'
import { arrowSpot, markMap } from './PipeLayer'
import { LABEL_GAP, RESULT_FONT_PX, bindResultScale, labelPlacement, resultScale } from './resultText'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const load = (name: string): SystemDescription => {
  const r = parseDrawing(read(`v2/valid/${name}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const AC5 = load('ac5-parallel-coils')
const AC5_RESULT = read<CalculationResult>('v2/results/ac5.result.json')
const css = readFileSync(`${process.cwd()}/src/canvas/canvas.css`, 'utf8')
const rule = (selector: string): string => {
  const m = css.match(new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))
  if (!m) throw new Error(`no rule ${selector}`)
  return m[1]
}

describe('resultScale', () => {
  it('times the zoom is 1 for the whole range', () => {
    for (const z of [0.5, 0.75, 1, 1.5, 2]) expect(Math.abs(resultScale(z) * z - 1)).toBeLessThan(1e-12)
  })
  it('is 1 for a zoom that is not a finite number > 0', () => {
    for (const z of [0, -1, NaN, Infinity, -Infinity]) expect(resultScale(z)).toBe(1)
  })
  it('10 pt is 40/3 px', () => {
    expect(RESULT_FONT_PX).toBeCloseTo(13.3333, 3)
  })
})

describe('bindResultScale', () => {
  type T = readonly [number, number, number]
  function fakeStore(t: T) {
    let state = { transform: t }
    const listeners = new Set<(s: { transform: T }) => void>()
    return {
      getState: () => state,
      subscribe: (l: (s: { transform: T }) => void) => {
        listeners.add(l)
        return () => void listeners.delete(l)
      },
      set(next: T) {
        state = { transform: next }
        listeners.forEach((l) => l(state))
      },
      count: () => listeners.size,
    }
  }

  it('writes at bind and on each zoom change, not on a pan, and nothing after unsubscribe', () => {
    const el = document.createElement('div')
    const spy = vi.spyOn(el.style, 'setProperty')
    const store = fakeStore([0, 0, 0.5])
    const off = bindResultScale(el, store)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenLastCalledWith('--result-scale', String(1 / 0.5))
    store.set([40, 30, 0.5]) // pan only
    expect(spy).toHaveBeenCalledTimes(1)
    store.set([40, 30, 2])
    expect(spy).toHaveBeenCalledTimes(2)
    expect(spy).toHaveBeenLastCalledWith('--result-scale', String(1 / 2))
    expect(el.style.getPropertyValue('--result-scale')).toBe('0.5')
    off()
    expect(store.count()).toBe(0)
    store.set([0, 0, 1])
    expect(spy).toHaveBeenCalledTimes(2)
  })
})

describe('canvas.css declarations (PLAN 36.2, 36.3)', () => {
  it('.node-result is 10pt and scaled about its top centre', () => {
    const r = rule('.node-result')
    expect(r).toContain('transform: translateX(-50%) scale(var(--result-scale, 1));')
    expect(r).toContain('transform-origin: 50% 0;')
    expect(r).toContain('font-size: var(--result-font, 10pt);')
    expect(r).toContain('margin-top: 6px;')
    expect(r).not.toContain('font-size: 10px')
  })
  it('.pipe-label scales its font size and halo', () => {
    const r = rule('.pipe-label')
    expect(r).toContain('font-size: calc(var(--result-font, 10pt) * var(--result-scale, 1));')
    expect(r).toContain('stroke-width: calc(3px * var(--result-scale, 1));')
    expect(r).not.toContain('font-size: 10px')
  })
})

describe('labelPlacement (PLAN 36.3)', () => {
  const spot = { x: 100, y: 60 }
  it('horizontal: bottom edge 9 flow px above the axis, centred', () => {
    expect(labelPlacement(spot, true)).toEqual({
      x: 100,
      y: 60 - LABEL_GAP,
      textAnchor: 'middle',
      dominantBaseline: 'text-after-edge',
    })
  })
  it('vertical: start 9 flow px right of the axis, centred vertically', () => {
    expect(labelPlacement(spot, false)).toEqual({
      x: 100 + LABEL_GAP,
      y: 60,
      textAnchor: 'start',
      dominantBaseline: 'central',
    })
  })
  it('no arrow (null) places like horizontal', () => {
    expect(labelPlacement(spot, null)).toEqual(labelPlacement(spot, true))
  })
})

describe('real Canvas', () => {
  beforeEach(() => {
    useFluidStore.getState().resetDocument(EMPTY_DOC)
    useFluidStore.getState().setResult(null)
  })

  it('carries --result-scale 1 at the start zoom', () => {
    render(<Canvas />)
    expect((screen.getByTestId('canvas') as HTMLElement).style.getPropertyValue('--result-scale')).toBe('1')
  })

  it('AC5: one card per node, one label per pipe, each label placed by its arrow spot', async () => {
    useFluidStore.getState().resetDocument(AC5)
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    act(() => useFluidStore.getState().setResult(AC5_RESULT))
    const labels = document.querySelectorAll('text.pipe-label')
    expect(labels).toHaveLength(AC5.pipes.length)
    const nodeResults = Object.values(AC5_RESULT.results).filter((r) => r.kind !== 'pipe')
    expect(nodeResults.length).toBeGreaterThan(0)
    expect(document.querySelectorAll('.node-result')).toHaveLength(nodeResults.length)
    const marks = markMap(AC5)
    for (const pipe of AC5.pipes) {
      const label = screen.getByTestId(`pipe-${pipe.id}`).querySelector('text.pipe-label')!
      const spot = arrowSpot(pipe.route, marks.get(pipe.id))!
      const want = labelPlacement(spot, AC5_RESULT.results[pipe.id].kind === 'pipe' ? spot.segment.horizontal : null)
      expect(Number(label.getAttribute('x'))).toBe(want.x)
      expect(Number(label.getAttribute('y'))).toBe(want.y)
      expect(label.getAttribute('text-anchor')).toBe(want.textAnchor)
      expect(label.getAttribute('dominant-baseline')).toBe(want.dominantBaseline)
    }
  })
})
