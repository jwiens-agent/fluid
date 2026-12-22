/**
 * `Inspector.tsx`: the selected object's id, editable name and parameters
 * (section 6 of `docs/PLAN.md`, PLAN 16.2). With several objects selected it
 * shows "N objects selected" (P2-T15 adds the colour row). After a
 * calculation it also shows the object's results and issues.
 *
 * Typed fields (name and numbers) keep a local draft and save only on Enter
 * or blur (`useDraftField`); an invalid draft is never stored, shows a message
 * and disables Calculate through `invalidFields`. `Details` is keyed on
 * `id + revision`, so the drafts re-sync after undo, redo and load.
 */
import { selectedObjectIds, useFluidStore } from '../store'
import type { SystemDescription } from '../model/schema'
import { unplacedCoils, viewDoc } from '../model/views'
import { hasConnectors, kindOf } from '../model/kinds'
import { deleteSelectionGuarded } from '../canvas/deleteGuard'
import { TypeField } from './TypeField'
import { ColorRow } from './ColorRow'
import { SameTypeView, hasAirSideCoil, sameComponentType } from './SameTypeView'
import type { PipeEnd } from '../model/schema'
import { ConnectorsGroup } from './ConnectorsGroup'
import { ObjectResults } from '../results/ObjectResults'
import './inspector.css'
import { usePrefs } from '../prefs/prefs'
import { useDraftField } from './useDraftField'
import { NAME_MAX_LENGTH, clampName } from './validation'

function endText(e: PipeEnd | undefined): string {
  if (!e) return 'open'
  return e.port ? `${e.id} ${e.port}` : e.id
}

function NameField({ id, name }: { id: string; name: string }) {
  const rename = useFluidStore((s) => s.rename)
  const { inputProps } = useDraftField<string>({
    key: `${id}.name`,
    stored: name,
    parse: (text) => ({ kind: 'ok', value: clampName(text) }),
    apply: (v) => {
      if (v !== name) rename(id, v)
    },
  })
  return (
    <div className="inspector-field">
      <label htmlFor="inspector-name">Name</label>
      <input id="inspector-name" type="text" maxLength={NAME_MAX_LENGTH} {...inputProps} />
    </div>
  )
}

/** The kind's own field group, read from the registry (V2.1.1-T5). */
function KindFields({ id, params, type }: { id: string; params: unknown; type: string }) {
  const Fields = kindOf({ type }).Fields
  return <Fields id={id} params={params} />
}

function Details({ id }: { id: string }) {
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  const result = useFluidStore((s) => s.result)
  // The shown view's objects: in the Airside view rooms are components and ducts are pipes (60.1).
  const vdoc = viewDoc(doc, view)
  // A coil that waits in the view's "Coils (n)" tab has the same fields, but no connectors here (70.1.4).
  const placed = vdoc.components.find((c) => c.id === id)
  const comp = placed ?? unplacedCoils(doc, view).find((c) => c.id === id)
  const obj = comp ?? vdoc.nodes.find((n) => n.id === id) ?? vdoc.pipes.find((p) => p.id === id)
  if (!obj) return null
  const name = obj.name ?? ''
  const pipe = vdoc.pipes.find((p) => p.id === id)
  const pr = result?.results[id]
  const kind = comp ? comp.type : vdoc.nodes.some((n) => n.id === id) ? 'junction' : 'pipe'

  return (
    <div className="inspector">
      <h2 className="inspector-title">{kind}</h2>
      <div className="inspector-field">
        <span className="inspector-label">ID</span>
        <code data-testid="inspector-id">{id}</code>
      </div>
      <NameField id={id} name={name} />
      {placed && <TypeField ids={[id]} type={kindOf(placed).id} />}
      {pipe && (
        <>
          <div className="inspector-field">
            <span className="inspector-label">Ends</span>
            <span data-testid="inspector-ends">
              {endText(pipe.a)} ↔ {endText(pipe.b)}
            </span>
          </div>
          {pr && pr.kind === 'pipe' && (
            <div className="inspector-field" data-testid="inspector-direction">
              Flow direction:{' '}
              {pr.direction === 'a_to_b'
                ? `${endText(pipe.a)} → ${endText(pipe.b)}`
                : `${endText(pipe.b)} → ${endText(pipe.a)}`}
            </div>
          )}
        </>
      )}
      {(comp || pipe) && <ColorRow ids={[id]} current={(comp ?? pipe)?.color ?? undefined} />}
      {placed && hasConnectors(placed, view) && <ConnectorsGroup ids={[id]} />}
      {comp && <KindFields id={id} params={comp.parameters} type={comp.type} />}
      <ObjectResults id={id} />
      <button type="button" className="inspector-delete" onClick={deleteSelectionGuarded}>
        Delete
      </button>
    </div>
  )
}

function MultiView({ ids }: { ids: string[] }) {
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  // The shown view's objects: Airside rooms are components and ducts are pipes (60.1).
  const vdoc = viewDoc(doc, view)
  const waiting = unplacedCoils(doc, view)
  const find = (i: string) =>
    vdoc.components.find((c) => c.id === i) ?? vdoc.pipes.find((p) => p.id === i) ?? waiting.find((c) => c.id === i)
  const colourable = ids.filter((i) => find(i) !== undefined)
  const colours = new Set(colourable.map((i) => find(i)?.color))
  const current = colours.size === 1 ? [...colours][0] : null
  const type = sameComponentType(vdoc as unknown as SystemDescription, ids)
  return (
    <div className="inspector">
      <h2 className="inspector-title" data-testid="inspector-multi">
        {ids.length} objects selected
      </h2>
      {type !== null && <TypeField ids={ids} type={type} />}
      {colourable.length > 0 && <ColorRow ids={colourable} current={current} />}
      <button type="button" className="inspector-delete" onClick={deleteSelectionGuarded}>
        Delete
      </button>
    </div>
  )
}

export function Inspector() {
  const selection = useFluidStore(selectedObjectIds)
  const revision = useFluidStore((s) => s.revision)
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  const units = usePrefs((s) => s.units)
  if (selection.length === 0) {
    return (
      <div className="inspector inspector-empty">
        Select a component, junction or pipe to edit it.
      </div>
    )
  }
  if (selection.length > 1) {
    // One component type (R13): multi-edit; every other multi-selection keeps the count view.
    // Any Air side coil in the selection (a mix, or all Air side) keeps the count view (60.3).
    const shown = viewDoc(doc, view) as unknown as SystemDescription
    if (sameComponentType(shown, selection) !== null && !hasAirSideCoil(shown, selection)) {
      return <SameTypeView key={`${selection.join(',')}:${revision}:${units}`} ids={selection} />
    }
    return <MultiView ids={selection} />
  }
  // key: fresh drafts for each selected object, and after undo/redo/load.
  return <Details key={`${selection[0]}:${revision}:${units}`} id={selection[0]} />
}
