/**
 * The selection box drawn while a box gesture is running (PLAN 16.3). Mounted
 * by the Canvas inside the viewport portal, in flow px. Renders nothing when
 * no box gesture is running.
 */
import { GRID } from '../../model/defaults'
import { useFluidStore } from '../../store'

export function BoxOverlay() {
  const g = useFluidStore((s) => s.gesture)
  if (g === null || g.kind !== 'box') return null
  const left = Math.min(g.from.x, g.to.x) * GRID
  const top = Math.min(g.from.y, g.to.y) * GRID
  const width = Math.abs(g.to.x - g.from.x) * GRID
  const height = Math.abs(g.to.y - g.from.y) * GRID
  return (
    <div
      className="box-overlay"
      data-testid="box-overlay"
      style={{
        position: 'absolute',
        left,
        top,
        width,
        height,
        boxSizing: 'border-box',
        border: '1px solid var(--accent)',
        background: 'var(--accent-ring)',
        pointerEvents: 'none',
      }}
    />
  )
}
