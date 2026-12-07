/**
 * `ComponentNode.tsx`: the 80×40 box for boiler/chiller/coil (PLAN 16.1,
 * 16.8). Display only: React Flow is viewport-only, so there are no handles.
 * The two port anchors are drawn as small dots on the left (`in`) and right
 * (`out`) edge, which sit on grid points. All pointer input is handled by the
 * canvas dispatcher (`canvas/gestures.ts`) from `data-node-id`.
 *
 * The component's colour applies to its outline and type label; the fill
 * stays the theme's. After a calculation the results show in a small block
 * below the box, and errors/warnings give a dashed red/amber halo + tooltip.
 */
import type { NodeProps } from '@xyflow/react'
import { usePrefs } from '../../prefs/prefs'
import { resultLines, useDisplayOptions } from '../../results/format'
import { issueClass, issueTooltip, useObjectResult } from '../../results/issues'
import type { FlowNode } from '../nodes'
import { layoutOf } from '../../model/connectors'
import { ConnectorMarkers } from './ConnectorMarkers'
import '../canvas.css'

export function ComponentNode({ id, data }: NodeProps<FlowNode>) {
  const { result, issues } = useObjectResult(id)
  const showResults = usePrefs((s) => s.showResults)
  const cardValues = usePrefs((s) => s.cardValues)
  const opts = useDisplayOptions()
  if (data.kind !== 'component') return null
  const c = data.component
  const lines = result && showResults ? resultLines(result, opts, cardValues) : []
  const outline = issueClass(issues)
  const style = c.color ? ({ '--component-color': c.color } as React.CSSProperties) : undefined
  return (
    <>
      <div
        className={`component-node ${c.type}${c.color ? ' colored' : ''}${data.selected ? ' selected' : ''}${outline ? ` ${outline}` : ''}`}
        style={style}
        data-testid={`node-${id}`}
        data-node-id={id}
        title={issueTooltip(issues)}
      >
        <ConnectorMarkers layout={layoutOf(c)} />
        <span className="node-label">
          <span className="node-type">{c.type}</span>
          <span className="node-name">{c.name || id}</span>
        </span>
      </div>
      {lines.length > 0 && (
        <div className="node-result" data-testid={`result-${id}`}>
          {lines.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      )}
    </>
  )
}
