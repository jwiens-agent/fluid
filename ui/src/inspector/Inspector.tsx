/**
 * `Inspector.tsx`: the selected object's id, editable name and parameters
 * (section 6 of `docs/PLAN.md`, PLAN 16.2). With several objects selected it
 * shows "N objects selected" (P2-T15 adds the colour row). After a
 * calculation it also shows the object's results and issues.
 *
 * Numeric fields keep a local draft string (R-VALID ruling, item 5): a valid
 * value is committed to the store, an invalid one shows a message, is NOT
 * committed and is registered in `invalidFields`, which disables Calculate.
 * Edits pass a coalesce key (one undo step per field edit session, E17) and
 * end the session on blur. `Details` is keyed on `id + revision`, so the
 * drafts re-sync after undo, redo and load.
 */
import { useEffect, useState } from 'react'
import { selectedObjectIds, useFluidStore } from '../store'
import type { CoilMode } from '../model/schema'
import { SWATCHES } from '../theme/colors'
import type { PipeEnd } from '../model/schema'
import { ConnectorsGroup } from './ConnectorsGroup'
import { ObjectResults } from '../results/ObjectResults'
import './inspector.css'
import { NAME_MAX_LENGTH, clampName, fieldKey, validateField, type NumericField } from './validation'

/** Colour row: 8 swatches + Default, applied to `ids` (one undo step). */
function ColorRow({ ids, current }: { ids: string[]; current?: string | null }) {
  const setColor = useFluidStore((s) => s.setColor)
  return (
    <div className="inspector-field" role="group" aria-label="Colour">
      <span className="inspector-label">Colour</span>
      <div className="swatch-row">
        {SWATCHES.map((sw) => (
          <button
            key={sw.name}
            type="button"
            className="swatch"
            title={sw.name}
            aria-label={sw.name}
            aria-pressed={current === sw.value}
            style={{ background: sw.value }}
            onClick={() => setColor(ids, sw.value)}
          />
        ))}
        <button
          type="button"
          className="swatch-default"
          aria-pressed={current === undefined}
          onClick={() => setColor(ids, null)}
        >
          Default
        </button>
      </div>
    </div>
  )
}

function endText(e: PipeEnd | undefined): string {
  if (!e) return 'open'
  return e.port ? `${e.id} ${e.port}` : e.id
}

interface NumberFieldProps {
  objectId: string
  field: NumericField
  label: string
  value: number
  onCommit: (value: number, coalesceKey: string) => void
}

function NumberField({ objectId, field, label, value, onCommit }: NumberFieldProps) {
  const setFieldValidity = useFluidStore((s) => s.setFieldValidity)
  const endCoalesce = useFluidStore((s) => s.endCoalesce)
  const [draft, setDraft] = useState(String(value))
  const [error, setError] = useState<string | null>(null)
  const key = fieldKey(objectId, field)
  const inputId = `inspector-${key}`

  // Drop this field's error when it goes away (selection change, delete).
  useEffect(() => () => useFluidStore.getState().setFieldValidity(key, null), [key])

  // Follow external changes to the stored value (e.g. undo) while valid.
  useEffect(() => {
    if (error === null) setDraft((d) => (validateField(field, d).ok && Number(d) === value ? d : String(value)))
  }, [value, error, field])

  const onChange = (text: string) => {
    setDraft(text)
    const r = validateField(field, text)
    if ('value' in r) {
      setError(null)
      setFieldValidity(key, null)
      if (r.value !== value) onCommit(r.value, key)
    } else {
      setError(r.message)
      setFieldValidity(key, r.message)
    }
  }

  return (
    <div className="inspector-field">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        value={draft}
        aria-invalid={error !== null}
        aria-describedby={error ? `${inputId}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={endCoalesce}
      />
      {error && (
        <div id={`${inputId}-error`} role="alert" className="field-error">
          {error}
        </div>
      )}
    </div>
  )
}

function Details({ id }: { id: string }) {
  const doc = useFluidStore((s) => s.doc)
  const rename = useFluidStore((s) => s.rename)
  const updateParameters = useFluidStore((s) => s.updateParameters)
  const deleteSelection = useFluidStore((s) => s.deleteSelection)
  const endCoalesce = useFluidStore((s) => s.endCoalesce)
  const result = useFluidStore((s) => s.result)
  const comp = doc.components.find((c) => c.id === id)
  const obj = comp ?? doc.nodes.find((n) => n.id === id) ?? doc.pipes.find((p) => p.id === id)
  if (!obj) return null
  const name = obj.name ?? ''
  const pipe = doc.pipes.find((p) => p.id === id)
  const pr = result?.results[id]
  const kind = comp ? comp.type : doc.nodes.some((n) => n.id === id) ? 'junction' : 'pipe'

  return (
    <div className="inspector">
      <h2 className="inspector-title">{kind}</h2>
      <div className="inspector-field">
        <span className="inspector-label">ID</span>
        <code data-testid="inspector-id">{id}</code>
      </div>
      <div className="inspector-field">
        <label htmlFor="inspector-name">Name</label>
        <input
          id="inspector-name"
          type="text"
          value={name}
          maxLength={NAME_MAX_LENGTH}
          onChange={(e) => rename(id, clampName(e.target.value), `${id}.name`)}
          onBlur={endCoalesce}
        />
      </div>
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
      {comp && (comp.type === 'boiler' || comp.type === 'chiller') && (
        <NumberField
          objectId={id}
          field="supply_temp_f"
          label="Supply temperature (F)"
          value={comp.parameters.supply_temp_f}
          onCommit={(v, k) => updateParameters(id, { supply_temp_f: v }, k)}
        />
      )}
      {comp && comp.type === 'coil' && (
        <>
          <NumberField
            objectId={id}
            field="load_btu_hr"
            label="Load (BTU/hr)"
            value={comp.parameters.load_btu_hr}
            onCommit={(v, k) => updateParameters(id, { load_btu_hr: v }, k)}
          />
          <NumberField
            objectId={id}
            field="dt_f"
            label="Design dT (F)"
            value={comp.parameters.dt_f}
            onCommit={(v, k) => updateParameters(id, { dt_f: v }, k)}
          />
          <div className="inspector-field">
            <label htmlFor="inspector-mode">Mode</label>
            <select
              id="inspector-mode"
              value={comp.parameters.mode}
              onChange={(e) => updateParameters(id, { mode: e.target.value as CoilMode })}
            >
              <option value="heating">heating</option>
              <option value="cooling">cooling</option>
            </select>
          </div>
        </>
      )}
      {comp && <ConnectorsGroup ids={[id]} />}
      <ObjectResults id={id} />
      <button type="button" className="inspector-delete" onClick={deleteSelection}>
        Delete
      </button>
    </div>
  )
}

function MultiView({ ids }: { ids: string[] }) {
  const doc = useFluidStore((s) => s.doc)
  const removeSelection = useFluidStore((s) => s.deleteSelection)
  const find = (i: string) => doc.components.find((c) => c.id === i) ?? doc.pipes.find((p) => p.id === i)
  const colourable = ids.filter((i) => find(i) !== undefined)
  const colours = new Set(colourable.map((i) => find(i)?.color))
  const current = colours.size === 1 ? [...colours][0] : null
  return (
    <div className="inspector">
      <h2 className="inspector-title" data-testid="inspector-multi">
        {ids.length} objects selected
      </h2>
      {colourable.length > 0 && <ColorRow ids={colourable} current={current} />}
      <button type="button" className="inspector-delete" onClick={removeSelection}>
        Delete
      </button>
    </div>
  )
}

export function Inspector() {
  const selection = useFluidStore(selectedObjectIds)
  const revision = useFluidStore((s) => s.revision)
  if (selection.length === 0) {
    return (
      <div className="inspector inspector-empty">
        Select a component, junction or pipe to edit it.
      </div>
    )
  }
  if (selection.length > 1) return <MultiView ids={selection} />
  // key: fresh drafts for each selected object, and after undo/redo/load.
  return <Details key={`${selection[0]}:${revision}`} id={selection[0]} />
}
