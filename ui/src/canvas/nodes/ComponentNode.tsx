/**
 * `ComponentNode.tsx`: the 80x40 node for boiler/chiller/coil, with the `in`
 * handle centred on the left edge and the `out` handle centred on the right
 * edge (section 6 of `docs/PLAN.md`). With the node on a 20 px grid point
 * both handle centres are on grid points too.
 *
 * After a calculation the node shows its results in a small block below the
 * box (outside it, so the 80x40 size and the handle positions are
 * unchanged), and a red/amber outline plus tooltip for errors/warnings.
 */
import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { FluidNode } from '../../model/serialize'
import { resultLines } from '../../results/format'
import { issueClass, issueTooltip, useObjectResult } from '../../results/issues'
import '../canvas.css'

export function ComponentNode({ id, type, data, selected }: NodeProps<FluidNode>) {
  const name = (data as { name?: string }).name
  const { result, issues } = useObjectResult(id)
  const outline = issueClass(issues)
  return (
    <>
      <div
        className={`component-node ${type ?? ''}${selected ? ' selected' : ''}${outline ? ` ${outline}` : ''}`}
        data-testid={`node-${id}`}
        title={issueTooltip(issues)}
      >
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
      {result && (
        <div className="node-result" data-testid={`result-${id}`}>
          {resultLines(result).map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      )}
    </>
  )
}
