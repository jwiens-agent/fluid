/**
 * `SameTypeView.tsx`: multi-edit of one component type (SPEC R13, PLAN 28).
 * Shown when two or more selected objects are all components of one type.
 * Each field shows the shared value, or an empty "mixed" field. One committed
 * edit sets the value on every selected component as one undo step
 * (`updateParametersMany`); invalid drafts are never committed and keep
 * Calculate disabled (v1 draft rule). Name and id are not shown.
 */
import { useEffect, useState } from 'react'
import { useFluidStore } from '../store'
import type { Component, CoilMode, SystemDescription } from '../model/schema'
import { deleteSelectionGuarded } from '../canvas/deleteGuard'
import { ColorRow } from './ColorRow'
import { ConnectorsGroup } from './ConnectorsGroup'
import { usePrefs } from '../prefs/prefs'
import { UNIT_LABEL, inputText, type Quantity } from '../units/units'
import { fieldKey, validateField, type NumericField } from './validation'
import './inspector.css'

type CompType = Component['type']

/** The shared component type of `ids`, or null if any id is not a component or the types differ. */
export function sameComponentType(doc: SystemDescription, ids: readonly string[]): CompType | null {
  let type: CompType | null = null
  for (const id of ids) {
    const c = doc.components.find((x) => x.id === id)
    if (!c) return null
    if (type !== null && c.type !== type) return null
    type = c.type
  }
  return type
}

const QUANTITY: Record<NumericField, Quantity> = { supply_temp_f: 'temp', load_btu_hr: 'load', dt_f: 'deltaT' }

interface MultiNumberFieldProps {
  ids: string[]
  field: NumericField
  label: string
  values: number[]
}

function MultiNumberField({ ids, field, label, values }: MultiNumberFieldProps) {
  const setFieldValidity = useFluidStore((s) => s.setFieldValidity)
  const updateMany = useFluidStore((s) => s.updateParametersMany)
  const endCoalesce = useFluidStore((s) => s.endCoalesce)
  const units = usePrefs((s) => s.units)
  const mixed = values.some((v) => v !== values[0])
  const [draft, setDraft] = useState(mixed ? '' : inputText(QUANTITY[field], values[0], units))
  const [error, setError] = useState<string | null>(null)
  const key = fieldKey(`multi:${ids.join(',')}`, field)
  const inputId = `inspector-${key}`

  // Drop this field's error when it goes away (selection change, unmount).
  useEffect(() => () => useFluidStore.getState().setFieldValidity(key, null), [key])

  const onChange = (text: string) => {
    setDraft(text)
    if (mixed && text.trim() === '') {
      // Untouched mixed field: "leave as is", not invalid.
      setError(null)
      setFieldValidity(key, null)
      return
    }
    const r = validateField(field, text, units)
    if ('value' in r) {
      setError(null)
      setFieldValidity(key, null)
      if (values.some((v) => v !== r.value)) updateMany(ids, { [field]: r.value }, `${ids.join(',')}.${field}`)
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
        placeholder={mixed ? 'mixed' : undefined}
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

const PLURAL: Record<CompType, string> = { boiler: 'boilers', coil: 'coils', chiller: 'chillers' }

export function SameTypeView({ ids }: { ids: string[] }) {
  const doc = useFluidStore((s) => s.doc)
  const units = usePrefs((s) => s.units)
  const updateMany = useFluidStore((s) => s.updateParametersMany)
  const want = new Set(ids)
  const comps = doc.components.filter((c) => want.has(c.id))
  const type = sameComponentType(doc, ids)
  if (type === null || comps.length === 0) return null

  const colours = new Set(comps.map((c) => c.color))
  const colour = colours.size === 1 ? [...colours][0] : null

  const supply = comps.flatMap((c) => (c.type === 'coil' ? [] : [c.parameters.supply_temp_f]))
  const coils = comps.flatMap((c) => (c.type === 'coil' ? [c.parameters] : []))
  const modes = new Set(coils.map((p) => p.mode))
  const sharedMode = modes.size === 1 ? [...modes][0] : 'mixed'

  return (
    <div className="inspector">
      <h2 className="inspector-title" data-testid="inspector-multi">
        {comps.length} {PLURAL[type]} selected
      </h2>
      <ColorRow ids={ids} current={colour} />
      {(type === 'boiler' || type === 'chiller') && (
        <MultiNumberField ids={ids} field="supply_temp_f" label={`Supply temperature (${UNIT_LABEL[units].temp})`} values={supply} />
      )}
      {type === 'coil' && (
        <>
          <MultiNumberField ids={ids} field="load_btu_hr" label={`Load (${UNIT_LABEL[units].load})`} values={coils.map((p) => p.load_btu_hr)} />
          <MultiNumberField ids={ids} field="dt_f" label={`Design dT (${UNIT_LABEL[units].deltaT})`} values={coils.map((p) => p.dt_f)} />
          <div className="inspector-field">
            <label htmlFor="inspector-multi-mode">Mode</label>
            <select
              id="inspector-multi-mode"
              value={sharedMode}
              onChange={(e) => updateMany(ids, { mode: e.target.value as CoilMode })}
            >
              {sharedMode === 'mixed' && (
                <option value="mixed" disabled>
                  mixed
                </option>
              )}
              <option value="heating">heating</option>
              <option value="cooling">cooling</option>
            </select>
          </div>
        </>
      )}
      <ConnectorsGroup ids={ids} />
      <button type="button" className="inspector-delete" onClick={deleteSelectionGuarded}>
        Delete
      </button>
    </div>
  )
}
