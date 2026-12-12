/**
 * `MultiNumberField.tsx`: a multi-edit numeric field showing the shared value or "mixed" (R13).
 * Moved out of `SameTypeView.tsx` so the kind registry's field groups can use it (V2.1.1-T5, 70.2).
 */
import { usePrefs } from '../prefs/prefs'
import { inputText } from '../units/units'
import { useDraftField } from './useDraftField'
import { FIELD_QUANTITY, fieldKey, validateField, type NumericField } from './validation'

export interface MultiNumberFieldProps {
  ids: string[]
  field: NumericField
  label: string
  values: (number | undefined)[]
  /** An empty draft is valid (Airflow): it clears the value. */
  optional?: boolean
  hint?: string
  onCommit: (value: number | undefined) => void
}

export function MultiNumberField({ ids, field, label, values, optional, hint, onCommit }: MultiNumberFieldProps) {
  const units = usePrefs((s) => s.units)
  const mixed = values.some((v) => v !== values[0])
  const key = fieldKey(`multi:${ids.join(',')}`, field)
  const inputId = `inspector-${key}`
  const first = values[0]
  const { error, inputProps } = useDraftField<number | undefined>({
    key,
    stored: mixed || first === undefined ? '' : inputText(FIELD_QUANTITY[field], first, units),
    parse: (text) => {
      // Untouched mixed field: "leave as is", not invalid.
      if (mixed && text.trim() === '') return { kind: 'skip' }
      if (optional && text.trim() === '') return { kind: 'ok', value: undefined }
      const r = validateField(field, text, units)
      return 'value' in r ? { kind: 'ok', value: r.value } : { kind: 'bad', message: r.message }
    },
    apply: (v) => {
      if (values.some((x) => x !== v)) onCommit(v)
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
        placeholder={mixed ? 'mixed' : undefined}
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
