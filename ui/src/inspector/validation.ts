/**
 * Inspector field validation rules (section 6 and 60.3 of `docs/PLAN.md`):
 * finite number; Direct load coil load non-zero (signed, R31); room load any number; dT > 0; water temperatures 32-250; air
 * temperatures -99.67 to 302; flows and capacities > 0; r and n in (0, 1].
 * Pure; input validation is the only numeric logic here (no calculation).
 * SI limit text is rounded inward (L29).
 */
import { UNIT_LABEL, fromIP, parseInput, type Quantity, type UnitSystem } from '../units/units'

export type NumericField =
  | 'supply_temp_f'
  // Direct load coil load: signed, not 0 (V2.1.1-T6, R31). A room's is `room_load_btu_hr`: any number.
  | 'load_btu_hr'
  | 'room_load_btu_hr'
  | 'dt_f'
  // V2.1-T11: room and Air side fields (PLAN 60.3).
  | 'setpoint_f'
  | 'airflow_cfm'
  | 'leaving_air_temp_f'
  | 'capacity_btu_hr'
  | 'water_gpm'
  | 'air_cfm'
  | 'entering_water_temp_f'
  | 'entering_air_temp_f'
  | 'r_nominal'
  | 'n_w'
  | 'n_a'
  | 'max_water_gpm'

export const SUPPLY_TEMP_MIN_F = 32
export const SUPPLY_TEMP_MAX_F = 250
/** Air temperature limits, F (PLAN 57.2). */
export const AIR_TEMP_MIN_F = -99.67
export const AIR_TEMP_MAX_F = 302
/** Schema limit on `name`, counted in code points (schema maxLength). */
export const NAME_MAX_LENGTH = 64

/** Clamp a name to NAME_MAX_LENGTH code points. */
export function clampName(value: string): string {
  return Array.from(value).slice(0, NAME_MAX_LENGTH).join('')
}

export type FieldResult = { ok: true; value: number } | { ok: false; message: string }

/** The unit quantity of each field (`airFlow` for CFM fields, `volFlow` for both water flows). */
export const FIELD_QUANTITY: Record<NumericField, Quantity> = {
  supply_temp_f: 'temp',
  load_btu_hr: 'load',
  room_load_btu_hr: 'load',
  dt_f: 'deltaT',
  setpoint_f: 'temp',
  airflow_cfm: 'airFlow',
  leaving_air_temp_f: 'temp',
  capacity_btu_hr: 'load',
  water_gpm: 'volFlow',
  air_cfm: 'airFlow',
  entering_water_temp_f: 'temp',
  entering_air_temp_f: 'temp',
  r_nominal: 'ratio',
  n_w: 'ratio',
  n_a: 'ratio',
  max_water_gpm: 'volFlow',
}

/** The rule of each field, checked on the IP value (PLAN 57.2, 60.3). */
type Rule =
  | { kind: 'positive' }
  | { kind: 'nonzero' }
  | { kind: 'any' }
  | { kind: 'fraction' }
  | { kind: 'range'; min: number; max: number }

const AIR_TEMP: Rule = {
  kind: 'range',
  min: AIR_TEMP_MIN_F,
  max: AIR_TEMP_MAX_F,
}
const WATER_TEMP: Rule = {
  kind: 'range',
  min: SUPPLY_TEMP_MIN_F,
  max: SUPPLY_TEMP_MAX_F,
}
const POSITIVE: Rule = { kind: 'positive' }
const FRACTION: Rule = { kind: 'fraction' }
const NONZERO: Rule = { kind: 'nonzero' }
const ANY: Rule = { kind: 'any' }

const RULES: Record<NumericField, Rule> = {
  supply_temp_f: WATER_TEMP,
  load_btu_hr: NONZERO,
  room_load_btu_hr: ANY,
  dt_f: POSITIVE,
  setpoint_f: AIR_TEMP,
  airflow_cfm: POSITIVE,
  leaving_air_temp_f: AIR_TEMP,
  capacity_btu_hr: POSITIVE,
  water_gpm: POSITIVE,
  air_cfm: POSITIVE,
  entering_water_temp_f: WATER_TEMP,
  entering_air_temp_f: AIR_TEMP,
  r_nominal: FRACTION,
  n_w: FRACTION,
  n_a: FRACTION,
  max_water_gpm: POSITIVE,
}

const SNAP = 1e-9

/** One decimal, a trailing `.0` removed, never "-0". */
function oneDecimal(v: number): string {
  const s = (v + 0).toFixed(1).replace(/\.0$/, '')
  return s === '-0' ? '0' : s
}

/** SI limit text rounded inward (L29): the lower limit up, the upper limit down. */
function limitText(ip: number, side: 'min' | 'max', system: UnitSystem): string {
  const tenths = fromIP('temp', ip, system) * 10
  return oneDecimal((side === 'min' ? Math.ceil(tenths - SNAP) : Math.floor(tenths + SNAP)) / 10)
}

function rangeMessage(min: number, max: number, system: UnitSystem): string {
  return system === 'ip'
    ? `Must be between ${min} and ${max} F.`
    : `Must be between ${limitText(min, 'min', system)} and ${limitText(max, 'max', system)} ${UNIT_LABEL[system].temp}.`
}

/**
 * Validate the draft text of a numeric field typed in `system`. The text is
 * converted to IP first and checked against the IP rules; the result is the IP value.
 */
export function validateField(field: NumericField, text: string, system: UnitSystem = 'ip'): FieldResult {
  const parsed = parseInput(FIELD_QUANTITY[field], text, system)
  if (parsed === null) return { ok: false, message: 'Enter a number.' }
  let value = parsed
  const rule = RULES[field]
  switch (rule.kind) {
    case 'positive':
      if (value <= 0) return { ok: false, message: 'Must be greater than 0.' }
      break
    case 'nonzero':
      if (value === 0) return { ok: false, message: 'Must not be 0.' }
      break
    case 'any':
      break
    case 'fraction':
      if (value <= 0 || value > 1) return { ok: false, message: 'Must be greater than 0 and at most 1.' }
      break
    case 'range':
      // Round-off of a converted boundary (0 C) must not be refused.
      if (Math.abs(value - rule.min) < SNAP) value = rule.min
      else if (Math.abs(value - rule.max) < SNAP) value = rule.max
      if (value < rule.min || value > rule.max) return { ok: false, message: rangeMessage(rule.min, rule.max, system) }
      break
  }
  return { ok: true, value }
}

/** Key under which a field's error is registered in `invalidFields`. */
export function fieldKey(id: string, field: NumericField): string {
  return `${id}.${field}`
}
