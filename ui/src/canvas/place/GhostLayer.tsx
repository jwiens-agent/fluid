/**
 * The translucent placement ghost that follows the pointer (PLAN 16.11).
 * Mounted by the Canvas inside the viewport portal, in flow px. Also installs
 * the Esc listener that cancels a pending placement. Owned by P2-T11.
 */
import { useEffect } from 'react'
import { GRID } from '../../model/defaults'
import { kindOf } from '../../model/kinds'
import { layoutWhenPlaced } from '../../model/ops'
import { unplacedCoils } from '../../model/views'
import { usePrefs } from '../../prefs/prefs'
import { useFluidStore } from '../../store'
import { isEditableTarget } from '../gestures'
import { COMPONENT_PX, JUNCTION_PX } from '../nodes'
import { ConnectorMarkers } from '../nodes/ConnectorMarkers'
import { cancelPlacement } from './placeTool'
import '../canvas.css'

export function GhostLayer() {
  const tool = useFluidStore((s) => s.tool)
  const pointer = useFluidStore((s) => s.pointer)
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  const defaultLayout = usePrefs((s) => s.defaultLayout)
  const placing = tool.kind === 'place'

  useEffect(() => {
    if (!placing) return
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || isEditableTarget(ev.target)) return
      if (cancelPlacement()) ev.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [placing])

  if (tool.kind !== 'place' || pointer === null) return null
  const coil = tool.coilId === undefined ? undefined : unplacedCoils(doc, view).find((c) => c.id === tool.coilId)
  const layout = coil === undefined ? defaultLayout : layoutWhenPlaced(coil, view, defaultLayout)
  const isJunction = tool.object === 'junction'
  const w = isJunction ? JUNCTION_PX : COMPONENT_PX.w
  const h = isJunction ? JUNCTION_PX : COMPONENT_PX.h
  // The object's centre sits on the grid point.
  const style = { left: pointer.x * GRID - w / 2, top: pointer.y * GRID - h / 2, width: w, height: h }
  return (
    <div
      className={`placement-ghost ${isJunction ? 'junction' : tool.object}`}
      data-testid="placement-ghost"
      data-object={tool.object}
      style={style}
      aria-hidden="true"
    >
      {isJunction ? (
        <span className="junction-dot" />
      ) : (
        <>
          <ConnectorMarkers layout={layout} />
          <span className="node-label">
            <span className="node-type">{kindOf({ type: tool.object }).typeText}</span>
          </span>
        </>
      )}
    </div>
  )
}
