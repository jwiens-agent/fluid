/**
 * `NumberField.tsx`: a single-object numeric Inspector field with a draft (commit on Enter or blur).
 * Moved out of `Inspector.tsx` so the kind registry's field groups can use it (V2.1.1-T5, 70.2).
 */
import { usePrefs } from '../prefs/prefs'
import { inputText } from '../units/units'
import { useDraftField } from './useDraftField'
import { FIELD_QUANTITY, fieldKey, validateField, type NumericField } from './validation'

export interface NumberFieldProps {
  objectId: string
  field: NumericField
  label: string
  /** Text under the field. */
  hint?: string
  value: number
  onCommit: (value: number) => void
}

export function NumberField({ objectId, field, label, hint, value, onCommit }: NumberFieldProps) {
  const units = usePrefs((s) => s.units)
  const q = FIELD_QUANTITY[field]
  const key = fieldKey(objectId, field)
  const inputId = `inspector-${key}`
  const { error, inputProps } = useDraftField<number>({
    key,
    stored: inputText(q, value, units),
    parse: (text) => {
      const r = validateField(field, text, units)
      return 'value' in r ? { kind: 'ok', value: r.value } : { kind: 'bad', message: r.message }
    },
    apply: (v) => {
      if (v !== value) onCommit(v)
    },
  })

  return (
    <div className="inspector-field">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        aria-invalid={error !== null}
        aria-describedby={
          [error ? `${inputId}-error` : null, hint ? `${inputId}-hint` : null].filter(Boolean).join(' ') || undefined
        }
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
