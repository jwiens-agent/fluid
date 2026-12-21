// V2.1.1-T7 criteria 1 and 2: the derived duty of coils and rooms (R31.4, PLAN L82),
// from the real v4 drawings and their pinned engine results.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import type { AnyObjectResult, CalculationResult, ComponentResult, SystemDescription } from '../model/schema'
import { dutyOf, dutyOfLoad, dutyOfTemps } from './duty'
import { formatDuty } from './format'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const drawing = (n: string): SystemDescription => {
  const r = parseDrawing(read(`v4/valid/${n}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const result = (n: string) => read<CalculationResult>(`v4/results/${n}.result.json`).results

/** The duty of every object that has one, by id. */
function duties(doc: SystemDescription, results: Record<string, AnyObjectResult>) {
  const out: Record<string, string> = {}
  for (const o of [...doc.components, ...doc.rooms]) {
    const d = dutyOf(o, results[o.id])
    if (d) out[o.id] = d
  }
  return out
}

const RC_S = drawing('rc-s')
const RC_S_RESULTS = result('rc-s')

/** RC-S results with C1's leaving air set to `leaving(entering)`. */
function withC1Leaving(leaving: (entering: number) => number): Record<string, AnyObjectResult> {
  const c1 = RC_S_RESULTS.C1 as ComponentResult
  const air = c1.air_side!
  return {
    ...RC_S_RESULTS,
    C1: { ...c1, air_side: { ...air, leaving_air_temp_f: leaving(air.entering_air_temp_f) } },
  }
}

describe('criterion 1: the pinned examples', () => {
  it('RC-S: Cooling on C1, C2, R1, R2 and R3, and no duty on the chiller', () => {
    expect(duties(RC_S, RC_S_RESULTS)).toEqual({
      C1: 'cooling',
      C2: 'cooling',
      R1: 'cooling',
      R2: 'cooling',
      R3: 'cooling',
    })
  })

  it('AC5 (boiler): every Direct load coil has a negative load, so Heating', () => {
    const doc = drawing('ac5-parallel-coils')
    const ac5 = read<CalculationResult>('results/ac5.result.json').results
    // The result carries the magnitude (60,000), so the sign can only come from the input.
    expect((ac5.C1 as ComponentResult).load_btu_hr).toBeGreaterThan(0)
    expect(duties(doc, ac5)).toEqual({ C1: 'heating', C2: 'heating', C3: 'heating' })
  })

  it('AC5 with rooms (chiller): positive Direct load coils C2 and C3 are Cooling', () => {
    expect(duties(drawing('ac5-two-rooms'), result('ac5-two-rooms'))).toEqual({
      C1: 'cooling',
      C2: 'cooling',
      C3: 'cooling',
      R1: 'cooling',
      R2: 'cooling',
    })
  })
})

describe('criterion 2 and the Air side rule: result air temperatures', () => {
  const c1 = RC_S.components.find((c) => c.id === 'C1')!

  it('leaving air equal to entering air is None', () => {
    expect(dutyOf(c1, withC1Leaving((t) => t).C1)).toBe('none')
  })
  it('leaving air above entering air is Heating, whatever the setpoint input says', () => {
    expect(dutyOf(c1, withC1Leaving((t) => t + 10).C1)).toBe('heating')
  })
  it('uses the engine\'s 1e-9 F tolerance for "off"', () => {
    expect(dutyOfTemps(55, 55 + 5e-10)).toBe('none')
    expect(dutyOfTemps(55, 55 - 5e-10)).toBe('none')
    expect(dutyOfTemps(55, 55 + 2e-9)).toBe('heating')
    expect(dutyOfTemps(55, 55 - 2e-9)).toBe('cooling')
  })
  it('has no duty without an Air side result', () => {
    expect(dutyOf(c1, undefined)).toBeUndefined()
    expect(dutyOf(c1, { ...(RC_S_RESULTS.C1 as ComponentResult), air_side: undefined })).toBeUndefined()
  })
})

describe('the sign rule: rooms and Direct load coils', () => {
  it('positive is Cooling, negative is Heating, zero is None', () => {
    expect(dutyOfLoad(24000)).toBe('cooling')
    expect(dutyOfLoad(-0.5)).toBe('heating')
    expect(dutyOfLoad(0)).toBe('none')
    expect(dutyOfLoad(-0)).toBe('none')
  })
  it('a room follows its input load, not the magnitude in its result', () => {
    const r1 = RC_S.rooms.find((r) => r.id === 'R1')!
    const at = (load_btu_hr: number) =>
      dutyOf({ ...r1, parameters: { ...r1.parameters, load_btu_hr } }, RC_S_RESULTS.R1)
    expect(at(-24000)).toBe('heating')
    expect(at(0)).toBe('none')
  })
  it('has no duty before there is a result', () => {
    expect(dutyOf(RC_S.rooms[0], undefined)).toBeUndefined()
  })
})

it('labels: Cooling, Heating and None', () => {
  expect([formatDuty('cooling'), formatDuty('heating'), formatDuty('none')]).toEqual(['Cooling', 'Heating', 'None'])
})
