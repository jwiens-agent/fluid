/**
 * `PipeEdge.tsx`: a `step` edge with an arrow marker at the target (section
 * 6 of `docs/PLAN.md`). The marker itself is supplied by React Flow through
 * `markerEnd` (see `PIPE_EDGE_DEFAULTS` in `Canvas.tsx`). The results
 * overlay is added in T12.
 */
import { BaseEdge, getSmoothStepPath, type EdgeProps } from '@xyflow/react'
import '../canvas.css'

export function PipeEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
}: EdgeProps) {
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 0, // a true `step` edge: square corners
  })
  return <BaseEdge id={id} path={path} markerEnd={markerEnd} className="pipe-edge-path" />
}
