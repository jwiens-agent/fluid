// V2.1-T10 round 1: the 8 px duct casing must not hide the crossing break, the selection
// halos or the port markers. Contract numbers come from the architect's assessment (PR #81).
import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { GRID } from '../model/defaults'
import { parseDrawing } from '../model/checkDrawing'
import { crossings, portAnchor } from '../model/geometry'
import { boxSelect } from '../model/selection'
import type { CoilComponent, GridPoint, SystemDescription } from '../model/schema'
import { EMPTY_DOC, selectViewDoc, useFluidStore } from '../store'
import { Canvas } from './Canvas'
import {
  CROSSING_GAP,
  DUCT_CROSSING_GAP,
  DUCT_PORT_CLEARANCE,
  arrowSpot,
  markMap,
  strokePath,
  trimmedRoute,
} from './PipeLayer'

const st = () => useFluidStore.getState()
const css = readFileSync(`${process.cwd()}/src/canvas/canvas.css`, 'utf8')
const pt = (x: number, y: number): GridPoint => ({ x, y })
const CASING = 8

/** Rule body of a selector in canvas.css. */
const rule = (sel: string): string => css.match(new RegExp(`${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
const widthOf = (sel: string): number => Number(/stroke-width:\s*(\d+)/.exec(rule(sel))?.[1])

/** The reviewer's crossing: D1 (5,9)->(17,9) is horizontal, D2 (11,4)->(11,14) is the vertical that is gapped. */
const D1 = { id: 'D1', route: [pt(5, 9), pt(17, 9)] }
const D2 = { id: 'D2', route: [pt(11, 4), pt(11, 14)] }
const crossingDoc = (): SystemDescription => ({ ...EMPTY_DOC, ducts: [D1, D2] })

/** Attached ducts: coil `out` to a junction, junction to room `in`. */
const coil: CoilComponent = {
  id: 'C1',
  type: 'coil',
  position: { x: 10, y: 10 },
  airside: { position: { x: 10, y: 30 } },
  parameters: { coil_type: 'air_side', mode: 'cooling', leaving_air_temp_f: 55, nominal: { capacity_btu_hr: 60000, water_gpm: 12, air_cfm: 2500, entering_water_temp_f: 44, entering_air_temp_f: 78 }, configuration: 'counter_flow', r_nominal: 0.6666666666666666, n_w: 0.85, n_a: 0.8 },
}
const room = { id: 'R1', position: { x: 40, y: 30 }, parameters: { mode: 'cooling' as const, load_btu_hr: 12000, setpoint_f: 75 } }
const coilOut = portAnchor({ position: coil.airside.position }, 'out')
const roomIn = portAnchor(room, 'in')
const attachedDoc = (): SystemDescription => ({
  ...EMPTY_DOC,
  components: [coil],
  rooms: [room],
  duct_nodes: [{ id: 'DJ1', position: { x: 25, y: 30 } }],
  ducts: [
    { id: 'D1', a: { id: 'C1', port: 'out' }, b: { id: 'DJ1' }, route: [coilOut, pt(25, 30)] },
    { id: 'D2', a: { id: 'DJ1' }, b: { id: 'R1', port: 'in' }, route: [pt(25, 30), roomIn] },
  ],
})

const d = (id: string, cls: string): string =>
  screen.getByTestId(`pipe-${id}`).querySelector(`path.${cls}`)?.getAttribute('d') ?? ''
const nums = (path: string): number[] => (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)

beforeEach(() => {
  st().setView('airside')
  st().setResult(null)
  st().setTool({ kind: 'select' })
})

describe('duct crossing break (round 1, item 1)', () => {
  it('breaks the gapped duct by DUCT_CROSSING_GAP, centred on the crossing, and keeps 4 px of open canvas', async () => {
    st().resetDocument(crossingDoc())
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    // D2 is vertical at x = 11 * GRID, crossing y = 9 * GRID.
    const x = 11 * GRID
    const y = 9 * GRID
    const half = DUCT_CROSSING_GAP / 2
    const want = `M${x} ${4 * GRID} L${x} ${y - half} M${x} ${y + half} L${x} ${14 * GRID}`
    expect(d('D2', 'duct-casing')).toBe(want)
    expect(d('D2', 'duct-core')).toBe(want)
    // The other duct is whole.
    expect(d('D1', 'duct-casing')).toBe(`M${5 * GRID} ${y} L${17 * GRID} ${y}`)
    // Open canvas each side: break half-width minus the other duct's casing half-width.
    expect(half - CASING / 2).toBeGreaterThanOrEqual(4)
  })

  it('draws every duct stroke with butt caps (read as CSS text)', () => {
    for (const sel of ['.duct']) expect(rule(sel)).toMatch(/stroke-linecap:\s*butt/)
    expect(rule('.duct')).not.toMatch(/square/)
    for (const sel of ['.pipe-halo-outer.duct-halo-outer', '.pipe-halo.duct-halo', '.pipe-halo-active.duct-halo-active']) {
      expect(rule(sel)).toMatch(/stroke-linecap:\s*butt/)
    }
  })

  it('keeps the arrow clear of the wider duct break; Water keeps the 12 px break', () => {
    expect(CROSSING_GAP).toBe(12)
    expect(DUCT_CROSSING_GAP).toBe(20)
    const route = D2.route
    const marks = new Map<number, number[]>([[0, [9 * GRID]]])
    const mid = (4 * GRID + 14 * GRID) / 2 // 9 * GRID: right on the crossing
    const duct = arrowSpot(route, marks, DUCT_CROSSING_GAP)!
    const water = arrowSpot(route, marks)!
    expect(duct.y).not.toBe(mid)
    expect(Math.abs(duct.y - 9 * GRID)).toBeGreaterThanOrEqual(7 + DUCT_CROSSING_GAP / 2)
    expect(Math.abs(water.y - 9 * GRID)).toBeGreaterThanOrEqual(7 + CROSSING_GAP / 2)
    // markMap of a doc and the default gap agree with the Water behaviour.
    expect(markMap({ nodes: [], pipes: [{ id: 'A', route: D1.route }, { id: 'B', route: D2.route }] }).get('B')?.get(0)).toEqual([9 * GRID])
  })

  it('strokePath keeps 12 px by default and uses the duct gap only when asked', () => {
    const gaps = new Map([[0, [9 * GRID]]])
    const y = 9 * GRID
    expect(strokePath(D2.route, gaps)).toBe(`M${11 * GRID} ${4 * GRID} L${11 * GRID} ${y - 6} M${11 * GRID} ${y + 6} L${11 * GRID} ${14 * GRID}`)
    expect(strokePath(D2.route, gaps, DUCT_CROSSING_GAP)).toContain(`L${11 * GRID} ${y - 10} M${11 * GRID} ${y + 10}`)
  })

  it('Water view: the pipe break stays 12 px and the pipe stays one square-capped stroke', async () => {
    st().setView('water')
    st().resetDocument({
      ...EMPTY_DOC,
      pipes: [
        { id: 'P1', route: D1.route },
        { id: 'P2', route: D2.route },
      ],
    })
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const y = 9 * GRID
    expect(d('P2', 'pipe-path')).toContain(`L${11 * GRID} ${y - 6} M${11 * GRID} ${y + 6}`)
    expect(rule('.pipe-path')).toMatch(/stroke-linecap:\s*square/)
  })
})

describe('duct selection halos (round 1, item 2)', () => {
  it('CSS: the duct halos reach at least 2 px beyond the casing each side; the pipe halos are unchanged', () => {
    expect((widthOf('.pipe-halo-outer.duct-halo-outer') - CASING) / 2).toBeGreaterThanOrEqual(2)
    expect((widthOf('.pipe-halo.duct-halo') - CASING) / 2).toBeGreaterThanOrEqual(2)
    expect(widthOf('.pipe-halo-active.duct-halo-active')).toBeGreaterThan(widthOf('.pipe-halo-outer.duct-halo-outer'))
    expect(css).toMatch(/\.pipe-halo \{ stroke: var\(--accent\); stroke-width: 6; \}/)
    expect(css).toMatch(/\.pipe-halo-outer \{ stroke: var\(--halo-outer\); stroke-width: 8; \}/)
  })

  it('a box-selected duct (no segments) shows both halos, wider than the casing, with the break kept', async () => {
    st().resetDocument(crossingDoc())
    const ids = boxSelect(selectViewDoc(st()), [], pt(10, 3), pt(12, 15), false)
    expect(ids).toContain('D2')
    act(() => st().setSelection(ids, []))
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const g = screen.getByTestId('pipe-D2')
    const outer = g.querySelector('path.pipe-halo-outer.duct-halo-outer')
    const inner = g.querySelector('path.pipe-halo.duct-halo')
    expect(outer).not.toBeNull()
    expect(inner).not.toBeNull()
    expect(g.querySelector('.duct-halo-active')).toBeNull()
    expect(widthOf('.pipe-halo-outer.duct-halo-outer')).toBeGreaterThan(CASING)
    expect(widthOf('.pipe-halo.duct-halo')).toBeGreaterThan(CASING)
    const casing = d('D2', 'duct-casing')
    expect(outer!.getAttribute('d')).toBe(casing)
    expect(inner!.getAttribute('d')).toBe(casing)
    // Paint order: halos are drawn before (under) the casing.
    const order = Array.from(g.querySelectorAll('path')).map((p) => p.getAttribute('class'))
    expect(order.indexOf('pipe-halo-outer duct-halo-outer')).toBeLessThan(order.indexOf('duct duct-casing'))
    expect(order.indexOf('pipe-halo duct-halo')).toBeLessThan(order.indexOf('duct duct-casing'))
  })

  it('an unselected duct has no halos; a pipe in Water keeps the plain halo classes', async () => {
    st().resetDocument(crossingDoc())
    act(() => st().setSelection(['D1'], []))
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    expect(screen.getByTestId('pipe-D2').querySelector('[class*=halo]')).toBeNull()
    act(() => {
      st().setView('water')
      st().resetDocument({ ...EMPTY_DOC, pipes: [{ id: 'P1', route: D1.route }] })
      st().setSelection(['P1'], [])
    })
    const g = await screen.findByTestId('pipe-P1')
    expect(g.querySelector('path.pipe-halo-outer')?.getAttribute('class')).toBe('pipe-halo-outer')
    expect(g.querySelector('path.pipe-halo')?.getAttribute('class')).toBe('pipe-halo')
  })

  it('a selected segment shows an active stroke wider than the whole-object halo, ending at the break', async () => {
    st().resetDocument(crossingDoc())
    act(() => st().setSelection(['D2'], [{ pipeId: 'D2', index: 0 }]))
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const active = screen.getByTestId('pipe-active-D2')
    expect(active.getAttribute('class')).toContain('duct-halo-active')
    expect(widthOf('.pipe-halo-active.duct-halo-active')).toBeGreaterThan(widthOf('.pipe-halo-outer.duct-halo-outer'))
    expect(active.getAttribute('d')).toBe(d('D2', 'duct-casing'))
    // The active stroke carries no inline width that would override the CSS.
    expect(active.getAttribute('style') ?? '').not.toMatch(/stroke-width/)
  })
})

describe('attached duct ends leave the port marker visible (round 1, item 3)', () => {
  it('trimmedRoute pulls only the attached ends back along their segment', () => {
    const r = [pt(0, 0), pt(10, 0), pt(10, 10)]
    expect(trimmedRoute(r, true, true)).toEqual([pt(6 / GRID, 0), pt(10, 0), pt(10, 10 - 6 / GRID)])
    expect(trimmedRoute(r, false, false)).toEqual(r)
    // A segment shorter than the clearance collapses to its other end, never past it.
    expect(trimmedRoute([pt(0, 0), pt(0.1, 0)], true, false)[0]).toEqual(pt(0.1, 0))
  })

  it('visible duct strokes end at least 6 px from a coil out and a room in anchor; the hit path ends on it', async () => {
    st().resetDocument(attachedDoc())
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const ax = coilOut.x * GRID
    const ay = coilOut.y * GRID
    const bx = roomIn.x * GRID
    const by = roomIn.y * GRID
    const dist = (x: number, y: number, px: number, py: number) => Math.hypot(x - px, y - py)
    for (const cls of ['duct-casing', 'duct-core']) {
      const d1 = nums(d('D1', cls))
      expect(dist(d1[0], d1[1], ax, ay)).toBeGreaterThanOrEqual(DUCT_PORT_CLEARANCE)
      // the junction end is not attached to a port: it still reaches the junction
      expect(d1.slice(-2)).toEqual([25 * GRID, 30 * GRID])
      const d2 = nums(d('D2', cls))
      expect(dist(d2[d2.length - 2], d2[d2.length - 1], bx, by)).toBeGreaterThanOrEqual(DUCT_PORT_CLEARANCE)
      expect(d2.slice(0, 2)).toEqual([25 * GRID, 30 * GRID])
    }
    const hit = (id: string, last: boolean) => {
      const hits = Array.from(screen.getByTestId(`pipe-${id}`).querySelectorAll('path.pipe-hit'))
      const n = nums(hits[last ? hits.length - 1 : 0].getAttribute('d')!)
      return last ? n.slice(-2) : n.slice(0, 2)
    }
    expect(hit('D1', false)).toEqual([ax, ay])
    expect(hit('D2', true)).toEqual([bx, by])
  })

  it('selection halos and the active stroke stop short of the marker too', async () => {
    st().resetDocument(attachedDoc())
    act(() => st().setSelection(['D1', 'D2'], [{ pipeId: 'D1', index: 0 }]))
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const casing = d('D1', 'duct-casing')
    const g = screen.getByTestId('pipe-D1')
    expect(g.querySelector('path.duct-halo-outer')?.getAttribute('d')).toBe(casing)
    expect(g.querySelector('path.duct-halo')?.getAttribute('d')).toBe(casing)
    expect(g.querySelector('path.duct-halo-active')?.getAttribute('d')).toBe(casing)
  })

  it('Water pipes are unchanged: the stroke still reaches the anchor', async () => {
    st().setView('water')
    const a = { x: 10, y: 10 }
    st().resetDocument({
      ...EMPTY_DOC,
      components: [{ id: 'B1', type: 'boiler', position: { x: -10, y: 10 }, parameters: { supply_temp_f: 180 } }, { ...coil, position: a }],
      pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [pt(-6, 11), pt(10, 11)] }],
    })
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    expect(nums(d('P1', 'pipe-path'))).toEqual([-6 * GRID, 11 * GRID, 10 * GRID, 11 * GRID])
  })
})

describe('airside demo fixture (round 1, item 4)', () => {
  it('docs/tasks/t_142de9c2/airside-demo.json parses and has the documented content', () => {
    const raw = JSON.parse(readFileSync(`${process.cwd()}/../docs/tasks/t_142de9c2/airside-demo.json`, 'utf8'))
    const r = parseDrawing(raw)
    if ('message' in r) throw new Error(r.message)
    const coils = r.doc.components.filter((c) => c.type === 'coil') as CoilComponent[]
    expect(coils.map((c) => c.parameters.coil_type).sort()).toEqual(['air_side', 'direct_load'])
    expect(r.doc.rooms).toHaveLength(2)
    expect(r.doc.duct_nodes).toHaveLength(1)
    const direct = coils.find((c) => c.parameters.coil_type === 'direct_load')!
    // The Direct load coil's `in` port is the one the guide names: grid (6, 17).
    expect(portAnchor({ position: direct.airside.position, connectors: direct.airside.connectors }, 'in')).toEqual(pt(6, 17))
    st().setView('airside')
    st().resetDocument(r.doc)
    expect(crossings({ nodes: [], pipes: r.doc.ducts ?? [] })).toHaveLength(1)
  })
})
