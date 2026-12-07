import { describe, expect, it } from 'vitest'
import { messageInUnits } from './messages'

// [name, engine wording rendered with sample numbers, expected SI text]
const CASES: [string, string, string][] = [
  [
    'flow_conflict',
    'Coil C1 is in series with Coil C2, but needs 3600.0 lb/hr while Coil C2 sets 7200.0 lb/hr (more than 5.0% apart). Give them matching loads and dTs, or put them in parallel branches.',
    'Coil C1 is in series with Coil C2, but needs 0.454 kg/s while Coil C2 sets 0.907 kg/s (more than 5.0% apart). Give them matching loads and dTs, or put them in parallel branches.',
  ],
  [
    'internal flow',
    'Internal error: Pipe P3 was given a flow of 3600 lb/hr, which is not a positive number. Please report this.',
    'Internal error: Pipe P3 was given a flow of 0.454 kg/s, which is not a positive number. Please report this.',
  ],
  [
    'zero_flow',
    'Pipe P10: the solved flow is 0.000 lb/hr, so it carries no flow. Check the loads.',
    'Pipe P10: the solved flow is 0.000 kg/s, so it carries no flow. Check the loads.',
  ],
  [
    'reverse_flow',
    'Pipe P2: the flow balance needs 3600.000 lb/hr to run backwards through it. Fix the layout.',
    'Pipe P2: the flow balance needs 0.454 kg/s to run backwards through it. Fix the layout.',
  ],
  [
    'invalid supply temperature',
    'B1: supply temperature must be a number from 32 to 250 F (got 300). Set a temperature in that range.',
    'B1: supply temperature must be a number from 0.0 to 121.1 °C (got 148.9 °C). Set a temperature in that range.',
  ],
  [
    'invalid load',
    'CH2: load must be a number greater than 0 BTU/hr (got -5000). Enter a positive load.',
    'CH2: load must be a number greater than 0.00 kW (got -1.47 kW). Enter a positive load.',
  ],
  [
    'invalid dT',
    'C1: design dT must be a number greater than 0 F (got -18). Enter a positive dT.',
    'C1: design dT must be a number greater than 0.0 K (got -10.0 K). Enter a positive dT.',
  ],
  [
    'coil outlet range',
    'Coil C1: with an inlet of 180.0 F and a dT of 180 F the outlet would be 0.0 F, outside the supported 32 to 250 F range. Lower the dT or change the supply temperature.',
    'Coil C1: with an inlet of 82.2 °C and a dT of 100.0 K the outlet would be -17.8 °C, outside the supported 0.0 to 121.1 °C range. Lower the dT or change the supply temperature.',
  ],
  [
    'coil load and dT',
    'Coil C1: load 10000 BTU/hr with a dT of 0 F does not give a usable flow. Check the load and dT.',
    'Coil C1: load 2.93 kW with a dT of 0.0 K does not give a usable flow. Check the load and dT.',
  ],
  [
    'source_load_reversed',
    'Boiler B1: it absorbed 10000 BTU/hr of heat instead of doing its normal job (its return water is 212.0 F against a supply of 32.0 F). Check for another source in series with it.',
    'Boiler B1: it absorbed 2.93 kW of heat instead of doing its normal job (its return water is 100.0 °C against a supply of 0.0 °C). Check for another source in series with it.',
  ],
  [
    'series_dt_adjusted',
    'Coil C2: actual dT is 18.00 F instead of the 20 F entered.',
    'Coil C2: actual dT is 10.0 K instead of the 11.1 K entered.',
  ],
  [
    'thermal range',
    'Boiler B1: the water leaving it would be outside the supported 32 to 250 F range (pipe P4). Change the supply temperature, load or dT so every temperature stays within 32 to 250 F.',
    'Boiler B1: the water leaving it would be outside the supported 0.0 to 121.1 °C range (pipe P4). Change the supply temperature, load or dT so every temperature stays within 0.0 to 121.1 °C.',
  ],
  [
    'water range',
    'Internal error: value outside the water property range (32..=250 F)',
    'Internal error: value outside the water property range (0.0..=121.1 °C)',
  ],
]

describe('messageInUnits', () => {
  for (const [name, ip, si] of CASES) {
    it(`${name}: SI conversion`, () => {
      expect(messageInUnits(ip, 'si')).toBe(si)
    })
    it(`${name}: unchanged (same string) in IP`, () => {
      expect(messageInUnits(ip, 'ip')).toBe(ip)
    })
  }

  it('leaves messages without quantities unchanged in SI', () => {
    const m = 'Pipe P1 is not connected at one end.'
    expect(messageInUnits(m, 'si')).toBe(m)
    expect(messageInUnits('', 'si')).toBe('')
  })

  it('never converts ids or percentages', () => {
    const m = 'B1, CH2 and P10 are within 5.0% of F2 and 12 % of GPM3.'
    expect(messageInUnits(m, 'si')).toBe(m)
  })

  it('converts a token at the start and end of the text', () => {
    expect(messageInUnits('212 F', 'si')).toBe('100.0 °C')
    expect(messageInUnits('needs 60 GPM', 'si')).toBe('needs 3.785 L/s')
  })

  it('does not convert numbers glued to ids or lacking a unit separator', () => {
    expect(messageInUnits('P3 F is odd; 5F too', 'si')).toBe('P3 F is odd; 5F too')
  })
})
