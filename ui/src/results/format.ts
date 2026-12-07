/**
 * Display formatting (sections 6, 46.4 and 48.2 of `docs/PLAN.md`). In IP with
 * standard decimals the output is the Phase 3 output: lb/hr 0 decimals with
 * thousands separators, GPM 2 decimals, temperatures 1 decimal F, loads 0
 * decimals BTU/hr. SI and the Decimal places setting only change what is
 * shown; the engine returns raw IP numbers and the UI never computes anything
 * from them.
 */
import { useMemo } from 'react'
import type { ObjectResult } from '../model/schema'
import { usePrefs, type CardValues } from '../prefs/prefs'
import {
  UNIT_LABEL,
  formatNumber,
  formatQuantity,
  formatQuantityUnit,
  type Decimals,
  type Quantity,
  type UnitSystem,
} from '../units/units'

export interface DisplayOptions {
  units: UnitSystem
  decimals: Decimals
}
export const IP_STANDARD: DisplayOptions = { units: 'ip', decimals: 'standard' }
export const ALL_VALUES: CardValues = { massFlow: true, flow: true, temperature: true }

/** Mass flow, whole lb/hr with thousands separators: `2,995`. */
export function formatMassFlow(value: number): string {
  return formatNumber(value, 0)
}

/** Volumetric flow, 2 decimals: `6.16`. */
export function formatGpm(value: number): string {
  return formatNumber(value, 2)
}

/** Temperature, 1 decimal: `164.7`. */
export function formatTemp(value: number): string {
  return formatNumber(value, 1)
}

/** Load, whole BTU/hr with thousands separators: `125,000`. */
export function formatLoad(value: number): string {
  return formatNumber(value, 0)
}

export const formatMassFlowUnit = (v: number) => `${formatMassFlow(v)} lb/hr`
export const formatGpmUnit = (v: number) => `${formatGpm(v)} GPM`
export const formatTempUnit = (v: number) => `${formatTemp(v)} F`
export const formatLoadUnit = (v: number) => `${formatLoad(v)} BTU/hr`

/** `180.0 → 160.0 F`. */
export function formatTempRange(inF: number, outF: number): string {
  return `${formatTemp(inF)} → ${formatTemp(outF)} F`
}

/** Temperature range in the chosen units, the unit shown once. */
function tempRange(inF: number, outF: number, o: DisplayOptions): string {
  const a = formatQuantity('temp', inF, o.units, o.decimals)
  const b = formatQuantity('temp', outF, o.units, o.decimals)
  return `${a} → ${b} ${UNIT_LABEL[o.units].temp}`
}

/**
 * Short lines shown under a node or on a pipe, e.g.
 * `['2,995 lb/hr', '6.16 GPM', '180.0 → 160.0 F']`. An unticked value is left out.
 */
export function resultLines(
  r: ObjectResult,
  opts: DisplayOptions = IP_STANDARD,
  values: CardValues = ALL_VALUES,
): string[] {
  const u = (q: Quantity, v: number) => formatQuantityUnit(q, v, opts.units, opts.decimals)
  const out: string[] = []
  if (values.massFlow) out.push(u('massFlow', r.mass_flow_lb_hr))
  switch (r.kind) {
    case 'junction':
      if (values.temperature) out.push(u('temp', r.temp_f))
      break
    case 'pipe':
      if (values.flow) out.push(u('volFlow', r.gpm))
      if (values.temperature) out.push(u('temp', r.temp_f))
      break
    default:
      if (values.flow) out.push(u('volFlow', r.gpm))
      if (values.temperature) out.push(tempRange(r.inlet_temp_f, r.outlet_temp_f, opts))
  }
  return out
}

/** One-line pipe label: `2,995 lb/hr · 6.16 GPM · 180.0 F`; `''` when no value is shown. */
export function pipeLabel(
  r: ObjectResult,
  opts: DisplayOptions = IP_STANDARD,
  values: CardValues = ALL_VALUES,
): string {
  return resultLines(r, opts, values).join(' · ')
}

/** The Inspector's Results rows: always every value. */
export function resultRows(r: ObjectResult, opts: DisplayOptions = IP_STANDARD): [string, string][] {
  const u = (q: Quantity, v: number) => formatQuantityUnit(q, v, opts.units, opts.decimals)
  switch (r.kind) {
    case 'junction':
      return [
        ['Mass flow', u('massFlow', r.mass_flow_lb_hr)],
        ['Temperature', u('temp', r.temp_f)],
      ]
    case 'pipe':
      return [
        ['Mass flow', u('massFlow', r.mass_flow_lb_hr)],
        ['Flow', u('volFlow', r.gpm)],
        ['Temperature', u('temp', r.temp_f)],
      ]
    default:
      return [
        ['Mass flow', u('massFlow', r.mass_flow_lb_hr)],
        ['Flow', u('volFlow', r.gpm)],
        ['Inlet temperature', u('temp', r.inlet_temp_f)],
        ['Outlet temperature', u('temp', r.outlet_temp_f)],
        ['Load', u('load', r.load_btu_hr)],
      ]
  }
}

/** Units and decimals from the preferences. */
export function useDisplayOptions(): DisplayOptions {
  const units = usePrefs((s) => s.units)
  const decimals = usePrefs((s) => s.decimals)
  return useMemo(() => ({ units, decimals }), [units, decimals])
}
