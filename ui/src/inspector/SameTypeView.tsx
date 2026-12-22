/**
 * `SameTypeView.tsx`: multi-edit of one component type (SPEC R13, PLAN 28,
 * 60.3). Shown when two or more selected objects are all components of one
 * type: boilers, chillers, Direct load coils, or rooms (Airside view). The
 * type's own fields come from its registry entry (`kind.MultiFields`,
 * V2.1.1-T5); the colour row and the Connectors group are shared. Each field
 * shows the shared value, or an empty "mixed" field. One committed edit
 * sets the value on every selected component as one undo step; invalid drafts
 * are never committed and keep Calculate disabled (commit on Enter or blur
 * only, `useDraftField`). Name and id are not shown.
 */
import { useFluidStore } from '../store'
import type { SystemDescription } from '../model/schema'
import { viewDoc } from '../model/views'
import { hasConnectors, isCoil, isCoilOfType, kindOf, type KindId } from '../model/kinds'
import { deleteSelectionGuarded } from '../canvas/deleteGuard'
import { TypeField } from './TypeField'
import { ColorRow } from './ColorRow'
import { ConnectorsGroup } from './ConnectorsGroup'
import './inspector.css'

type ViewComp = { id: string; type: string; parameters: Record<string, unknown> }

/** The components of `ids` in a view document, or null when any id is not a component. */
function viewComponents(doc: SystemDescription, ids: readonly string[]): ViewComp[] | null {
  const all = doc.components as unknown as ViewComp[]
  const found = ids.map((id) => all.find((x) => x.id === id))
  return found.every((c) => c !== undefined) ? (found as ViewComp[]) : null
}

/** The shared component type of `ids`, or null if any id is not a component or the types differ. */
export function sameComponentType(doc: SystemDescription, ids: readonly string[]): KindId | null {
  const comps = viewComponents(doc, ids)
  if (!comps || comps.length === 0) return null
  return comps.every((c) => c.type === comps[0].type) ? kindOf(comps[0]).id : null
}

/** True when `ids` are coils of both types, Direct load and Air side (a mixed selection, 60.3). */
export function mixedCoilTypes(doc: SystemDescription, ids: readonly string[]): boolean {
  const comps = viewComponents(doc, ids)
  if (!comps) return false
  const types = new Set(comps.filter(isCoil).map((c) => c.parameters.coil_type))
  return types.size > 1
}

/** True when any of `ids` is an Air side coil: such a selection is never edited together (60.3). */
export function hasAirSideCoil(doc: SystemDescription, ids: readonly string[]): boolean {
  const comps = viewComponents(doc, ids)
  if (!comps) return false
  return comps.some((c) => isCoilOfType(c, 'air_side'))
}

export function SameTypeView({ ids }: { ids: string[] }) {
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  const shown = viewDoc(doc, view) as unknown as SystemDescription
  const type = sameComponentType(shown, ids)
  const comps = viewComponents(shown, ids)
  if (type === null || comps === null || comps.length === 0) return null
  const kind = kindOf({ type })

  const colours = new Set(comps.map((c) => (c as { color?: string }).color))
  const colour = colours.size === 1 ? [...colours][0] : null

  return (
    <div className="inspector">
      <h2 className="inspector-title" data-testid="inspector-multi">
        {comps.length} {kind.plural} selected
      </h2>
      <TypeField ids={ids} type={type} />
      <ColorRow ids={ids} current={colour} />
      {comps.every((c) => hasConnectors(c, view)) && <ConnectorsGroup ids={ids} />}
      <kind.MultiFields ids={ids} params={comps.map((c) => c.parameters)} />
      <button type="button" className="inspector-delete" onClick={deleteSelectionGuarded}>
        Delete
      </button>
    </div>
  )
}
