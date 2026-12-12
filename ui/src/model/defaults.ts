/**
 * Default component parameters: boiler 180 F; chiller 44 F; coil (Direct load,
 * L24) 10,000 BTU/hr, dT 20, heating; room cooling, 12,000 BTU/hr, setpoint
 * 75 F (PLAN 6, 60.6). The Air side defaults are below (V2.1-T11).
 */
import type {
  AirSideParameters,
  CoilMode,
  ComponentType,
  DirectLoadParameters,
  RoomParameters,
  SourceParameters,
} from './schema'

export const GRID = 20

export function defaultParameters(type: 'boiler' | 'chiller'): SourceParameters
export function defaultParameters(type: 'coil'): AirSideParameters
export function defaultParameters(type: ComponentType): SourceParameters | AirSideParameters
export function defaultParameters(type: ComponentType): SourceParameters | AirSideParameters {
  switch (type) {
    case 'boiler':
      return { supply_temp_f: 180 }
    case 'chiller':
      return { supply_temp_f: 44 }
    case 'coil':
      // V2.1.1-T1 (R25.1, L86): a new coil is Air side with the cooling set. This is the one place to
      // change it (Q-V2.1.1-2, still open).
      return defaultAirSideParameters('cooling')
  }
}

/** A Direct load coil made by a type switch: 10,000 BTU/hr, dT 20 F, heating (PLAN 60.3). */
const DIRECT_LOAD_DEFAULTS: DirectLoadParameters = {
  coil_type: 'direct_load',
  load_btu_hr: 10000,
  dt_f: 20,
  mode: 'heating',
}

/** A new room: cooling, 12,000 BTU/hr, setpoint 75 F (PLAN 60.6). */
export function defaultRoomParameters(): RoomParameters {
  return { mode: 'cooling', load_btu_hr: 12000, setpoint_f: 75 }
}

/**
 * The Air side coil defaults for `mode` (PLAN 60.6), used when a coil's type changes to Air side.
 * `max_water_gpm` is absent: the engine's default is 2 × nominal water flow (57.5).
 */
export function defaultAirSideParameters(mode: CoilMode): AirSideParameters {
  const heating = mode === 'heating'
  return {
    coil_type: 'air_side',
    mode,
    leaving_air_temp_f: heating ? 95 : 55,
    nominal: heating
      ? { capacity_btu_hr: 40000, water_gpm: 4, air_cfm: 1000, entering_water_temp_f: 180, entering_air_temp_f: 60 }
      : { capacity_btu_hr: 24000, water_gpm: 4.8, air_cfm: 800, entering_water_temp_f: 44, entering_air_temp_f: 78 },
    configuration: 'counter_flow',
    r_nominal: 2 / 3,
    n_w: 0.85,
    n_a: 0.8,
  }
}

/** A Direct load coil's defaults with `mode` kept (PLAN 60.3). */
export function defaultDirectLoadParameters(mode: CoilMode): DirectLoadParameters {
  return { ...DIRECT_LOAD_DEFAULTS, mode }
}
