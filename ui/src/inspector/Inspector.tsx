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
import { useFluidStore } from '../store'
import type { CoilMode } from '../model/schema'
import { ObjectResults } from '../results/ObjectResults'
import './inspector.css'
import { NAME_MAX_LENGTH, clampName, fieldKey, validateField, type NumericField } from './validation'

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
  const comp = doc.components.find((c) => c.id === id)
  const obj = comp ?? doc.nodes.find((n) => n.id === id) ?? doc.pipes.find((p) => p.id === id)
  if (!obj) return null
  const name = obj.name ?? ''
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
      <ObjectResults id={id} />
      <button type="button" className="inspector-delete" onClick={deleteSelection}>
        Delete
      </button>
    </div>
  )
}

export function Inspector() {
  const selection = useFluidStore((s) => s.selection)
  const revision = useFluidStore((s) => s.revision)
  const deleteSelection = useFluidStore((s) => s.deleteSelection)
  if (selection.length === 0) {
    return (
      <div className="inspector inspector-empty">
        Select a component, junction or pipe to edit it.
      </div>
    )
  }
  if (selection.length > 1) {
    return (
      <div className="inspector">
        <h2 className="inspector-title" data-testid="inspector-multi">
          {selection.length} objects selected
        </h2>
        <button type="button" className="inspector-delete" onClick={deleteSelection}>
          Delete
        </button>
      </div>
    )
  }
  // key: fresh drafts for each selected object, and after undo/redo/load.
  return <Details key={`${selection[0]}:${revision}`} id={selection[0]} />
}
