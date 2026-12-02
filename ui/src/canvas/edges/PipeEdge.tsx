/**
 * `PipeEdge.tsx`: a `step` edge with an arrow marker at the target (section
 * 6 of `docs/PLAN.md`). The marker itself is supplied by React Flow through
 * `markerEnd` (see `PIPE_EDGE_DEFAULTS` in `Canvas.tsx`). With a result the
 * pipe carries a label (lb/hr, GPM, T), and issues give a red/amber outline.
 *
 * React Flow hands edges the *outer* edge of a left/right handle box. The
 * path is instead anchored to the handle centres, which sit on the grid.
 */
import {
  BaseEdge,
  getSmoothStepPath,
  useInternalNode,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react'
import { pipeLabel } from '../../results/format'
import { issueClass, issueTooltip, useObjectResult } from '../../results/issues'
import '../canvas.css'

/** Centre of a node's handle in flow coordinates, or null if not measured yet. */
export function handleCentre(
  node: InternalNode | undefined,
  kind: 'source' | 'target',
  handleId: string | null | undefined,
): { x: number; y: number } | null {
  const bounds = node?.internals.handleBounds?.[kind]
  if (!node || !bounds) return null
  const h = handleId ? bounds.find((b) => b.id === handleId) : bounds[0]
  if (!h) return null
  const { x, y } = node.internals.positionAbsolute
  return { x: x + h.x + h.width / 2, y: y + h.y + h.height / 2 }
}

export function PipeEdge({
  id,
  source,
  target,
  sourceHandleId,
  targetHandleId,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
}: EdgeProps) {
  const from = handleCentre(useInternalNode(source), 'source', sourceHandleId)
  const to = handleCentre(useInternalNode(target), 'target', targetHandleId)
  const { result, issues } = useObjectResult(id)
  const outline = issueClass(issues)
  const tooltip = issueTooltip(issues)
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX: from?.x ?? sourceX,
    sourceY: from?.y ?? sourceY,
    targetX: to?.x ?? targetX,
    targetY: to?.y ?? targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 0, // a true `step` edge: square corners
  })
  return (
    <>
      {tooltip && <title>{tooltip}</title>}
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={`pipe-edge-path${outline ? ` ${outline}` : ''}`}
      />
      {result && (
        // Plain SVG text with a white halo (no measuring, so it also renders
        // in jsdom). pointer-events are off so the label never blocks a click.
        <text
          className="pipe-label"
          x={labelX}
          y={labelY}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {pipeLabel(result)}
        </text>
      )}
    </>
  )
}
