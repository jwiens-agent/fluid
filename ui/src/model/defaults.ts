/**
 * Default component parameters (V2.1.1-T6, L86; there is no mode any more, R31):
 *  - boiler 180 F; chiller 44 F;
 *  - coil: Air side with today's cooling set (55 F leaving air; nominal 24,000 BTU/hr, 4.8 GPM,
 *    800 CFM, 44 F water, 78 F air; counter flow; r 2/3; n_w 0.85; n_a 0.8);
 *  - room: +12,000 BTU/hr (a cooling load) at 75 F;
 *  - Direct load coil (made by a type switch): −10,000 BTU/hr (heat taken from the water), dT 20 F.
 */
import type { AirSideParameters, ComponentType, DirectLoadParameters, RoomParameters, SourceParameters } from './schema'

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
      return defaultAirSideParameters()
  }
}

/** A new room: +12,000 BTU/hr (heat gained, a cooling load), setpoint 75 F (L86). */
export function defaultRoomParameters(): RoomParameters {
  return { load_btu_hr: 12000, setpoint_f: 75 }
}

/** The Air side coil defaults (L86). `max_water_gpm` is absent: the engine's default is 2 × nominal water flow (57.5). */
export function defaultAirSideParameters(): AirSideParameters {
  return {
    coil_type: 'air_side',
    leaving_air_temp_f: 55,
    nominal: {
      capacity_btu_hr: 24000,
      water_gpm: 4.8,
      air_cfm: 800,
      entering_water_temp_f: 44,
      entering_air_temp_f: 78,
    },
    configuration: 'counter_flow',
    r_nominal: 2 / 3,
    n_w: 0.85,
    n_a: 0.8,
  }
}

/** A Direct load coil's defaults: −10,000 BTU/hr (heat taken from the water), dT 20 F (L86). */
export function defaultDirectLoadParameters(): DirectLoadParameters {
  return { coil_type: 'direct_load', load_btu_hr: -10000, dt_f: 20 }
}
