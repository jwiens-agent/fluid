// V2.1.1-T5 (R26.2, acceptance criterion 1): a room gets the R12 Connectors group, with the same
// pictures and defaults as a boiler. All six `sides` values, switched or not, work on a room with
// ducts and pass the P3-3 (markers) to P3-6 (persistence, via parseDrawing) checks. Each change
// is one undo step. The layout-change rule (cut the end section) is unchanged here (T9 changes it).
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { markerPoints } from '../canvas/nodes/ConnectorMarkers'
import { Canvas } from '../canvas/Canvas'
import { parseDrawing } from '../model/checkDrawing'
import { CONNECTOR_SIDES, layoutOf, portSpot, type ConnectorSides } from '../model/connectors'
import type { SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Inspector } from './Inspector'

const st = () => useFluidStore.getState()

/** An Air side coil C1 (Airside position (20, 30)) -> duct D1 -> room R1 at (50, 30). */
function airDoc(): SystemDescription {
  return {
    ...EMPTY_DOC,
    components: [
      { id: 'B1', type: 'boiler', position: { x: 0, y: 0 }, parameters: { supply_temp_f: 180 } },
      {
        id: 'C1',
        type: 'coil',
        position: { x: 20, y: 0 },
        airside: { position: { x: 20, y: 30 } },
        parameters: {
          coil_type: 'air_side',
          mode: 'cooling',
          leaving_air_temp_f: 55,
          nominal: {
            capacity_btu_hr: 24000,
            water_gpm: 4.8,
            air_cfm: 800,
            entering_water_temp_f: 44,
            entering_air_temp_f: 78,
          },
          configuration: 'counter_flow',
          r_nominal: 2 / 3,
          n_w: 0.85,
          n_a: 0.8,
        },
      },
    ],
    rooms: [
      { id: 'R1', position: { x: 50, y: 30 }, parameters: { mode: 'cooling', load_btu_hr: 12000, setpoint_f: 75 } },
    ],
    ducts: [
      {
        id: 'D1',
        a: { id: 'C1', port: 'out' },
        b: { id: 'R1', port: 'in' },
        route: [
          { x: 22, y: 30 },
          { x: 35, y: 30 },
          { x: 35, y: 32 },
          { x: 48, y: 32 },
          { x: 48, y: 30 },
        ],
      },
    ],
  }
}

const room = () => st().doc.rooms!.find((r) => r.id === 'R1')!
const duct = () => st().doc.ducts!.find((d) => d.id === 'D1')!
const group = () => screen.getByRole('group', { name: 'Connectors' })
const radio = (name: string) => within(group()).getByRole('radio', { name })

const SIDE_LABEL: Record<ConnectorSides, string> = {
  'left-right': 'Horizontal',
  'top-bottom': 'Vertical',
  top: 'Top',
  right: 'Right',
  bottom: 'Bottom',
  left: 'Left',
}

beforeEach(() => {
  window.localStorage.clear()
  st().setView('airside')
  st().resetDocument(airDoc())
  st().setSelection(['R1'])
  st().setTool({ kind: 'select' })
  useFluidStore.setState({ notice: null })
})

describe('a room has the Connectors group (R26.2)', () => {
  it('shows the group with the switch, both arrangements and the sides', () => {
    render(<Inspector />)
    expect(group()).toBeTruthy()
    expect(within(group()).getByLabelText('Switch in/out')).not.toBeChecked()
    expect(radio('Opposite sides').getAttribute('aria-checked')).toBe('true')
    expect(radio('Same side').getAttribute('aria-checked')).toBe('false')
    expect(radio('Horizontal').getAttribute('aria-checked')).toBe('true')
    expect(radio('Vertical').getAttribute('aria-checked')).toBe('false')
  })

  it('shows the same pictures and defaults as a boiler', () => {
    const r = render(<Inspector />)
    const roomHtml = group().innerHTML
    r.unmount()
    act(() => {
      st().setView('water')
      st().setSelection(['B1'])
    })
    render(<Inspector />)
    expect(group().innerHTML).toBe(roomHtml)
  })

  it('the Inspector lists name, colour, Connectors, then the room fields', () => {
    render(<Inspector />)
    const html = document.body.innerHTML
    const at = (s: string) => html.indexOf(s)
    expect(at('inspector-name')).toBeGreaterThan(-1)
    expect(at('Connectors')).toBeGreaterThan(at('inspector-name'))
    expect(at('Sensible load')).toBeGreaterThan(at('Connectors'))
  })

  it('a room with no connectors layout stores no connectors key (the default)', () => {
    expect(room().connectors).toBeUndefined()
  })
})

describe('all six sides, switched or not, on a room with a duct', () => {
  const combos = CONNECTOR_SIDES.flatMap((sides) => [false, true].map((switched) => ({ sides, switched })))

  it.each(combos)('sides $sides, switched $switched: valid, markers right, one undo step each', async ({
    sides,
    switched,
  }) => {
    const user = userEvent.setup()
    render(<Inspector />)
    const startDoc = JSON.stringify(st().doc)
    const before = st().history.past.length
    let steps = 0
    // Every real click is exactly one history entry (a click on a checked choice does nothing).
    const press = async (el: HTMLElement) => {
      if (el.getAttribute('aria-checked') === 'true') return
      const n = st().history.past.length
      await user.click(el)
      expect(st().history.past.length).toBe(n + 1)
      steps += 1
    }
    if (sides !== 'left-right') {
      if (sides === 'top-bottom') await press(radio('Vertical'))
      else {
        await press(radio('Same side'))
        await press(radio(SIDE_LABEL[sides]))
      }
    }
    if (switched) {
      await user.click(within(group()).getByLabelText('Switch in/out'))
      steps += 1
    }
    expect(st().history.past.length).toBe(before + steps)
    expect(layoutOf(room())).toEqual({ sides, switched })
    // P3-6: the document is valid and keeps the exact form through a JSON round trip.
    const parsed = parseDrawing(JSON.parse(JSON.stringify(st().doc)))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(JSON.stringify(parsed.doc)).toBe(JSON.stringify(st().doc))
    // P3-5: a switch swaps the duct end's port; every duct end still sits on a connector of R1 or has none.
    const end = duct().b
    if (end !== undefined) {
      expect(end.id).toBe('R1')
      const first = duct().route[duct().route.length - 1]
      expect(end.port === 'in' || end.port === 'out').toBe(true)
      expect(portSpot(room(), end.port!).point).toEqual(first)
    }
    // Undo every step: the start document comes back exactly.
    for (let i = 0; i < steps; i++) act(() => st().undo())
    expect(JSON.stringify(st().doc)).toBe(startDoc)
  })

  it('one click is one history entry and one undo undoes it', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const before = st().history.past.length
    await user.click(radio('Vertical'))
    expect(st().history.past.length).toBe(before + 1)
    act(() => st().undo())
    expect(st().history.past.length).toBe(before)
    expect(room().connectors).toBeUndefined()
  })

  it('a layout change keeps the duct route, opens the end that lost its connector and shows no notice (R26.2)', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const route = JSON.stringify(duct().route)
    await user.click(radio('Vertical'))
    expect(duct().b).toBeUndefined()
    expect(JSON.stringify(duct().route)).toBe(route)
    expect(st().notice).toBeNull()
  })

  it('a switch alone swaps the duct end to the other port and keeps the route', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const route = JSON.stringify(duct().route)
    await user.click(within(group()).getByLabelText('Switch in/out'))
    expect(duct().b).toEqual({ id: 'R1', port: 'out' })
    expect(JSON.stringify(duct().route)).toBe(route)
  })
})

describe('a room selected next to other rooms (multi-edit)', () => {
  it('two rooms show the Connectors group and change together in one undo step', async () => {
    const doc = airDoc()
    doc.rooms = [...doc.rooms!, { id: 'R2', position: { x: 70, y: 50 }, parameters: doc.rooms![0].parameters }]
    st().resetDocument(doc)
    st().setSelection(['R1', 'R2'])
    const user = userEvent.setup()
    render(<Inspector />)
    const before = st().history.past.length
    await user.click(radio('Vertical'))
    expect(st().history.past.length).toBe(before + 1)
    expect(st().doc.rooms!.map((r) => r.connectors?.sides)).toEqual(['top-bottom', 'top-bottom'])
  })
})

describe('the room node draws the markers of its layout (P3-3)', () => {
  it.each(CONNECTOR_SIDES)('sides %s', async (sides) => {
    st().setSelection([])
    act(() => st().setConnectorLayout(['R1'], { sides }))
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    await act(async () => {})
    const pts = Array.from(screen.getByTestId('node-R1').querySelectorAll('polygon.port-dot')).map((p) =>
      p.getAttribute('points'),
    )
    const layout = layoutOf(room())
    expect(layout.sides).toBe(sides)
    expect(pts).toEqual([markerPoints(layout, 'in'), markerPoints(layout, 'out')])
    fireEvent.pointerDown(screen.getByTestId('canvas'), { clientX: 0, clientY: 0, button: 0 })
  })
})
