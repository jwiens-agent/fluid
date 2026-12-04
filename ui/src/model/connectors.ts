/**
 * Connector layouts and port spots (PLAN section 24, SPEC R12). Pure.
 *
 * A component's two connectors sit on its 4x2-cell box. The layout is the
 * optional `connectors` field; absent means the default `left-right`, not
 * switched. Every port anchor in the app comes from the spot table below, via
 * `geometry.portAnchor`.
 */
import type { Component, GridPoint, PortName } from './schema'

/** The six `sides` values, in schema order (a test checks this against the schema enum). */
export const CONNECTOR_SIDES = ['left-right', 'top-bottom', 'top', 'right', 'bottom', 'left'] as const
export type ConnectorSides = (typeof CONNECTOR_SIDES)[number]

/** The outward normal of a spot: left (-1, 0), right (+1, 0), top (0, -1), bottom (0, +1). */
export type Side = 'left' | 'right' | 'top' | 'bottom'

/** The `connectors` field as stored in the document (`switched` only when true). */
export type Connectors = NonNullable<Component['connectors']>

/** A complete layout: nothing optional. */
export interface Layout {
  sides: ConnectorSides
  switched: boolean
}

/** The Phase 2 layout: `in` on the left, `out` on the right. */
export const DEFAULT_LAYOUT: Layout = { sides: 'left-right', switched: false }

interface Spot {
  dx: number
  dy: number
  side: Side
}

/** PLAN 24.2: [first, second] spot of each layout, offsets from the box centre. */
const SPOTS: Record<ConnectorSides, readonly [Spot, Spot]> = {
  'left-right': [
    { dx: -2, dy: 0, side: 'left' },
    { dx: 2, dy: 0, side: 'right' },
  ],
  'top-bottom': [
    { dx: 0, dy: -1, side: 'top' },
    { dx: 0, dy: 1, side: 'bottom' },
  ],
  top: [
    { dx: -1, dy: -1, side: 'top' },
    { dx: 1, dy: -1, side: 'top' },
  ],
  bottom: [
    { dx: -1, dy: 1, side: 'bottom' },
    { dx: 1, dy: 1, side: 'bottom' },
  ],
  left: [
    { dx: -2, dy: -1, side: 'left' },
    { dx: -2, dy: 1, side: 'left' },
  ],
  right: [
    { dx: 2, dy: -1, side: 'right' },
    { dx: 2, dy: 1, side: 'right' },
  ],
}

/** The complete layout of a component. A spelled-out default reads as the default. */
export function layoutOf(c: Pick<Component, 'connectors'>): Layout {
  const k = c.connectors
  if (!k) return { ...DEFAULT_LAYOUT }
  return { sides: k.sides, switched: k.switched === true }
}

/** The stored form of a layout: `undefined` for the default, `switched` only when true. */
export function canonicalConnectors(l: Layout): Connectors | undefined {
  if (l.sides === DEFAULT_LAYOUT.sides && !l.switched) return undefined
  return l.switched ? { sides: l.sides, switched: true } : { sides: l.sides }
}

/** Two-sided layouts are "opposite", one-sided layouts are "same". */
export function arrangementOf(sides: ConnectorSides): 'opposite' | 'same' {
  return sides === 'left-right' || sides === 'top-bottom' ? 'opposite' : 'same'
}

/** Offset from the box centre and side of a port, for pictures and ghosts. */
export function spotOffset(l: Layout, port: PortName): { dx: number; dy: number; side: Side } {
  const [first, second] = SPOTS[l.sides]
  // Unswitched: in = first, out = second. Switched: the other way round.
  const spot = (port === 'in') !== l.switched ? first : second
  return { dx: spot.dx, dy: spot.dy, side: spot.side }
}

/** The grid point and side of a component's port. */
export function portSpot(
  c: Pick<Component, 'position' | 'connectors'>,
  port: PortName,
): { point: GridPoint; side: Side } {
  const o = spotOffset(layoutOf(c), port)
  // `+ 0` turns -0 into 0, so a coordinate is never -0.
  const point: GridPoint = { x: c.position.x + o.dx + 0, y: c.position.y + o.dy + 0 }
  return { point, side: o.side }
}
