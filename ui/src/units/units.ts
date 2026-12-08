/**
 * Units conversion (section 48 of `docs/PLAN.md`, SPEC R18). Pure: no React,
 * no stores. IP is the stored unit system; SI exists only for display and
 * input, so every value passed in or returned from the engine stays IP.
 */

export type UnitSystem = 'ip' | 'si'
export type Decimals = 'standard' | 0 | 1 | 2 | 3
export type Quantity = 'temp' | 'deltaT' | 'load' | 'massFlow' | 'volFlow' | 'airFlow' | 'ua' | 'ratio'

/** International Table BTU (exact J): kW per BTU/hr = 2.930710701722222e-4. */
export const KW_PER_BTU_HR = 1055.05585262 / 3_600_000
/** Avoirdupois pound (exact). */
export const KG_S_PER_LB_HR = 0.45359237 / 3600
/** US gallon = 231 in³ (exact). */
export const L_S_PER_GPM = 3.785411784 / 60
/** Cubic foot = 0.028316846592 m³ (exact); CFM to L/s (= 0.4719474432). */
export const L_S_PER_CFM = (0.028316846592 * 1000) / 60
/** BTU/hr·F to W/K (= 0.5275279263…). */
export const W_K_PER_BTU_HR_F = ((1055.05585262 / 3600) * 9) / 5

export const UNIT_LABEL: Record<UnitSystem, Record<Quantity, string>> = {
  ip: { temp: 'F', deltaT: 'F', load: 'BTU/hr', massFlow: 'lb/hr', volFlow: 'GPM', airFlow: 'CFM', ua: 'BTU/hr·F', ratio: '' },
  si: { temp: '°C', deltaT: 'K', load: 'kW', massFlow: 'kg/s', volFlow: 'L/s', airFlow: 'L/s', ua: 'W/K', ratio: '' },
}

export const STANDARD_DECIMALS: Record<UnitSystem, Record<Quantity, number>> = {
  ip: { temp: 1, deltaT: 1, load: 0, massFlow: 0, volFlow: 2, airFlow: 0, ua: 0, ratio: 3 },
  si: { temp: 1, deltaT: 1, load: 2, massFlow: 3, volFlow: 3, airFlow: 1, ua: 1, ratio: 3 },
}

/** Stored (IP) value to the shown value. In IP the argument is returned unchanged. */
export function fromIP(q: Quantity, ip: number, system: UnitSystem): number {
  if (system === 'ip') return ip
  switch (q) {
    case 'temp':
      return ((ip - 32) * 5) / 9
    case 'deltaT':
      return (ip * 5) / 9
    case 'load':
      return ip * KW_PER_BTU_HR
    case 'massFlow':
      return ip * KG_S_PER_LB_HR
    case 'volFlow':
      return ip * L_S_PER_GPM
    case 'airFlow':
      return ip * L_S_PER_CFM
    case 'ua':
      return ip * W_K_PER_BTU_HR_F
    case 'ratio':
      return ip
  }
}

/** Shown value to the stored (IP) value. In IP the argument is returned unchanged. */
export function toIP(q: Quantity, shown: number, system: UnitSystem): number {
  if (system === 'ip') return shown
  switch (q) {
    case 'temp':
      return (shown * 9) / 5 + 32
    case 'deltaT':
      return (shown * 9) / 5
    case 'load':
      return shown / KW_PER_BTU_HR
    case 'massFlow':
      return shown / KG_S_PER_LB_HR
    case 'volFlow':
      return shown / L_S_PER_GPM
    case 'airFlow':
      return shown / L_S_PER_CFM
    case 'ua':
      return shown / W_K_PER_BTU_HR_F
    case 'ratio':
      return shown
  }
}

/** en-US grouping, '–' if not finite, never '-0'. A fixed locale keeps output identical everywhere. */
export function formatNumber(v: number, decimals: number): string {
  if (!Number.isFinite(v)) return '–'
  const s = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: true,
  }).format(v)
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s
}

/** The number only, in the chosen system and decimals. */
export function formatQuantity(
  q: Quantity,
  ip: number,
  system: UnitSystem,
  decimals: Decimals,
): string {
  const d = decimals === 'standard' ? STANDARD_DECIMALS[system][q] : decimals
  return formatNumber(fromIP(q, ip, system), d)
}

/** `${number} ${label}`. A unitless quantity (`ratio`) is the number alone. */
export function formatQuantityUnit(
  q: Quantity,
  ip: number,
  system: UnitSystem,
  decimals: Decimals,
): string {
  const label = UNIT_LABEL[system][q]
  return label === '' ? formatQuantity(q, ip, system, decimals) : `${formatQuantity(q, ip, system, decimals)} ${label}`
}

/** Draft text for an input field: IP is `String(ip)`; SI is rounded to 4 decimals, trailing zeros removed, no grouping. */
export function inputText(q: Quantity, ip: number, system: UnitSystem): string {
  if (system === 'ip') return String(ip)
  const v = fromIP(q, ip, system)
  if (!Number.isFinite(v)) return String(v)
  let s = v.toFixed(4)
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '')
  return s === '-0' ? '0' : s
}

/** Typed text to the IP value to store, or null when empty or not a finite number. No rounding. */
export function parseInput(q: Quantity, text: string, system: UnitSystem): number | null {
  const t = text.trim()
  if (t === '') return null
  const n = Number(t)
  if (!Number.isFinite(n)) return null
  const ip = toIP(q, n, system)
  return Number.isFinite(ip) ? ip : null
}
