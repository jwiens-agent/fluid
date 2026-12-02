/**
 * Default component parameters: boiler 180 F; chiller 44 F; coil
 * 10,000 BTU/hr, dT 20, heating (section 6 of `docs/PLAN.md`).
 */
import type { CoilParameters, ComponentType, SourceParameters } from './schema'

export const GRID = 20

export function defaultParameters(type: 'boiler' | 'chiller'): SourceParameters
export function defaultParameters(type: 'coil'): CoilParameters
export function defaultParameters(type: ComponentType): SourceParameters | CoilParameters
export function defaultParameters(type: ComponentType): SourceParameters | CoilParameters {
  switch (type) {
    case 'boiler':
      return { supply_temp_f: 180 }
    case 'chiller':
      return { supply_temp_f: 44 }
    case 'coil':
      return { load_btu_hr: 10000, dt_f: 20, mode: 'heating' }
  }
}
