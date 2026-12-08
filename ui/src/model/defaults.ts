/**
 * Default component parameters: boiler 180 F; chiller 44 F; coil (Direct load,
 * L24) 10,000 BTU/hr, dT 20, heating; room cooling, 12,000 BTU/hr, setpoint
 * 75 F (PLAN 6, 60.6). The Air side defaults arrive with V2.1-T11.
 */
import type { ComponentType, DirectLoadParameters, RoomParameters, SourceParameters } from './schema'

export const GRID = 20

export function defaultParameters(type: 'boiler' | 'chiller'): SourceParameters
export function defaultParameters(type: 'coil'): DirectLoadParameters
export function defaultParameters(type: ComponentType): SourceParameters | DirectLoadParameters
export function defaultParameters(type: ComponentType): SourceParameters | DirectLoadParameters {
  switch (type) {
    case 'boiler':
      return { supply_temp_f: 180 }
    case 'chiller':
      return { supply_temp_f: 44 }
    case 'coil':
      return { coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: 'heating' }
  }
}

/** A new room: cooling, 12,000 BTU/hr, setpoint 75 F (PLAN 60.6). */
export function defaultRoomParameters(): RoomParameters {
  return { mode: 'cooling', load_btu_hr: 12000, setpoint_f: 75 }
}
