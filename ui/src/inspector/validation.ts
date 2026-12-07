/**
 * Inspector field validation rules (section 6 of `docs/PLAN.md`): finite
 * number; load > 0; dT > 0; supply temperature 32-250. Pure; input
 * validation is the only numeric logic here (no calculation).
 */
import { UNIT_LABEL, fromIP, parseInput, type Quantity, type UnitSystem } from '../units/units'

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

const FIELD_QUANTITY: Record<NumericField, Quantity> = {
  supply_temp_f: 'temp',
  load_btu_hr: 'load',
  dt_f: 'deltaT',
}

const SNAP = 1e-9

/** SI limit text: `fromIP` of the IP limit, 1 decimal, a trailing `.0` removed. */
function limitText(ip: number, system: UnitSystem): string {
  return fromIP('temp', ip, system).toFixed(1).replace(/\.0$/, '')
}

/**
 * Validate the draft text of a numeric field typed in `system`. The text is
 * converted to IP first and checked against the IP rules; the result is the IP value.
 */
export function validateField(field: NumericField, text: string, system: UnitSystem = 'ip'): FieldResult {
  const parsed = parseInput(FIELD_QUANTITY[field], text, system)
  if (parsed === null) return { ok: false, message: 'Enter a number.' }
  let value = parsed
  switch (field) {
    case 'load_btu_hr':
    case 'dt_f':
      if (value <= 0) return { ok: false, message: 'Must be greater than 0.' }
      break
    case 'supply_temp_f':
      // Round-off of a converted boundary (0 C) must not be refused.
      if (Math.abs(value - SUPPLY_TEMP_MIN_F) < SNAP) value = SUPPLY_TEMP_MIN_F
      else if (Math.abs(value - SUPPLY_TEMP_MAX_F) < SNAP) value = SUPPLY_TEMP_MAX_F
      if (value < SUPPLY_TEMP_MIN_F || value > SUPPLY_TEMP_MAX_F)
        return {
          ok: false,
          message:
            system === 'ip'
              ? `Must be between ${SUPPLY_TEMP_MIN_F} and ${SUPPLY_TEMP_MAX_F} F.`
              : `Must be between ${limitText(SUPPLY_TEMP_MIN_F, system)} and ${limitText(SUPPLY_TEMP_MAX_F, system)} ${UNIT_LABEL[system].temp}.`,
        }
      break
  }
  return { ok: true, value }
}

/** Key under which a field's error is registered in `invalidFields`. */
export function fieldKey(id: string, field: NumericField): string {
  return `${id}.${field}`
}
