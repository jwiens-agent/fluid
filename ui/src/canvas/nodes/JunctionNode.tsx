/**
 * `JunctionNode.tsx`: a 20×20 box whose centre is the junction's grid point,
 * drawn as a dot in `--pipe-default` (PLAN 16.1, 16.8). Display only; pointer
 * input is handled by the canvas dispatcher from `data-node-id`. After a
 * calculation the mixed flow and temperature show below the dot.
 */
import type { NodeProps } from '@xyflow/react'
import { usePrefs } from '../../prefs/prefs'
import { resultLines, useDisplayOptions } from '../../results/format'
import { issueClass, issueTooltip, useObjectResult } from '../../results/issues'
import { useFluidStore } from '../../store'
import type { FlowNode } from '../nodes'
import '../canvas.css'

export function JunctionNode({ id, data }: NodeProps<FlowNode>) {
  const { result, issues } = useObjectResult(id)
  const showResults = usePrefs((s) => s.showResults)
  const cardValues = usePrefs((s) => s.cardValues)
  const opts = useDisplayOptions()
  const view = useFluidStore((s) => s.view)
  const duct = view === 'airside'
  const lines = result && showResults ? resultLines(result, opts, cardValues, view) : []
  const outline = issueClass(issues)
  return (
    <>
      <div
        className={`junction-node${duct ? ' duct-junction' : ''}${data.selected ? ' selected' : ''}${outline ? ` ${outline}` : ''}`}
        data-testid={`node-${id}`}
        data-node-id={id}
        title={issueTooltip(issues)}
      >
        <span className="junction-dot" />
      </div>
      {lines.length > 0 && (
        <div className="node-result junction-result" data-testid={`result-${id}`}>
          {lines.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      )}
    </>
  )
}
