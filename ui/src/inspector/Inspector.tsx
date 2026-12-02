/**
 * `Inspector.tsx`: the selected object's id, editable name and parameters
 * (section 6 of `docs/PLAN.md`). After a calculation it also shows the object's results and issues.
 * Numeric fields keep a local draft string: a valid value is committed to
 * the store, an invalid one shows a message, is not committed and is
 * registered in `invalidFields`.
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
  onCommit: (value: number) => void
}

function NumberField({ objectId, field, label, value, onCommit }: NumberFieldProps) {
  const setFieldValidity = useFluidStore((s) => s.setFieldValidity)
  const [draft, setDraft] = useState(String(value))
  const [error, setError] = useState<string | null>(null)
  const key = fieldKey(objectId, field)
  const inputId = `inspector-${key}`

  // Drop this field's error when it goes away (selection change, delete).
  useEffect(() => () => useFluidStore.getState().setFieldValidity(key, null), [key])

  // Follow external changes to the stored value (e.g. load) while valid.
  useEffect(() => {
    if (error === null) setDraft((d) => (validateField(field, d).ok && Number(d) === value ? d : String(value)))
  }, [value, error, field])

  const onChange = (text: string) => {
    setDraft(text)
    const r = validateField(field, text)
    if ('value' in r) {
      setError(null)
      setFieldValidity(key, null)
      if (r.value !== value) onCommit(r.value)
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
  const node = useFluidStore((s) => s.nodes.find((n) => n.id === id))
  const edge = useFluidStore((s) => s.edges.find((e) => e.id === id))
  const rename = useFluidStore((s) => s.rename)
  const updateParameters = useFluidStore((s) => s.updateParameters)
  const deleteObject = useFluidStore((s) => s.deleteObject)
  const obj = node ?? edge
  if (!obj) return null
  const name = obj.data?.name ?? ''
  const kind = node ? node.type : 'pipe'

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
          onChange={(e) => rename(id, clampName(e.target.value))}
        />
      </div>
      {node && (node.type === 'boiler' || node.type === 'chiller') && (
        <NumberField
          objectId={id}
          field="supply_temp_f"
          label="Supply temperature (F)"
          value={node.data.parameters.supply_temp_f}
          onCommit={(v) => updateParameters(id, { supply_temp_f: v })}
        />
      )}
      {node && node.type === 'coil' && (
        <>
          <NumberField
            objectId={id}
            field="load_btu_hr"
            label="Load (BTU/hr)"
            value={node.data.parameters.load_btu_hr}
            onCommit={(v) => updateParameters(id, { load_btu_hr: v })}
          />
          <NumberField
            objectId={id}
            field="dt_f"
            label="Design dT (F)"
            value={node.data.parameters.dt_f}
            onCommit={(v) => updateParameters(id, { dt_f: v })}
          />
          <div className="inspector-field">
            <label htmlFor="inspector-mode">Mode</label>
            <select
              id="inspector-mode"
              value={node.data.parameters.mode}
              onChange={(e) => updateParameters(id, { mode: e.target.value as CoilMode })}
            >
              <option value="heating">heating</option>
              <option value="cooling">cooling</option>
            </select>
          </div>
        </>
      )}
      <ObjectResults id={id} />
      <button type="button" className="inspector-delete" onClick={() => deleteObject(id)}>
        Delete
      </button>
    </div>
  )
}

export function Inspector() {
  const selectedId = useFluidStore((s) => s.selectedId)
  if (selectedId === null) {
    return (
      <div className="inspector inspector-empty">
        Select a component, junction or pipe to edit it.
      </div>
    )
  }
  // key: fresh drafts for each selected object.
  return <Details key={selectedId} id={selectedId} />
}
