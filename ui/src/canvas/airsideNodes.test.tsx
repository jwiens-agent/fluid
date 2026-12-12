// V2.1-T10 AC1, AC3, AC4: the room node, coil rendering per view and coil type,
// the pipe tool's port rule for Direct load coils, and preferences in the Airside view.
// jsdom has no layout, so client (x·20, y·20) is grid (x, y).
import { fireEvent, render, screen } from '@testing-library/react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { portAnchor } from '../model/geometry'
import { classify } from '../model/pipeTool'
import type { CoilComponent, SystemDescription } from '../model/schema'
import { bindPrefsCss, resetPreferences, usePrefs } from '../prefs/prefs'
import { EMPTY_DOC, selectViewDoc, useFluidStore } from '../store'
import { Canvas } from './Canvas'
import { markerPoints } from './nodes/ConnectorMarkers'

const st = () => useFluidStore.getState()

const airCoil: CoilComponent = {
  id: 'C2',
  type: 'coil',
  name: 'Air coil',
  position: { x: 10, y: 10 },
  airside: { position: { x: 10, y: 30 }, connectors: { sides: 'top-bottom' } },
  parameters: { coil_type: 'air_side', mode: 'cooling', leaving_air_temp_f: 55, nominal: { capacity_btu_hr: 60000, water_gpm: 12, air_cfm: 2500, entering_water_temp_f: 44, entering_air_temp_f: 78 }, configuration: 'counter_flow', r_nominal: 0.6666666666666666, n_w: 0.85, n_a: 0.8 },
}
const directCoil: CoilComponent = {
  id: 'C1',
  type: 'coil',
  name: 'Direct coil',
  position: { x: 30, y: 10 },
  airside: { position: { x: 30, y: 30 } },
  parameters: { coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: 'heating' },
}
const doc = (): SystemDescription => ({
  ...EMPTY_DOC,
  components: [{ id: 'B1', type: 'boiler', position: { x: -10, y: 10 }, parameters: { supply_temp_f: 180 } }, directCoil, airCoil],
  rooms: [{ id: 'R1', name: 'Lounge', position: { x: 50, y: 30 }, parameters: { mode: 'cooling', load_btu_hr: 12000, setpoint_f: 75 } }],
})

const canvas = () => screen.getByTestId('canvas')
const at = (gx: number, gy: number) => ({ clientX: gx * 20, clientY: gy * 20, button: 0 })
const click = (gx: number, gy: number) => {
  fireEvent.pointerDown(canvas(), at(gx, gy))
  fireEvent.pointerUp(canvas(), at(gx, gy))
}
const node = (id: string) => screen.getByTestId(`node-${id}`)
async function mount() {
  const r = render(<Canvas />)
  await screen.findByTestId('pipe-layer')
  await act(async () => {})
  return r
}
const markers = (id: string) => node(id).querySelectorAll('polygon.port-dot')

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
  st().setView('airside')
  st().resetDocument(doc())
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().showNotice(null)
})
afterEach(() => {
  resetPreferences()
  window.localStorage.clear()
})

describe('Airside nodes (AC1)', () => {
  it('a room shows "Room", its name and two markers', async () => {
    await mount()
    const r = node('R1')
    expect(r.querySelector('.node-type')!.textContent).toBe('Room')
    expect(r.querySelector('.node-name')!.textContent).toBe('Lounge')
    expect(markers('R1')).toHaveLength(2)
  })

  it('an Air side coil shows two markers at its airside.connectors spots', async () => {
    await mount()
    expect(node('C2').className).not.toContain('coil-direct-airside')
    const pts = Array.from(markers('C2')).map((p) => p.getAttribute('points'))
    const layout = { sides: 'top-bottom' as const, switched: false }
    expect(pts).toEqual([markerPoints(layout, 'in'), markerPoints(layout, 'out')])
    expect(node('C2').textContent).not.toContain('Direct load')
  })

  // V2.1.1-T1 (R25.2) replaces R20.2's dimmed box: a Direct load coil has no node in the Airside view.
  it('a Direct load coil has no node in the Airside view: no dimmed box, no note', async () => {
    await mount()
    expect(screen.queryByTestId('node-C1')).toBeNull()
    expect(document.querySelector('.coil-direct-airside')).toBeNull()
    expect(screen.queryByText('Direct load')).toBeNull()
  })

  it('in the Water view every coil looks as today', async () => {
    st().setView('water')
    await mount()
    for (const id of ['C1', 'C2']) {
      expect(node(id).className).not.toContain('coil-direct-airside')
      expect(node(id).textContent).not.toContain('Direct load')
      expect(markers(id)).toHaveLength(2)
      expect(node(id).querySelector('.node-type')!.textContent).toBe('coil')
    }
  })
})

describe('Pipe tool port rule (AC3)', () => {
  const view = () => selectViewDoc(st())
  const air = () => view().components.find((c) => c.id === 'C2')!
  const room = () => view().components.find((c) => c.id === 'R1')!

  // V2.1.1-T1 (R25.2): the Direct load coil is not in the Airside view, so no duct end can snap to it.
  it('classify finds no port at the place of a Direct load coil in the Airside view, but finds an Air side coil and a room', async () => {
    expect(view().components.some((c) => c.id === 'C1')).toBe(false)
    const spot = { ...directCoil, position: directCoil.airside.position }
    for (const port of ['in', 'out'] as const) {
      expect(classify(view(), portAnchor(spot, port), 'airside')).not.toMatchObject({ kind: 'port', id: 'C1' })
      expect(classify(view(), portAnchor(air(), port), 'airside')).toMatchObject({ kind: 'port', id: 'C2', port })
      expect(classify(view(), portAnchor(room(), port), 'airside')).toMatchObject({ kind: 'port', id: 'R1', port })
    }
  })

  it('the Duct tool cannot start or end on a Direct load coil: no end snaps to it', async () => {
    await mount()
    st().setTool({ kind: 'pipe', draft: null })
    const p = portAnchor({ ...directCoil, position: directCoil.airside.position }, 'out')
    click(p.x, p.y)
    expect(st().doc.ducts.some((d) => d.a?.id === 'C1' || d.b?.id === 'C1')).toBe(false)
    const draft = (st().tool as { draft: { a?: { id: string } } | null }).draft
    expect(draft?.a?.id).not.toBe('C1')
  })

  it('the Duct tool can start on an Air side coil and end on a room', async () => {
    await mount()
    st().setTool({ kind: 'pipe', draft: null })
    const a = portAnchor(air(), 'out')
    click(a.x, a.y)
    expect((st().tool as { draft: unknown }).draft).not.toBeNull()
    const r = portAnchor(room(), 'in')
    click(r.x, r.y)
    expect(st().doc.ducts[0]).toMatchObject({ a: { id: 'C2', port: 'out' }, b: { id: 'R1', port: 'in' } })
  })

  it('in the Water view the Direct load coil is still connectable', async () => {
    st().setView('water')
    const c = selectViewDoc(st()).components.find((x) => x.id === 'C1')!
    expect(classify(selectViewDoc(st()), portAnchor(c, 'in'), 'water')).toMatchObject({ kind: 'port', id: 'C1' })
  })
})

describe('Preferences apply in the Airside view (AC4)', () => {
  it('label size', async () => {
    const el = document.createElement('div')
    const off = bindPrefsCss(el)
    usePrefs.getState().setPref('labelTextPt', 12)
    expect(el.style.getPropertyValue('--label-font')).toBe('12pt')
    off()
    await mount()
    expect(node('R1').querySelector('.node-label')).toBeInTheDocument()
  })

  it('grid', async () => {
    const { container } = await mount()
    expect(container.querySelector('.react-flow__background')).toBeInTheDocument()
    act(() => usePrefs.getState().setPref('showGrid', false))
    expect(container.querySelector('.react-flow__background')).toBeNull()
  })

  it('default layout for a new room', async () => {
    usePrefs.getState().setPref('defaultLayout', { sides: 'top-bottom', switched: false })
    await mount()
    st().setTool({ kind: 'place', object: 'room' })
    click(70, 50)
    const created = st().doc.rooms.find((r) => r.id !== 'R1')!
    expect(created.connectors).toEqual({ sides: 'top-bottom' })
  })

  it('nudge step', async () => {
    usePrefs.getState().setPref('nudgeStep', 10)
    await mount()
    canvas().focus()
    st().setSelection(['R1'])
    fireEvent.keyDown(canvas(), { key: 'ArrowRight', shiftKey: true })
    expect(st().doc.rooms[0].position).toEqual({ x: 60, y: 30 })
  })
})
