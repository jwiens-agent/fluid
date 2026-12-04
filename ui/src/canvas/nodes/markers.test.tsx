// P3-T5: connector markers (PLAN 26). Geometry for every layout, in the
// rendered node and on the placement ghost, and the colour variable.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CONNECTOR_SIDES, spotOffset, type Side } from '../../model/connectors'
import type { Component, ConnectorSides } from '../../model/schema'
import { EMPTY_DOC, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import { ConnectorMarkers, markerPoints } from './ConnectorMarkers'

const st = () => useFluidStore.getState()
type Pt = [number, number]

/** Unit vector pointing out of the box for each side (screen px, y down). */
const OUT: Record<Side, Pt> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }

/** Independent expectation: tip, then the two base corners, from the spec words. */
function expected(sides: ConnectorSides, switched: boolean, port: 'in' | 'out'): string {
  const o = spotOffset({ sides, switched }, port)
  const a: Pt = [(o.dx + 2) * 20, (o.dy + 1) * 20]
  const sign = port === 'out' ? 1 : -1
  const u: Pt = [sign * OUT[o.side][0] + 0, sign * OUT[o.side][1] + 0]
  const v: Pt = [-u[1] + 0, u[0] + 0]
  const p = (k: number, m: number): string => `${a[0] + k * u[0] + m * v[0] + 0},${a[1] + k * u[1] + m * v[1] + 0}`
  return [p(4, 0), p(-4, 5), p(-4, -5)].join(' ')
}

const comp = (i: number, sides: ConnectorSides, switched: boolean, color?: string): Component => ({
  id: `C${i}`,
  type: 'boiler',
  position: { x: 10 * (i % 4), y: 6 * Math.floor(i / 4) },
  parameters: { supply_temp_f: 180 },
  ...(color ? { color } : {}),
  connectors: switched ? { sides, switched: true } : { sides },
})

const LAYOUTS = CONNECTOR_SIDES.flatMap((s) => [false, true].map((sw) => [s, sw] as const))

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setTool({ kind: 'select' })
  st().setPointer(null)
})
afterEach(cleanup)

describe('markerPoints', () => {
  it('default layout: literal points (in points right into the box, out points right out of it)', () => {
    expect(markerPoints({ sides: 'left-right', switched: false }, 'in')).toBe('4,20 -4,25 -4,15')
    expect(markerPoints({ sides: 'left-right', switched: false }, 'out')).toBe('84,20 76,25 76,15')
  })

  it('top-bottom: in at the top points down, out at the bottom points down', () => {
    expect(markerPoints({ sides: 'top-bottom', switched: false }, 'in')).toBe('40,4 35,-4 45,-4')
    expect(markerPoints({ sides: 'top-bottom', switched: false }, 'out')).toBe('40,44 35,36 45,36')
  })

  it.each(LAYOUTS)('%s switched=%s matches the spec geometry', (sides, switched) => {
    for (const port of ['in', 'out'] as const) {
      expect(markerPoints({ sides, switched }, port)).toBe(expected(sides, switched, port))
    }
  })

  it('never writes -0', () => {
    for (const [sides, switched] of LAYOUTS)
      for (const port of ['in', 'out'] as const)
        expect(markerPoints({ sides, switched }, port)).not.toContain('-0,')
  })
})

describe('markers on a rendered component', () => {
  it('every layout has exactly two markers, in/out, with the spec points', async () => {
    const doc = { ...EMPTY_DOC, components: LAYOUTS.map(([s, sw], i) => comp(i, s, sw)) }
    act(() => st().loadDocument(doc))
    render(<Canvas />)
    for (const [i, [sides, switched]] of LAYOUTS.entries()) {
      const node = await screen.findByTestId(`node-C${i}`)
      const dots = node.querySelectorAll('polygon.port-dot')
      expect(dots).toHaveLength(2)
      expect(node.querySelectorAll('.port-dot')).toHaveLength(2)
      const byPort = (p: string) => node.querySelector(`[data-port="${p}"]`)!
      expect(byPort('in').getAttribute('points')).toBe(expected(sides, switched, 'in'))
      expect(byPort('out').getAttribute('points')).toBe(expected(sides, switched, 'out'))
      expect(byPort('in').getAttribute('aria-label')).toBe('in')
      expect(byPort('out').classList.contains('out')).toBe(true)
    }
  })

  it('the SVG carries the connector-markers hook class (pointer-events and overflow are CSS)', () => {
    const { container } = render(<ConnectorMarkers />)
    expect(container.querySelector('svg.connector-markers')).not.toBeNull()
  })

  it('result card clears the bottom marker: .node-result margin-top is at least 6px', () => {
    // Marker tip reaches y=44.5 (box bottom 40 + 4 + 0.5 stroke); card starts at 40 + margin.
    const css = readFileSync(resolve(__dirname, '../canvas.css'), 'utf8')
    const rule = css.match(/\.node-result\s*\{([^}]*)\}/)
    expect(rule).not.toBeNull()
    const m = rule![1].match(/margin-top:\s*(\d+(?:\.\d+)?)px/)
    expect(m).not.toBeNull()
    expect(40 + Number(m![1])).toBeGreaterThan(44.5)
    expect(Number(m![1])).toBe(6)
    expect(css).toMatch(/\.junction-result\s*\{\s*margin-top:\s*4px;/)
  })

  it('fill uses the component colour variable with the outline fallback; stroke is the canvas background', async () => {
    act(() => st().loadDocument({ ...EMPTY_DOC, components: [comp(0, 'left-right', false, '#d62728')] }))
    render(<Canvas />)
    const node = await screen.findByTestId('node-C0')
    expect(node.style.getPropertyValue('--component-color')).toBe('#d62728')
    const dot = node.querySelector('[data-port="in"]') as SVGElement
    expect(dot.style.fill).toBe('var(--component-color, var(--node-outline))')
    expect(dot.style.stroke).toBe('var(--canvas-bg)')
  })
})

describe('placement ghost', () => {
  it('shows the two default-layout markers for a component, none for a junction', () => {
    render(<Canvas />)
    act(() => {
      st().setTool({ kind: 'place', object: 'boiler' })
      st().setPointer({ x: 5, y: 3 })
    })
    fireEvent.pointerMove(screen.getByTestId('canvas'), { clientX: 100, clientY: 60 })
    const ghost = screen.getByTestId('placement-ghost')
    expect(ghost.querySelector('[data-port="in"]')!.getAttribute('points')).toBe('4,20 -4,25 -4,15')
    expect(ghost.querySelector('[data-port="out"]')!.getAttribute('points')).toBe('84,20 76,25 76,15')
    act(() => st().setTool({ kind: 'place', object: 'junction' }))
    expect(screen.getByTestId('placement-ghost').querySelector('.port-dot')).toBeNull()
  })
})
