/**
 * Inspector field validation rules (section 6 of `docs/PLAN.md`): finite
 * number; load > 0; dT > 0; supply temperature 32-250. Pure; input
 * validation is the only numeric logic here (no calculation).
 */
export type NumericField = 'supply_temp_f' | 'load_btu_hr' | 'dt_f'

export const SUPPLY_TEMP_MIN_F = 32
export const SUPPLY_TEMP_MAX_F = 250
/** Schema limit on `name`, counted in code points (schema maxLength). */
export const NAME_MAX_LENGTH = 64

/** Clamp a name to NAME_MAX_LENGTH code points. */
export function clampName(value: string): string {
  return Array.from(value).slice(0, NAME_MAX_LENGTH).join('')
}

export type FieldResult = { ok: true; value: number } | { ok: false; message: string }

/** Validate the draft text of a numeric field. */
export function validateField(field: NumericField, text: string): FieldResult {
  const trimmed = text.trim()
  if (trimmed === '') return { ok: false, message: 'Enter a number.' }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false, message: 'Enter a number.' }
  switch (field) {
    case 'load_btu_hr':
    case 'dt_f':
      if (value <= 0) return { ok: false, message: 'Must be greater than 0.' }
      break
    case 'supply_temp_f':
      if (value < SUPPLY_TEMP_MIN_F || value > SUPPLY_TEMP_MAX_F)
        return {
          ok: false,
          message: `Must be between ${SUPPLY_TEMP_MIN_F} and ${SUPPLY_TEMP_MAX_F} F.`,
        }
      break
  }
  return { ok: true, value }
}

/** Key under which a field's error is registered in `invalidFields`. */
export function fieldKey(id: string, field: NumericField): string {
  return `${id}.${field}`
}
