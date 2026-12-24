/**
 * `ComponentNode.tsx`: the 80×40 box for boiler/chiller/coil (PLAN 16.1,
 * 16.8). Display only: React Flow is viewport-only, so there are no handles.
 * The two port anchors are drawn as small dots on the left (`in`) and right
 * (`out`) edge, which sit on grid points. All pointer input is handled by the
 * canvas dispatcher (`canvas/gestures.ts`) from `data-node-id`.
 *
 * The component's colour applies to its outline and type label; the fill
 * stays the theme's. After a calculation the results show in a small block
 * below the box, with the derived duty of a coil or room as its last line
 * (R31.4; its own preference, so it can also show alone), and errors/warnings give a dashed red/amber halo + tooltip.
 */
import type { NodeProps } from '@xyflow/react'
import { usePrefs } from '../../prefs/prefs'
import { useDuty } from '../../results/duty'
import { formatDuty, resultLines, useDisplayOptions } from '../../results/format'
import { issueClass, issueTooltip, useObjectResult } from '../../results/issues'
import type { FlowNode } from '../nodes'
import { layoutOf } from '../../model/connectors'
import { hasConnectors, kindOf } from '../../model/kinds'
import { useFluidStore } from '../../store'
import { ConnectorMarkers } from './ConnectorMarkers'
import '../canvas.css'

export function ComponentNode({ id, data }: NodeProps<FlowNode>) {
  const { result, issues } = useObjectResult(id)
  const showResults = usePrefs((s) => s.showResults)
  const cardValues = usePrefs((s) => s.cardValues)
  const showDuty = usePrefs((s) => s.showDuty)
  const opts = useDisplayOptions()
  const view = useFluidStore((s) => s.view)
  const duty = useDuty(id, result)
  if (data.kind !== 'component') return null
  const c = data.component
  const outline = issueClass(issues)
  // Airside view (PLAN 60.2): a Direct load coil has no air ports, so it is dimmed, says so, and has no markers.
  const kind = kindOf(c)
  const directAirside = !hasConnectors(c, view)
  // PLAN 60.5: the dimmed Direct load coil shows no card; an Air side coil shows its air values in the Airside view.
  const showCard = showResults && !directAirside
  const lines = result && showCard ? resultLines(result, opts, cardValues, view) : []
  const typeLabel = kind.typeText
  const style = c.color ? ({ '--component-color': c.color } as React.CSSProperties) : undefined
  return (
    <>
      <div
        className={`component-node ${c.type}${directAirside ? ' coil-direct-airside' : ''}${c.color ? ' colored' : ''}${data.selected ? ' selected' : ''}${outline ? ` ${outline}` : ''}`}
        style={style}
        data-testid={`node-${id}`}
        data-node-id={id}
        title={issueTooltip(issues)}
      >
        {!directAirside && <ConnectorMarkers layout={layoutOf(c)} />}
        <span className="node-label">
          <span className="node-type">{typeLabel}</span>
          <span className="node-name">{c.name || id}</span>
          {directAirside && kind.noConnectorsNote && <span className="node-note">{kind.noConnectorsNote}</span>}
        </span>
      </div>
      {lines.length > 0 && (
        <div className="node-result" data-testid={`result-${id}`}>
          {lines.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      )}
      {duty && showCard && showDuty && (
        <div
          className="node-duty"
          data-testid={`duty-${id}`}
          style={{ '--card-lines': lines.length } as React.CSSProperties}
        >
          Duty: {formatDuty(duty)}
        </div>
      )}
    </>
  )
}
