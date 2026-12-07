/**
 * `JunctionNode.tsx`: a 20×20 box whose centre is the junction's grid point,
 * drawn as a dot in `--pipe-default` (PLAN 16.1, 16.8). Display only; pointer
 * input is handled by the canvas dispatcher from `data-node-id`. After a
 * calculation the mixed flow and temperature show below the dot.
 */
import type { NodeProps } from '@xyflow/react'
import { usePrefs } from '../../prefs/prefs'
import { resultLines } from '../../results/format'
import { issueClass, issueTooltip, useObjectResult } from '../../results/issues'
import type { FlowNode } from '../nodes'
import '../canvas.css'

export function JunctionNode({ id, data }: NodeProps<FlowNode>) {
  const { result, issues } = useObjectResult(id)
  const showResults = usePrefs((s) => s.showResults)
  const outline = issueClass(issues)
  return (
    <>
      <div
        className={`junction-node${data.selected ? ' selected' : ''}${outline ? ` ${outline}` : ''}`}
        data-testid={`node-${id}`}
        data-node-id={id}
        title={issueTooltip(issues)}
      >
        <span className="junction-dot" />
      </div>
      {result && showResults && (
        <div className="node-result junction-result" data-testid={`result-${id}`}>
          {resultLines(result).map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      )}
    </>
  )
}
