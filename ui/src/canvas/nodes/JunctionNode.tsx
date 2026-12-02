/**
 * `JunctionNode.tsx`: a 20x20 dot drawn centred on a grid point. The Canvas
 * gives junction nodes `origin: [0.5, 0.5]` so the node position *is* that
 * grid point (section 6 of `docs/PLAN.md`). One target and one source
 * handle, both at the centre; the source sits on top so a drag starts a pipe.
 */
import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { FluidNode } from '../../model/serialize'
import '../canvas.css'

export function JunctionNode({ id, selected }: NodeProps<FluidNode>) {
  // React Flow's right-handle class adds translate(50%, -50%) and `right: 0`;
  // override all three so the source centre equals the target centre.
  const centre = { top: '50%', left: '50%', right: 'auto', transform: 'translate(-50%, -50%)' }
  return (
    <div className={`junction-node${selected ? ' selected' : ''}`} data-testid={`node-${id}`}>
      <Handle
        id="in"
        type="target"
        position={Position.Left}
        className="fluid-handle"
        style={centre}
        aria-label="in"
        title="in"
      />
      <Handle
        id="out"
        type="source"
        position={Position.Right}
        className="fluid-handle"
        style={centre}
        aria-label="out"
        title="out"
      />
    </div>
  )
}
