import { describe, expect, it } from 'vitest'
import {
  CONNECTOR_SIDES,
  DEFAULT_LAYOUT,
  arrangementOf,
  canonicalConnectors,
  layoutOf,
  portSpot,
  spotOffset,
  type ConnectorSides,
  type Side,
} from './connectors'
import { componentBox, portAnchor } from './geometry'
import type { Component } from './schema'

type Row = [ConnectorSides, [number, number, Side], [number, number, Side]]

/** PLAN 24.2, written out literally: [first, second] = [dx, dy, side]. */
const TABLE: Row[] = [
  ['left-right', [-2, 0, 'left'], [2, 0, 'right']],
  ['top-bottom', [0, -1, 'top'], [0, 1, 'bottom']],
  ['top', [-1, -1, 'top'], [1, -1, 'top']],
  ['bottom', [-1, 1, 'bottom'], [1, 1, 'bottom']],
  ['left', [-2, -1, 'left'], [-2, 1, 'left']],
  ['right', [2, -1, 'right'], [2, 1, 'right']],
]

const at = (x: number, y: number, connectors?: Component['connectors']): Pick<Component, 'position' | 'connectors'> =>
  connectors ? { position: { x, y }, connectors } : { position: { x, y } }

describe('CONNECTOR_SIDES', () => {
  it('lists the six layouts in schema order', () => {
    expect([...CONNECTOR_SIDES]).toEqual(['left-right', 'top-bottom', 'top', 'right', 'bottom', 'left'])
  })
})

describe('portSpot: the 24.2 table', () => {
  for (const [sides, first, second] of TABLE) {
    for (const switched of [false, true]) {
      it(`${sides}${switched ? ' switched' : ''}: in/out spots`, () => {
        const c = at(10, 7, { sides, switched })
        const [inSpot, outSpot] = switched ? [second, first] : [first, second]
        expect(portSpot(c, 'in')).toEqual({ point: { x: 10 + inSpot[0], y: 7 + inSpot[1] }, side: inSpot[2] })
        expect(portSpot(c, 'out')).toEqual({ point: { x: 10 + outSpot[0], y: 7 + outSpot[1] }, side: outSpot[2] })
      })
    }
  }

  it('switched: false and switched absent are the same as unswitched', () => {
    for (const sides of CONNECTOR_SIDES) {
      expect(portSpot(at(0, 0, { sides, switched: false }), 'in')).toEqual(portSpot(at(0, 0, { sides }), 'in'))
    }
  })

  it('a component without connectors: in = (x-2, y) left, out = (x+2, y) right', () => {
    expect(portSpot(at(8, 5), 'in')).toEqual({ point: { x: 6, y: 5 }, side: 'left' })
    expect(portSpot(at(8, 5), 'out')).toEqual({ point: { x: 10, y: 5 }, side: 'right' })
    expect(portAnchor(at(8, 5), 'in')).toEqual({ x: 6, y: 5 })
    expect(portAnchor(at(8, 5), 'out')).toEqual({ x: 10, y: 5 })
  })

  it('all 12 spots of one centre are distinct, integer, on the box edge', () => {
    const seen = new Set<string>()
    const box = componentBox(at(3, 4))
    for (const sides of CONNECTOR_SIDES) {
      const pts = (['in', 'out'] as const).map((p) => portSpot(at(3, 4, { sides }), p).point)
      for (const p of pts) {
        seen.add(`${p.x},${p.y}`)
        expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true)
        const onEdge = p.x === box.x || p.x === box.x + box.w || p.y === box.y || p.y === box.y + box.h
        const inside = p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h
        expect(onEdge && inside).toBe(true)
      }
      // The one-sided layouts are 2 cells apart, top-bottom 2, left-right 4 (the table governs; PLAN 24.2's "always 2" is loose for left-right).
      const dist = Math.abs(pts[0].x - pts[1].x) + Math.abs(pts[0].y - pts[1].y)
      expect(dist).toBe(sides === 'left-right' ? 4 : 2)
    }
    // 6 layouts x 2 ports, but no spot is shared between layouts.
    expect(seen.size).toBe(12)
  })

  it('never returns -0', () => {
    for (const sides of CONNECTOR_SIDES) {
      for (const switched of [false, true]) {
        for (const port of ['in', 'out'] as const) {
          const { point } = portSpot(at(0, 0, { sides, switched }), port)
          expect(Object.is(point.x, -0)).toBe(false)
          expect(Object.is(point.y, -0)).toBe(false)
        }
      }
    }
  })

  it('portAnchor is portSpot(...).point', () => {
    for (const sides of CONNECTOR_SIDES) {
      const c = at(-5, 9, { sides, switched: true })
      for (const port of ['in', 'out'] as const) expect(portAnchor(c, port)).toEqual(portSpot(c, port).point)
    }
  })
})

describe('spotOffset', () => {
  it('gives the offset from the centre and the side', () => {
    expect(spotOffset({ sides: 'top', switched: false }, 'in')).toEqual({ dx: -1, dy: -1, side: 'top' })
    expect(spotOffset({ sides: 'top', switched: true }, 'in')).toEqual({ dx: 1, dy: -1, side: 'top' })
    expect(spotOffset(DEFAULT_LAYOUT, 'out')).toEqual({ dx: 2, dy: 0, side: 'right' })
  })
})

describe('layoutOf and canonicalConnectors', () => {
  it('no connectors reads as the default, as a fresh object', () => {
    expect(layoutOf({})).toEqual({ sides: 'left-right', switched: false })
    expect(layoutOf({})).not.toBe(DEFAULT_LAYOUT)
    expect(DEFAULT_LAYOUT).toEqual({ sides: 'left-right', switched: false })
  })

  it('fills in switched', () => {
    expect(layoutOf({ connectors: { sides: 'top' } })).toEqual({ sides: 'top', switched: false })
    expect(layoutOf({ connectors: { sides: 'top', switched: true } })).toEqual({ sides: 'top', switched: true })
  })

  it('a spelled-out default reads as the default', () => {
    expect(layoutOf({ connectors: { sides: 'left-right', switched: false } })).toEqual(DEFAULT_LAYOUT)
    expect(layoutOf({ connectors: { sides: 'left-right' } })).toEqual(DEFAULT_LAYOUT)
  })

  it('canonical form: undefined for the default, switched only when true', () => {
    expect(canonicalConnectors(DEFAULT_LAYOUT)).toBeUndefined()
    expect(canonicalConnectors({ sides: 'left-right', switched: true })).toEqual({ sides: 'left-right', switched: true })
    expect(canonicalConnectors({ sides: 'bottom', switched: false })).toEqual({ sides: 'bottom' })
    const k = canonicalConnectors({ sides: 'bottom', switched: true })
    expect(JSON.stringify(k)).toBe('{"sides":"bottom","switched":true}')
    expect('switched' in (canonicalConnectors({ sides: 'left', switched: false }) as object)).toBe(false)
  })

  it('canonical form round trips through layoutOf for every layout', () => {
    for (const sides of CONNECTOR_SIDES) {
      for (const switched of [false, true]) {
        expect(layoutOf({ connectors: canonicalConnectors({ sides, switched }) })).toEqual({ sides, switched })
      }
    }
  })
})

describe('arrangementOf', () => {
  it('two-sided layouts are opposite, one-sided are same', () => {
    expect(arrangementOf('left-right')).toBe('opposite')
    expect(arrangementOf('top-bottom')).toBe('opposite')
    for (const s of ['top', 'right', 'bottom', 'left'] as const) expect(arrangementOf(s)).toBe('same')
  })
})
