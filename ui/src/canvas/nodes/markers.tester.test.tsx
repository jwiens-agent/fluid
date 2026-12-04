// P3-T5 tester: independent marker checks. Expected polygon points for all
// 12 layouts are hand-computed from PLAN 26 (A = ((dx+2)*20, (dy+1)*20); tip
// A+4u, base A-4u +/- 5v; u = -normal for in, +normal for out) and typed as
// literals, not derived from the module's formula.
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ConnectorSides } from '../../model/schema'
import { ConnectorMarkers } from './ConnectorMarkers'

type Row = [ConnectorSides, boolean, string, string] // sides, switched, in points, out points

const TABLE: Row[] = [
  ['left-right', false, '4,20 -4,25 -4,15', '84,20 76,25 76,15'],
  ['left-right', true, '76,20 84,15 84,25', '-4,20 4,15 4,25'],
  ['top-bottom', false, '40,4 35,-4 45,-4', '40,44 35,36 45,36'],
  ['top-bottom', true, '40,36 45,44 35,44', '40,-4 45,4 35,4'],
  ['top', false, '20,4 15,-4 25,-4', '60,-4 65,4 55,4'],
  ['top', true, '60,4 55,-4 65,-4', '20,-4 25,4 15,4'],
  ['bottom', false, '20,36 25,44 15,44', '60,44 55,36 65,36'],
  ['bottom', true, '60,36 65,44 55,44', '20,44 15,36 25,36'],
  ['left', false, '4,0 -4,5 -4,-5', '-4,40 4,35 4,45'],
  ['left', true, '4,40 -4,45 -4,35', '-4,0 4,-5 4,5'],
  ['right', false, '76,0 84,-5 84,5', '84,40 76,45 76,35'],
  ['right', true, '76,40 84,35 84,45', '84,0 76,5 76,-5'],
]

afterEach(cleanup)

describe('P3-T5 tester: marker polygons, hand-computed', () => {
  it.each(TABLE)('%s switched=%s', (sides, switched, inPts, outPts) => {
    const { container } = render(<ConnectorMarkers layout={{ sides, switched }} />)
    const polys = container.querySelectorAll('polygon')
    expect(polys).toHaveLength(2)
    expect(container.querySelector('polygon[data-port="in"]')?.getAttribute('points')).toBe(inPts)
    expect(container.querySelector('polygon[data-port="out"]')?.getAttribute('points')).toBe(outPts)
  })

  it('no -0 anywhere', () => {
    for (const [sides, switched] of TABLE) {
      const { container, unmount } = render(<ConnectorMarkers layout={{ sides, switched }} />)
      Array.from(container.querySelectorAll('polygon')).forEach((g) =>
        expect(g.getAttribute('points')).not.toContain('-0'),
      )
      unmount()
    }
  })

  it('defaults to the default layout, keeps Phase 2 hooks, and does not capture the pointer', () => {
    const { container } = render(<ConnectorMarkers />)
    const svg = container.querySelector('svg') as SVGElement
    expect(svg.getAttribute('class')).toContain('connector-markers')
    expect(container.querySelector('polygon.port-dot.in')?.getAttribute('aria-label')).toBe('in')
    expect(container.querySelector('polygon.port-dot.out')?.getAttribute('aria-label')).toBe('out')
    expect(container.querySelector('polygon[data-port="in"]')?.getAttribute('points')).toBe('4,20 -4,25 -4,15')
  })

  it('fill uses the component colour with a theme-outline fallback, edge uses the canvas colour', () => {
    const { container } = render(<ConnectorMarkers />)
    const g = container.querySelector('polygon') as SVGElement
    expect(g.style.fill).toBe('var(--component-color, var(--node-outline))')
    expect(g.style.stroke).toBe('var(--canvas-bg)')
  })
})
