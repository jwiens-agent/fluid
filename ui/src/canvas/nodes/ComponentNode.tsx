/**
 * `ComponentNode.tsx`: the 80x40 node for boiler/chiller/coil, with the `in`
 * handle centred on the left edge and the `out` handle centred on the right
 * edge (section 6 of `docs/PLAN.md`). With the node on a 20 px grid point
 * both handle centres are on grid points too.
 */
import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { FluidNode } from '../../model/serialize'
import '../canvas.css'

export function ComponentNode({ id, type, data, selected }: NodeProps<FluidNode>) {
  const name = (data as { name?: string }).name
  return (
    <div className={`component-node ${type ?? ''}${selected ? ' selected' : ''}`} data-testid={`node-${id}`}>
      <Handle
        id="in"
        type="target"
        position={Position.Left}
        className="fluid-handle"
        aria-label="in"
        title="in"
      />
      <span className="node-type">{type}</span>
      <span className="node-name">{name || id}</span>
      <Handle
        id="out"
        type="source"
        position={Position.Right}
        className="fluid-handle"
        aria-label="out"
        title="out"
      />
    </div>
  )
}
