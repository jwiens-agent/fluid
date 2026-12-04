/**
 * `ConnectorMarkers.tsx`: the two port triangles of a component (PLAN 26,
 * SPEC R11). An SVG over the 80 x 40 node box; one `<polygon>` per port,
 * pointing into the box for `in` and out of it for `out`, at the layout's
 * spots. Shared by `ComponentNode` and the placement ghost.
 */
import { DEFAULT_LAYOUT, spotOffset, type Layout, type Side } from '../../model/connectors'
import type { PortName } from '../../model/schema'

const PX_PER_GRID = 20
const LENGTH = 8
const HALF_BASE = 5

/** Outward unit normal of each side, in screen px (y down). */
const NORMAL: Record<Side, { x: number; y: number }> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}

/** The `points` attribute of a port's triangle, in node-local px (PLAN 26). */
export function markerPoints(layout: Layout, port: PortName): string {
  const { dx, dy, side } = spotOffset(layout, port)
  const ax = (dx + 2) * PX_PER_GRID
  const ay = (dy + 1) * PX_PER_GRID
  const n = NORMAL[side]
  const s = port === 'in' ? -1 : 1
  const ux = s * n.x + 0
  const uy = s * n.y + 0
  const vx = -uy + 0
  const vy = ux + 0
  const h = LENGTH / 2
  const pts = [
    [ax + h * ux, ay + h * uy],
    [ax - h * ux + HALF_BASE * vx, ay - h * uy + HALF_BASE * vy],
    [ax - h * ux - HALF_BASE * vx, ay - h * uy - HALF_BASE * vy],
  ]
  return pts.map(([x, y]) => `${x + 0},${y + 0}`).join(' ')
}

export function ConnectorMarkers({ layout = DEFAULT_LAYOUT }: { layout?: Layout }) {
  return (
    <svg className="connector-markers" width={80} height={40}>
      {(['in', 'out'] as const).map((port) => (
        <polygon
          key={port}
          className={`port-dot ${port}`}
          data-port={port}
          aria-label={port}
          points={markerPoints(layout, port)}
          style={{
            fill: 'var(--component-color, var(--node-outline))',
            stroke: 'var(--canvas-bg)',
            strokeWidth: 1,
          }}
        />
      ))}
    </svg>
  )
}
