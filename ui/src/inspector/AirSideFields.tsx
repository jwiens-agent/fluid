/**
 * `AirSideFields.tsx`: the Inspector fields of an Air side coil (SPEC R20.3,
 * PLAN 60.3, V2.1-T11) and the typed-number field they share with the room
 * fields. The same fields show in the Water and the Airside view.
 *
 * Every typed field uses `useDraftField`, the one commit mechanism of 48.7:
 * typing changes only the draft, Enter or blur commits it as one undo step,
 * Esc reverts it, and an invalid draft is never stored and disables Calculate.
 * There is no coil calculation here: the cross-field rules are the engine's.
 */
import { useFluidStore } from '../store'
import type { AirSideParameters, CoilConfiguration, CoilMode } from '../model/schema'
import { usePrefs } from '../prefs/prefs'
import { UNIT_LABEL, inputText } from '../units/units'
import { useDraftField } from './useDraftField'
import { FIELD_QUANTITY, fieldKey, validateField, type NumericField } from './validation'

interface ParamFieldProps {
  objectId: string
  field: NumericField
  label: string
  /** The stored IP value; `undefined` when the key is absent. */
  value: number | undefined
  /** An empty draft is valid and clears the value (Maximum water flow, Airflow). */
  optional?: boolean
  placeholder?: string
  /** Text under the field. */
  hint?: string
  onCommit: (value: number | undefined) => void
}

/** A typed number field of the Inspector: IP value in, IP value out, units through `units.ts`. */
export function ParamField({ objectId, field, label, value, optional, placeholder, hint, onCommit }: ParamFieldProps) {
  const units = usePrefs((s) => s.units)
  const q = FIELD_QUANTITY[field]
  const key = fieldKey(objectId, field)
  const inputId = `inspector-${key}`
  const { error, inputProps } = useDraftField<number | undefined>({
    key,
    stored: value === undefined ? '' : inputText(q, value, units),
    parse: (text) => {
      if (optional && text.trim() === '') return { kind: 'ok', value: undefined }
      const r = validateField(field, text, units)
      return 'value' in r ? { kind: 'ok', value: r.value } : { kind: 'bad', message: r.message }
    },
    apply: (v) => {
      if (v !== value) onCommit(v)
    },
  })
  const describedBy = [error ? `${inputId}-error` : null, hint ? `${inputId}-hint` : null].filter(Boolean).join(' ')
  return (
    <div className="inspector-field">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        placeholder={placeholder}
        aria-invalid={error !== null}
        aria-describedby={describedBy || undefined}
        {...inputProps}
      />
      {hint && (
        <div id={`${inputId}-hint`} className="field-hint">
          {hint}
        </div>
      )}
      {error && (
        <div id={`${inputId}-error`} role="alert" className="field-error">
          {error}
        </div>
      )}
    </div>
  )
}

const CONFIGURATIONS: [CoilConfiguration, string][] = [
  ['counter_flow', 'Counter flow'],
  ['parallel_flow', 'Parallel flow'],
  ['cross_flow_unmixed', 'Cross flow, both unmixed'],
  ['cross_flow_water_mixed_air_unmixed', 'Cross flow, water mixed'],
  ['cross_flow_water_unmixed_air_mixed', 'Cross flow, air mixed'],
]

/** "2 × nominal = 8 GPM": the default Maximum water flow in the current units (60.3). */
export function maxWaterPlaceholder(nominalGpm: number, units: 'ip' | 'si'): string {
  return `2 × nominal = ${inputText('volFlow', 2 * nominalGpm, units)} ${UNIT_LABEL[units].volFlow}`
}

export function AirSideFields({ id, params }: { id: string; params: AirSideParameters }) {
  const units = usePrefs((s) => s.units)
  const update = useFluidStore((s) => s.updateParameters)
  const setField = useFluidStore((s) => s.setAirSideField)
  const u = UNIT_LABEL[units]
  const n = params.nominal
  // An invalid draft inside Advanced stays visible even when the section is collapsed.
  const advancedInvalid = useFluidStore((s) =>
    (['r_nominal', 'n_w', 'n_a', 'max_water_gpm'] as const).some((f) => fieldKey(id, f) in s.invalidFields),
  )
  const top = (field: 'leaving_air_temp_f' | 'r_nominal' | 'n_w' | 'n_a', label: string) => (
    <ParamField
      objectId={id}
      field={field}
      label={label}
      value={params[field]}
      onCommit={(v) => v !== undefined && update(id, { [field]: v })}
    />
  )
  const nominal = (
    field: 'capacity_btu_hr' | 'water_gpm' | 'air_cfm' | 'entering_water_temp_f' | 'entering_air_temp_f',
    label: string,
  ) => (
    <ParamField
      objectId={id}
      field={field}
      label={label}
      value={n[field]}
      onCommit={(v) => v !== undefined && setField([id], ['nominal', field], v)}
    />
  )
  return (
    <>
      <div className="inspector-field">
        <label htmlFor="inspector-mode">Mode</label>
        <select
          id="inspector-mode"
          value={params.mode}
          onChange={(e) => update(id, { mode: e.target.value as CoilMode })}
        >
          <option value="heating">heating</option>
          <option value="cooling">cooling</option>
        </select>
      </div>
      {top('leaving_air_temp_f', `Leaving air temperature (${u.temp})`)}
      <fieldset className="inspector-group" data-testid="inspector-nominal">
        <legend>Nominal condition</legend>
        {nominal('capacity_btu_hr', `Capacity (${u.load})`)}
        {nominal('water_gpm', `Water flow (${u.volFlow})`)}
        {nominal('air_cfm', `Air flow (${u.airFlow})`)}
        {nominal('entering_water_temp_f', `Entering water temperature (${u.temp})`)}
        {nominal('entering_air_temp_f', `Entering air temperature (${u.temp})`)}
      </fieldset>
      <div className="inspector-field">
        <label htmlFor="inspector-configuration">Configuration</label>
        <select
          id="inspector-configuration"
          value={params.configuration}
          onChange={(e) => update(id, { configuration: e.target.value as CoilConfiguration })}
        >
          {CONFIGURATIONS.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </div>
      <details className="inspector-advanced">
        <summary>
          Advanced
          {advancedInvalid && <span className="field-error"> — fix the value below</span>}
        </summary>
        {top('r_nominal', 'r_nominal')}
        {top('n_w', 'n_w')}
        {top('n_a', 'n_a')}
        <ParamField
          objectId={id}
          field="max_water_gpm"
          label={`Maximum water flow (${u.volFlow})`}
          value={params.max_water_gpm}
          optional
          placeholder={maxWaterPlaceholder(n.water_gpm, units)}
          hint="Default: 2 × nominal water flow. Leave empty to use it."
          onCommit={(v) => setField([id], ['max_water_gpm'], v)}
        />
      </details>
    </>
  )
}
