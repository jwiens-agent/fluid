/**
 * `ConnectorPicture.tsx`: a small SVG (about 48 x 28 px) of a component box
 * with both connector markers of one layout (PLAN 27.2). It draws the same
 * triangles as the canvas (`markerPoints`) at a smaller scale. With
 * `layout = null` (a mixed `switched` selection) it shows neutral dots.
 */
import { spotOffset, type Layout } from '../model/connectors'
import { markerPoints } from '../canvas/nodes/ConnectorMarkers'

const PAD = 10

/** The centre of a port's spot in picture px (the 80 x 40 node box, 20 px per grid cell). */
export function pictureAnchor(layout: Layout, port: 'in' | 'out'): { x: number; y: number } {
  const { dx, dy } = spotOffset(layout, port)
  return { x: (dx + 2) * 20 + 0, y: (dy + 1) * 20 + 0 }
}

export function ConnectorPicture({ layout, sides }: { layout: Layout | null; sides: Layout['sides'] }) {
  return (
    <svg
      className="connector-picture"
      width={48}
      height={28}
      viewBox={`${-PAD} ${-PAD} ${80 + 2 * PAD} ${40 + 2 * PAD}`}
      aria-hidden="true"
      focusable="false"
    >
      <rect className="picture-box" x={0} y={0} width={80} height={40} rx={4} />
      {layout
        ? (['in', 'out'] as const).map((port) => (
            <polygon
              key={port}
              className={`picture-marker ${port}`}
              data-port={port}
              points={markerPoints(layout, port)}
            />
          ))
        : (['in', 'out'] as const).map((port) => {
            const a = pictureAnchor({ sides, switched: false }, port)
            return <circle key={port} className="picture-dot" data-port={port} cx={a.x} cy={a.y} r={4} />
          })}
    </svg>
  )
}
