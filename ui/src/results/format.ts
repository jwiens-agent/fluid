/**
 * Display formatting (sections 6, 46.4, 48.2 and 60.5 of `docs/PLAN.md`). In IP
 * with standard decimals the output is the Phase 3 output: lb/hr 0 decimals with
 * thousands separators, GPM 2 decimals, temperatures 1 decimal F, loads 0
 * decimals BTU/hr. SI and the Decimal places setting only change what is
 * shown; the engine returns raw IP numbers and the UI never computes anything
 * from them.
 *
 * The `view` parameter (default `'water'`) only changes an Air side coil: in
 * the Airside view its card shows the air values. Rooms, ducts and duct
 * junctions are air objects and always show air values.
 */
import { useMemo } from 'react'
import type { AnyObjectResult, ComponentResult, RoomResult } from '../model/schema'
import type { View } from '../model/views'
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
import type { Duty } from './duty'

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

/** The Air side block of a coil result, if it has one. */
function airSideOf(r: AnyObjectResult): ComponentResult['air_side'] {
  return r.kind === 'boiler' || r.kind === 'chiller' || r.kind === 'coil' ? r.air_side : undefined
}

/**
 * Short lines shown under a node or on a pipe, e.g.
 * `['2,995 lb/hr', '6.16 GPM', '180.0 → 160.0 F']`. An unticked value is left out.
 * Airside view, Air side coil: air mass flow, air flow, air in → out.
 */
export function resultLines(
  r: AnyObjectResult,
  opts: DisplayOptions = IP_STANDARD,
  values: CardValues = ALL_VALUES,
  view: View = 'water',
): string[] {
  const u = (q: Quantity, v: number) => formatQuantityUnit(q, v, opts.units, opts.decimals)
  const out: string[] = []
  const air = airSideOf(r)
  if (view === 'airside' && air) {
    if (values.massFlow) out.push(u('massFlow', air.air_mass_flow_lb_hr))
    if (values.flow) out.push(u('airFlow', air.air_cfm))
    if (values.temperature) out.push(tempRange(air.entering_air_temp_f, air.leaving_air_temp_f, opts))
    return out
  }
  if (values.massFlow) out.push(u('massFlow', r.mass_flow_lb_hr))
  switch (r.kind) {
    case 'junction':
    case 'duct_junction':
      if (values.temperature) out.push(u('temp', r.temp_f))
      break
    case 'pipe':
      if (values.flow) out.push(u('volFlow', r.gpm))
      if (values.temperature) out.push(u('temp', r.temp_f))
      break
    case 'duct':
      if (values.flow) out.push(u('airFlow', r.cfm))
      if (values.temperature) out.push(u('temp', r.temp_f))
      break
    case 'room':
      if (values.flow) out.push(u('airFlow', r.cfm))
      if (values.temperature) out.push(tempRange(r.supply_temp_f, r.return_temp_f, opts))
      break
    default:
      if (values.flow) out.push(u('volFlow', r.gpm))
      if (values.temperature) out.push(tempRange(r.inlet_temp_f, r.outlet_temp_f, opts))
  }
  return out
}

/** One-line pipe or duct label: `2,995 lb/hr · 6.16 GPM · 180.0 F`; `''` when no value is shown. */
export function pipeLabel(
  r: AnyObjectResult,
  opts: DisplayOptions = IP_STANDARD,
  values: CardValues = ALL_VALUES,
  view: View = 'water',
): string {
  return resultLines(r, opts, values, view).join(' · ')
}

/** A titled block of Inspector rows. `title` is absent for a plain list. */
export interface ResultGroup {
  title?: string
  rows: [string, string][]
}

const AIRFLOW_MODE_LABEL: Record<RoomResult['airflow_mode'], string> = {
  calculated: 'Calculated',
  user: 'User airflow',
  transfer: 'Transfer',
}

const DUTY_LABEL: Record<Duty, string> = { cooling: 'Cooling', heating: 'Heating', none: 'None' }

/** The derived duty as shown in the Results: `Cooling`, `Heating` or `None` (R31.4). */
export function formatDuty(duty: Duty): string {
  return DUTY_LABEL[duty]
}

/**
 * The Inspector's Results as groups: always every value. Only an Air side coil
 * has more than one group (Air side, Water side and Coil, in both views).
 */
export function resultGroups(
  r: AnyObjectResult,
  opts: DisplayOptions = IP_STANDARD,
): ResultGroup[] {
  const u = (q: Quantity, v: number) => formatQuantityUnit(q, v, opts.units, opts.decimals)
  switch (r.kind) {
    case 'junction':
    case 'duct_junction':
      return [
        {
          rows: [
            ['Mass flow', u('massFlow', r.mass_flow_lb_hr)],
            ['Temperature', u('temp', r.temp_f)],
          ],
        },
      ]
    case 'pipe':
      return [
        {
          rows: [
            ['Mass flow', u('massFlow', r.mass_flow_lb_hr)],
            ['Flow', u('volFlow', r.gpm)],
            ['Temperature', u('temp', r.temp_f)],
          ],
        },
      ]
    case 'duct':
      return [
        {
          rows: [
            ['Mass flow', u('massFlow', r.mass_flow_lb_hr)],
            ['Air flow', u('airFlow', r.cfm)],
            ['Temperature', u('temp', r.temp_f)],
          ],
        },
      ]
    case 'room':
      return [
        {
          rows: [
            ['Mass flow', u('massFlow', r.mass_flow_lb_hr)],
            ['Air flow', u('airFlow', r.cfm)],
            ['Supply temperature', u('temp', r.supply_temp_f)],
            // In User airflow and Transfer modes the return temperature is the room temperature (R21.5).
            [r.airflow_mode === 'calculated' ? 'Return temperature' : 'Room temperature', u('temp', r.return_temp_f)],
            ['Load', u('load', r.load_btu_hr)],
            ['Airflow mode', AIRFLOW_MODE_LABEL[r.airflow_mode] ?? String(r.airflow_mode)],
          ],
        },
      ]
    default: {
      const water: [string, string][] = [
        ['Mass flow', u('massFlow', r.mass_flow_lb_hr)],
        ['Flow', u('volFlow', r.gpm)],
        ['Inlet temperature', u('temp', r.inlet_temp_f)],
        ['Outlet temperature', u('temp', r.outlet_temp_f)],
        ['Load', u('load', r.load_btu_hr)],
      ]
      const air = r.air_side
      if (!air) return [{ rows: water }]
      const coil: ResultGroup = {
        title: 'Coil',
        rows: [
          ['Effectiveness', u('ratio', air.effectiveness)],
          ['UA', u('ua', air.ua_btu_hr_f)],
        ],
      }
      return [
        {
          title: 'Air side',
          rows: [
            ['Air mass flow', u('massFlow', air.air_mass_flow_lb_hr)],
            ['Air flow', u('airFlow', air.air_cfm)],
            ['Entering air', u('temp', air.entering_air_temp_f)],
            ['Leaving air', u('temp', air.leaving_air_temp_f)],
            ['Load', u('load', r.load_btu_hr)],
          ],
        },
        {
          title: 'Water side',
          rows: [
            ['Water mass flow', u('massFlow', r.mass_flow_lb_hr)],
            ['Water flow', u('volFlow', r.gpm)],
            ['Entering water', u('temp', r.inlet_temp_f)],
            ['Leaving water', u('temp', r.outlet_temp_f)],
            ['Water dT', u('deltaT', air.water_dt_f)],
          ],
        },
        coil,
      ]
    }
  }
}

/** The Inspector's Results rows (all groups, flat): always every value. */
export function resultRows(
  r: AnyObjectResult,
  opts: DisplayOptions = IP_STANDARD,
): [string, string][] {
  return resultGroups(r, opts).flatMap((g) => g.rows)
}

/** Units and decimals from the preferences. */
export function useDisplayOptions(): DisplayOptions {
  const units = usePrefs((s) => s.units)
  const decimals = usePrefs((s) => s.decimals)
  return useMemo(() => ({ units, decimals }), [units, decimals])
}
