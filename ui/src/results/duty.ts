/**
 * The derived duty of a coil or room (SPEC R31.4, PLAN L82): what it does to
 * the air or the building. The result format has no duty field, so it comes
 * from the drawing's inputs and the result temperatures. Display only.
 */
import type { AnyObjectResult, Component, Room } from '../model/schema'
import { useFluidStore } from '../store'

export type Duty = 'cooling' | 'heating' | 'none'

/** Two air temperatures this close are equal: the coil is off (the engine's `ZERO_DUTY_TOL_F`, L80). */
const ZERO_DUTY_TOL_F = 1e-9

/** A signed load (R31.3): positive (heat added to the fluid) is cooling, negative is heating. */
export function dutyOfLoad(loadBtuHr: number): Duty {
  if (loadBtuHr > 0) return 'cooling'
  if (loadBtuHr < 0) return 'heating'
  return 'none'
}

/** An Air side coil: leaving air below entering air is cooling, above is heating. */
export function dutyOfTemps(enteringF: number, leavingF: number): Duty {
  const d = leavingF - enteringF
  if (Math.abs(d) <= ZERO_DUTY_TOL_F) return 'none'
  return d < 0 ? 'cooling' : 'heating'
}

/**
 * The duty of a drawing object with a result; `undefined` for an object that
 * has none (boiler, chiller) or that has no result. The sign comes from the
 * drawing's load, because `load_btu_hr` in a result is a magnitude.
 */
export function dutyOf(object: Component | Room, result: AnyObjectResult | undefined): Duty | undefined {
  if (!result) return undefined
  if (!('type' in object)) return dutyOfLoad(object.parameters.load_btu_hr)
  if (object.type !== 'coil') return undefined
  if (object.parameters.coil_type === 'direct_load') return dutyOfLoad(object.parameters.load_btu_hr)
  if (result.kind !== 'coil' || !result.air_side) return undefined
  return dutyOfTemps(result.air_side.entering_air_temp_f, result.air_side.leaving_air_temp_f)
}

/** `dutyOf` for the object with this id, read from the drawing (a canvas node only has a room's placement, not its load). */
export function useDuty(id: string, result: AnyObjectResult | undefined): Duty | undefined {
  const object = useFluidStore((s) =>
    result ? (s.doc.components.find((c) => c.id === id) ?? s.doc.rooms.find((r) => r.id === id)) : undefined,
  )
  return object ? dutyOf(object, result) : undefined
}
