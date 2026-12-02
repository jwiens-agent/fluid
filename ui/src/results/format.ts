/**
 * Display formatting (section 6 of `docs/PLAN.md`): lb/hr 0 decimals with
 * thousands separators, GPM 2 decimals, temperatures 1 decimal F, loads 0
 * decimals BTU/hr. Rounding for display is the only numeric logic here; the
 * engine returns raw numbers and the UI never computes anything from them.
 */
import type { ObjectResult } from '../model/schema'

// A fixed locale keeps the output identical on every machine.
function fixed(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '–'
  const s = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: true,
  }).format(value)
  // Never show "-0" or "-0.0" for a value that rounds to zero.
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s
}

/** Mass flow, whole lb/hr with thousands separators: `2,995`. */
export function formatMassFlow(value: number): string {
  return fixed(value, 0)
}

/** Volumetric flow, 2 decimals: `6.16`. */
export function formatGpm(value: number): string {
  return fixed(value, 2)
}

/** Temperature, 1 decimal: `164.7`. */
export function formatTemp(value: number): string {
  return fixed(value, 1)
}

/** Load, whole BTU/hr with thousands separators: `125,000`. */
export function formatLoad(value: number): string {
  return fixed(value, 0)
}

export const formatMassFlowUnit = (v: number) => `${formatMassFlow(v)} lb/hr`
export const formatGpmUnit = (v: number) => `${formatGpm(v)} GPM`
export const formatTempUnit = (v: number) => `${formatTemp(v)} F`
export const formatLoadUnit = (v: number) => `${formatLoad(v)} BTU/hr`

/** `180.0 → 160.0 F`. */
export function formatTempRange(inF: number, outF: number): string {
  return `${formatTemp(inF)} → ${formatTemp(outF)} F`
}

/** Short lines shown under a node or on a pipe, e.g. `['2,995 lb/hr', '6.16 GPM', '180.0 → 160.0 F']`. */
export function resultLines(r: ObjectResult): string[] {
  switch (r.kind) {
    case 'junction':
      return [formatMassFlowUnit(r.mass_flow_lb_hr), formatTempUnit(r.temp_f)]
    case 'pipe':
      return [formatMassFlowUnit(r.mass_flow_lb_hr), formatGpmUnit(r.gpm), formatTempUnit(r.temp_f)]
    default:
      return [
        formatMassFlowUnit(r.mass_flow_lb_hr),
        formatGpmUnit(r.gpm),
        formatTempRange(r.inlet_temp_f, r.outlet_temp_f),
      ]
  }
}

/** One-line pipe label: `2,995 lb/hr · 6.16 GPM · 180.0 F`. */
export function pipeLabel(r: ObjectResult): string {
  return resultLines(r).join(' · ')
}
