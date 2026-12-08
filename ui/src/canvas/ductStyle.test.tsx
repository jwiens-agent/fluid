// V2.1-T10 AC2: a duct is two strokes with the class `duct`, a pipe is neither,
// duct junctions have `duct-junction`, and the CSS defines the colours for both themes.
import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { portAnchor } from '../model/geometry'
import type { CoilComponent, SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'

const st = () => useFluidStore.getState()
const css = readFileSync(`${process.cwd()}/src/canvas/canvas.css`, 'utf8')

const coil: CoilComponent = {
  id: 'C1',
  type: 'coil',
  position: { x: 10, y: 10 },
  airside: { position: { x: 10, y: 30 } },
  parameters: { coil_type: 'air_side', mode: 'cooling', leaving_air_temp_f: 55, nominal: { capacity_btu_hr: 60000, water_gpm: 12, air_cfm: 2500, entering_water_temp_f: 44, entering_air_temp_f: 78 }, configuration: 'counter_flow', r_nominal: 0.6666666666666666, n_w: 0.85, n_a: 0.8 },
}
const boiler = { id: 'B1', type: 'boiler', position: { x: -10, y: 10 }, parameters: { supply_temp_f: 180 } } as const
const room = { id: 'R1', position: { x: 40, y: 30 }, parameters: { mode: 'cooling' as const, load_btu_hr: 12000, setpoint_f: 75 } }
const doc = (): SystemDescription => ({
  ...EMPTY_DOC,
  components: [boiler, coil],
  pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [portAnchor(boiler, 'out'), portAnchor(coil, 'in')] }],
  rooms: [room],
  duct_nodes: [{ id: 'DJ1', position: { x: 25, y: 30 } }],
  nodes: [{ id: 'J1', position: { x: 0, y: 0 } }],
  ducts: [
    { id: 'D1', a: { id: 'C1', port: 'out' }, b: { id: 'DJ1' }, route: [portAnchor({ position: coil.airside.position }, 'out'), { x: 25, y: 30 }] },
    { id: 'D2', a: { id: 'DJ1' }, b: { id: 'R1', port: 'in' }, route: [{ x: 25, y: 30 }, portAnchor(room, 'in')] },
  ],
})

beforeEach(() => {
  st().setView('airside')
  st().resetDocument(doc())
  st().setResult(null)
  st().setTool({ kind: 'select' })
})

describe('duct style (AC2)', () => {
  it('every duct has two strokes with the class duct: a casing and a core', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    for (const id of ['D1', 'D2']) {
      const g = screen.getByTestId(`pipe-${id}`)
      const ducts = g.querySelectorAll('path.duct')
      expect(ducts).toHaveLength(2)
      expect(g.querySelectorAll('path.duct-casing')).toHaveLength(1)
      expect(g.querySelectorAll('path.duct-core')).toHaveLength(1)
    }
  })

  it('no pipe path in the Water view has the class duct, and a pipe is one stroke', async () => {
    st().setView('water')
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const g = screen.getByTestId('pipe-P1')
    expect(g.querySelectorAll('path.duct')).toHaveLength(0)
    expect(g.querySelectorAll('path.pipe-path')).toHaveLength(1)
  })

  it('duct junctions have duct-junction; water junctions do not', async () => {
    render(<Canvas />)
    expect((await screen.findByTestId('node-DJ1')).className).toContain('duct-junction')
    act(() => st().setView('water'))
    expect((await screen.findByTestId('node-J1')).className).not.toContain('duct-junction')
  })

  it('canvas.css defines the duct colours for the light and the dark theme', () => {
    const block = (sel: string) => css.match(new RegExp(`${sel}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
    for (const b of [block(':root'), block(":root\\[data-theme='dark'\\]")]) {
      expect(b).toContain('--duct-edge:')
      expect(b).toContain('--duct-fill:')
    }
    expect(css).toMatch(/\.duct-casing\s*\{[^}]*stroke:\s*var\(--duct-edge\)[^}]*stroke-width:\s*8/)
    expect(css).toMatch(/\.duct-core\s*\{[^}]*stroke:\s*var\(--duct-fill\)[^}]*stroke-width:\s*4/)
    expect(css).toMatch(/\.junction-node\.duct-junction/)
  })
})
