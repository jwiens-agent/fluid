import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Inspector } from './Inspector'
import { ConnectorsGroup } from './ConnectorsGroup'
import { pictureAnchor } from './ConnectorPicture'
import { markerPoints } from '../canvas/nodes/ConnectorMarkers'
import { EMPTY_DOC, useFluidStore } from '../store'
import { layoutOf, spotOffset, type ConnectorSides } from '../model/connectors'
import { portAnchor } from '../model/geometry'
import type { SystemDescription } from '../model/schema'

const st = () => useFluidStore.getState()
const layoutOfId = (id: string) => layoutOf(st().doc.components.find((c) => c.id === id)!)

let boiler = ''
let coil = ''
let chiller = ''

/** boiler(out) -> 4 sections -> coil(in); a one-segment pipe is not used here. */
function setup() {
  st().resetDocument(EMPTY_DOC)
  boiler = st().addObject('boiler', { x: 0, y: 0 })
  coil = st().addObject('coil', { x: 20, y: 0 })
  chiller = st().addObject('chiller', { x: 40, y: 10 })
  const doc: SystemDescription = {
    ...st().doc,
    pipes: [
      {
        id: 'P1',
        a: { id: boiler, port: 'out' },
        b: { id: coil, port: 'in' },
        route: [
          { x: 2, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 4 },
          { x: 18, y: 4 },
          { x: 18, y: 0 },
        ],
      },
    ],
  }
  st().resetDocument(doc)
  st().setSelection([])
  useFluidStore.setState({ notice: null })
}

beforeEach(setup)

const group = () => screen.getByRole('group', { name: 'Connectors' })
const radio = (name: string) => within(group()).getByRole('radio', { name })
const checked = (name: string) => radio(name).getAttribute('aria-checked') === 'true'
const pasts = () => st().history.past.length

describe('Connectors group: shown for components only', () => {
  it.each(['boiler', 'chiller', 'coil'] as const)('shows for a %s', (type) => {
    const id = { boiler, chiller, coil }[type]
    act(() => st().select(id))
    render(<Inspector />)
    expect(group()).toBeTruthy()
  })

  it('is not shown for a pipe or a junction', () => {
    act(() => st().select('P1'))
    const { unmount } = render(<Inspector />)
    expect(screen.queryByRole('group', { name: 'Connectors' })).toBeNull()
    unmount()
  })
})

describe('Connectors group: controls (P3-4)', () => {
  it('default layout: switch off, Opposite sides and Horizontal checked, two side pictures', () => {
    act(() => st().select(boiler))
    render(<Inspector />)
    expect((within(group()).getByLabelText('Switch in/out') as HTMLInputElement).checked).toBe(false)
    expect(checked('Opposite sides')).toBe(true)
    expect(checked('Same side')).toBe(false)
    const sides = within(group()).getByRole('radiogroup', { name: 'Sides' })
    expect(within(sides).getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual([
      'Horizontal',
      'Vertical',
    ])
    expect(checked('Horizontal')).toBe(true)
    expect(checked('Vertical')).toBe(false)
  })

  it('same side shows four pictures and exactly one is checked', async () => {
    const user = userEvent.setup()
    act(() => st().select(coil))
    render(<Inspector />)
    await user.click(radio('Same side'))
    expect(layoutOfId(coil).sides).toBe('left')
    expect(checked('Same side')).toBe(true)
    expect(checked('Opposite sides')).toBe(false)
    const sides = within(group()).getByRole('radiogroup', { name: 'Sides' })
    expect(within(sides).getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual([
      'Top',
      'Right',
      'Bottom',
      'Left',
    ])
    expect(within(sides).getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1)
    expect(checked('Left')).toBe(true)
    await user.click(radio('Top'))
    expect(layoutOfId(coil).sides).toBe('top')
    expect(checked('Top')).toBe(true)
    await user.click(radio('Opposite sides'))
    expect(layoutOfId(coil).sides).toBe('top-bottom')
    expect(checked('Vertical')).toBe(true)
  })

  it('every side choice sets that layout', async () => {
    const user = userEvent.setup()
    act(() => st().select(chiller))
    render(<Inspector />)
    await user.click(radio('Vertical'))
    expect(layoutOfId(chiller).sides).toBe('top-bottom')
    await user.click(radio('Horizontal'))
    expect(layoutOfId(chiller).sides).toBe('left-right')
    await user.click(radio('Same side'))
    for (const [label, sides] of [
      ['Top', 'top'],
      ['Right', 'right'],
      ['Bottom', 'bottom'],
      ['Left', 'left'],
    ] as [string, ConnectorSides][]) {
      await user.click(radio(label))
      expect(layoutOfId(chiller).sides).toBe(sides)
    }
  })

  it('clicking the current choice changes nothing and adds no undo step', async () => {
    const user = userEvent.setup()
    act(() => st().select(chiller))
    render(<Inspector />)
    const before = pasts()
    await user.click(radio('Opposite sides'))
    await user.click(radio('Horizontal'))
    expect(pasts()).toBe(before)
  })

  it('pictures show the in/out markers of the layout they would produce and follow the switch', async () => {
    const user = userEvent.setup()
    act(() => st().select(chiller))
    render(<Inspector />)
    const pts = (name: string, port: string) =>
      radio(name).querySelector(`polygon[data-port="${port}"]`)!.getAttribute('points')
    expect(pts('Vertical', 'in')).toBe(markerPoints({ sides: 'top-bottom', switched: false }, 'in'))
    expect(pts('Vertical', 'out')).toBe(markerPoints({ sides: 'top-bottom', switched: false }, 'out'))
    expect(pts('Same side', 'in')).toBe(markerPoints({ sides: 'left', switched: false }, 'in'))
    await user.click(within(group()).getByLabelText('Switch in/out'))
    expect(layoutOfId(chiller).switched).toBe(true)
    expect(pts('Vertical', 'in')).toBe(markerPoints({ sides: 'top-bottom', switched: true }, 'in'))
    expect(pts('Vertical', 'in')).not.toBe(markerPoints({ sides: 'top-bottom', switched: false }, 'in'))
    expect(pts('Horizontal', 'out')).toBe(markerPoints({ sides: 'left-right', switched: true }, 'out'))
  })

  it('picture geometry: anchors are the documented grid points for every layout', () => {
    const sides: ConnectorSides[] = ['left-right', 'top-bottom', 'top', 'right', 'bottom', 'left']
    for (const s of sides) {
      for (const switched of [false, true]) {
        for (const port of ['in', 'out'] as const) {
          const l = { sides: s, switched }
          const a = pictureAnchor(l, port)
          const o = spotOffset(l, port)
          expect(a).toEqual({ x: (o.dx + 2) * 20, y: (o.dy + 1) * 20 })
          // same spot the canvas uses for a component at (5, 5)
          const p = portAnchor({ position: { x: 5, y: 5 }, connectors: switched ? { sides: s, switched } : { sides: s } }, port)
          expect(p).toEqual({ x: 5 + o.dx, y: 5 + o.dy })
        }
      }
    }
  })
})

describe('Connectors group: switch vs side change (P3-5)', () => {
  it('switch keeps pipes attached at the same spot and the Inspector reads the other port; one undo', async () => {
    const user = userEvent.setup()
    act(() => st().select(boiler))
    render(<Inspector />)
    const before = pasts()
    await user.click(within(group()).getByLabelText('Switch in/out'))
    expect(pasts()).toBe(before + 1)
    const p = st().doc.pipes[0]
    expect(p.a).toEqual({ id: boiler, port: 'in' })
    expect(p.route).toHaveLength(5)
    const comp = st().doc.components.find((c) => c.id === boiler)!
    expect(portAnchor(comp, 'in')).toEqual(p.route[0])
    expect(st().notice).toBeNull()
    act(() => st().undo())
    expect(st().doc.pipes[0].a).toEqual({ id: boiler, port: 'out' })
    expect(layoutOfId(boiler).switched).toBe(false)
  })

  it('inspector pipe ends read the other port after the switch', async () => {
    const user = userEvent.setup()
    act(() => st().select(boiler))
    const { unmount } = render(<Inspector />)
    await user.click(within(group()).getByLabelText('Switch in/out'))
    unmount()
    act(() => st().select('P1'))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-ends').textContent).toContain(`${boiler} in`)
  })

  it('a side change leaves every route in place, opens the end that lost its connector, shows no notice, one undo (R26.2)', async () => {
    const user = userEvent.setup()
    act(() => st().select(boiler))
    render(<Inspector />)
    const before = pasts()
    const route = st().doc.pipes[0].route
    await user.click(radio('Vertical'))
    expect(pasts()).toBe(before + 1)
    const p = st().doc.pipes[0]
    expect(p.a).toBeUndefined()
    expect(p.b).toEqual({ id: coil, port: 'in' })
    expect(p.route).toEqual(route)
    expect(st().notice).toBeNull()
    act(() => st().undo())
    expect(st().doc.pipes[0].a).toEqual({ id: boiler, port: 'out' })
    expect(st().doc.pipes[0].route).toEqual(route)
    expect(layoutOfId(boiler).sides).toBe('left-right')
  })

  it('an arrangement change also keeps the route, opens the end and shows no notice', async () => {
    const user = userEvent.setup()
    act(() => st().select(coil))
    render(<Inspector />)
    const route = st().doc.pipes[0].route
    await user.click(radio('Same side'))
    expect(st().notice).toBeNull()
    expect(st().doc.pipes[0].route).toEqual(route)
    expect(st().doc.pipes[0].b).toBeUndefined()
    expect(st().doc.pipes[0].a).toEqual({ id: boiler, port: 'out' })
  })

  it('a component without pipes changes with no notice', async () => {
    const user = userEvent.setup()
    act(() => st().select(chiller))
    render(<Inspector />)
    await user.click(radio('Vertical'))
    expect(st().notice).toBeNull()
  })
})

describe('Connectors group: mixed selection (for P3-T9)', () => {
  function mixed() {
    act(() => {
      st().setConnectorLayout([boiler], { switched: true })
      st().setConnectorLayout([coil], { sides: 'top' })
    })
  }

  it('mixed switch: indeterminate, neutral dots, a click sets all checked', async () => {
    const user = userEvent.setup()
    act(() => st().setConnectorLayout([boiler], { switched: true }))
    render(<ConnectorsGroup ids={[boiler, coil]} />)
    const cb = within(group()).getByLabelText('Switch in/out') as HTMLInputElement
    expect(cb.indeterminate).toBe(true)
    expect(cb.checked).toBe(false)
    expect(group().querySelectorAll('polygon')).toHaveLength(0)
    expect(group().querySelectorAll('circle.picture-dot').length).toBeGreaterThan(0)
    await user.click(cb)
    expect(layoutOfId(boiler).switched).toBe(true)
    expect(layoutOfId(coil).switched).toBe(true)
    expect(cb.indeterminate).toBe(false)
    expect(cb.checked).toBe(true)
  })

  it('mixed arrangement: none checked, Sides row hidden', () => {
    mixed()
    render(<ConnectorsGroup ids={[boiler, coil]} />)
    expect(checked('Opposite sides')).toBe(false)
    expect(checked('Same side')).toBe(false)
    expect(within(group()).queryByRole('radiogroup', { name: 'Sides' })).toBeNull()
  })

  it('same arrangement, different sides: Sides row shown, none checked', () => {
    act(() => {
      st().setConnectorLayout([boiler], { sides: 'top-bottom' })
    })
    render(<ConnectorsGroup ids={[boiler, coil]} />)
    expect(checked('Opposite sides')).toBe(true)
    const sides = within(group()).getByRole('radiogroup', { name: 'Sides' })
    expect(within(sides).getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true)
  })

  it('one click on a multi selection is one undo step', async () => {
    const user = userEvent.setup()
    render(<ConnectorsGroup ids={[boiler, coil]} />)
    const before = pasts()
    await user.click(radio('Vertical'))
    expect(pasts()).toBe(before + 1)
    expect(layoutOfId(boiler).sides).toBe('top-bottom')
    expect(layoutOfId(coil).sides).toBe('top-bottom')
    act(() => st().undo())
    expect(layoutOfId(boiler).sides).toBe('left-right')
    expect(layoutOfId(coil).sides).toBe('left-right')
  })
})
