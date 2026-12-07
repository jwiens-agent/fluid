// P3.2-T8: default connector layout for new components (PLAN 47.1, SPEC R17.8).
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { CONNECTOR_SIDES, DEFAULT_LAYOUT, canonicalConnectors, layoutOf, type Layout } from '../../model/connectors'
import { addObject } from '../../model/ops'
import { DEFAULT_PREFERENCES, resetPreferences, usePrefs } from '../../prefs/prefs'
import { EMPTY_DOC, useFluidStore, type Tool } from '../../store'
import { Canvas } from '../Canvas'
import { markerPoints } from '../nodes/ConnectorMarkers'
import { Palette } from '../Palette'

const st = () => useFluidStore.getState()
const SELECT: Tool = { kind: 'select' }
const ALL_LAYOUTS: Layout[] = CONNECTOR_SIDES.flatMap((sides) => [
  { sides, switched: false },
  { sides, switched: true },
])

describe('addObject with a layout (model)', () => {
  it('there are 12 layouts and each is stored as canonicalConnectors(L)', () => {
    expect(ALL_LAYOUTS).toHaveLength(12)
    for (const L of ALL_LAYOUTS) {
      const r = addObject(EMPTY_DOC, 'coil', { x: 5, y: 5 }, L)
      expect(r).not.toBeNull()
      const c = r!.doc.components[0]
      expect(c.connectors).toEqual(canonicalConnectors(L))
      expect(layoutOf(c)).toEqual(L)
    }
  })

  it('the default layout or none stores no connectors key and the JSON equals today', () => {
    const today = JSON.stringify(addObject(EMPTY_DOC, 'boiler', { x: 5, y: 5 })!.doc)
    for (const L of [undefined, DEFAULT_LAYOUT, { ...DEFAULT_LAYOUT }]) {
      const doc = addObject(EMPTY_DOC, 'boiler', { x: 5, y: 5 }, L)!.doc
      expect('connectors' in doc.components[0]).toBe(false)
      expect(JSON.stringify(doc)).toBe(today)
    }
  })

  it('a junction ignores the layout', () => {
    const a = addObject(EMPTY_DOC, 'junction', { x: 1, y: 2 })!.doc
    const b = addObject(EMPTY_DOC, 'junction', { x: 1, y: 2 }, { sides: 'top', switched: true })!.doc
    expect(JSON.stringify(b)).toBe(JSON.stringify(a))
  })

  it('R-VALID still gates placement for any layout: no point exists where only the layout is refused', () => {
    // parseDrawing checks positions, not port spots, so the gate is the same for every layout.
    for (const L of [
      DEFAULT_LAYOUT,
      { sides: 'bottom', switched: true } as Layout,
      { sides: 'right', switched: false } as Layout,
    ]) {
      // Control: the edge is accepted.
      expect(addObject(EMPTY_DOC, 'chiller', { x: 1000000, y: 1000000 }, L)).not.toBeNull()
      expect(addObject(EMPTY_DOC, 'chiller', { x: -1000000, y: -1000000 }, L)).not.toBeNull()
      // One past the edge is refused.
      expect(addObject(EMPTY_DOC, 'chiller', { x: 1000001, y: 0 }, L)).toBeNull()
      expect(addObject(EMPTY_DOC, 'chiller', { x: 0, y: -1000001 }, L)).toBeNull()
    }
  })
})

describe('placement tool and ghost', () => {
  beforeEach(() => {
    resetPreferences()
    st().resetDocument(EMPTY_DOC)
    st().setTool(SELECT)
    st().setGesture(null)
    st().setPointer(null)
    st().showNotice(null)
  })

  const canvas = () => screen.getByTestId('canvas')
  const at = (gx: number, gy: number) => ({
    clientX: gx * 20,
    clientY: gy * 20,
    button: 0,
  })
  const click = (gx: number, gy: number) => {
    fireEvent.pointerDown(canvas(), at(gx, gy))
    fireEvent.pointerUp(canvas(), at(gx, gy))
  }
  const mount = () =>
    render(
      <>
        <Palette />
        <Canvas />
      </>,
    )
  const setLayout = (l: Layout) => act(() => usePrefs.getState().setPref('defaultLayout', l))

  it('boiler, chiller and coil are placed with the preferred layout, one undo step each', () => {
    const L: Layout = { sides: 'top', switched: true }
    setLayout(L)
    mount()
    const types = ['boiler', 'chiller', 'coil'] as const
    types.forEach((t, i) => {
      act(() => st().setTool({ kind: 'place', object: t }))
      click(10 + i * 10, 10)
      expect(st().doc.components).toHaveLength(i + 1)
      expect(st().doc.components[i].type).toBe(t)
      expect(st().doc.components[i].connectors).toEqual({
        sides: 'top',
        switched: true,
      })
    })
    for (let n = 3; n > 0; n--) {
      act(() => st().undo())
      expect(st().doc.components).toHaveLength(n - 1)
    }
  })

  it('with the default preference a placed component has no connectors key', () => {
    mount()
    act(() => st().setTool({ kind: 'place', object: 'boiler' }))
    click(10, 10)
    expect('connectors' in st().doc.components[0]).toBe(false)
  })

  it('the ghost markers equal markerPoints for the layout and the ghost has a .node-label', () => {
    const L: Layout = { sides: 'top', switched: true }
    setLayout(L)
    mount()
    act(() => st().setTool({ kind: 'place', object: 'coil' }))
    act(() => st().setPointer({ x: 8, y: 8 }))
    const ghost = screen.getByTestId('placement-ghost')
    for (const port of ['in', 'out'] as const) {
      expect(ghost.querySelector(`polygon[data-port="${port}"]`)!.getAttribute('points')).toBe(markerPoints(L, port))
    }
    expect(ghost.querySelectorAll(':scope > .node-label')).toHaveLength(1)
    expect(ghost.querySelector('.node-label .node-type')!.textContent).toBe('coil')
    // The ghost follows a later preference change.
    const L2: Layout = { sides: 'right', switched: false }
    setLayout(L2)
    expect(screen.getByTestId('placement-ghost').querySelector('polygon[data-port="in"]')!.getAttribute('points')).toBe(
      markerPoints(L2, 'in'),
    )
  })

  it("paste keeps each component's own layout whatever the preference", () => {
    mount()
    // A default-layout component and a `right` component, both copied.
    let doc = addObject(EMPTY_DOC, 'boiler', { x: 5, y: 5 })!.doc
    doc = addObject(doc, 'chiller', { x: 20, y: 5 }, { sides: 'right', switched: false })!.doc
    act(() => st().resetDocument(doc))
    setLayout({ sides: 'bottom', switched: true })
    act(() => st().select('B1'))
    act(() => st().selectAdd(['CH1']))
    act(() => st().copy())
    act(() => st().paste({ x: 40, y: 40 }))
    const comps = st().doc.components
    expect(comps).toHaveLength(4)
    const pastedBoiler = comps.find((c) => c.id !== 'B1' && c.type === 'boiler')!
    const pastedChiller = comps.find((c) => c.id !== 'CH1' && c.type === 'chiller')!
    expect('connectors' in pastedBoiler).toBe(false)
    expect(pastedChiller.connectors).toEqual({ sides: 'right' })
  })

  it('changing the preference does not change the document', () => {
    mount()
    act(() => st().setTool({ kind: 'place', object: 'boiler' }))
    click(10, 10)
    const before = st().doc
    const json = JSON.stringify(before)
    setLayout({ sides: 'left', switched: true })
    expect(st().doc).toBe(before)
    expect(JSON.stringify(st().doc)).toBe(json)
    resetPreferences()
    expect(usePrefs.getState().defaultLayout).toEqual(DEFAULT_PREFERENCES.defaultLayout)
    expect(st().doc).toBe(before)
  })
})
