// Tester (round 1, PR #92). Strings below were captured from the live fluid-api through the
// browser (Issues panel text, IP) and the SI text the UI showed for the same message. Independent
// of the developer's samples: different fixtures/values where possible, plus edge cases.
import { describe, expect, it } from 'vitest'
import { messageInUnits } from './messages'

const IP_LEFTOVER = /\d (F|BTU\/hr|GPM|CFM|lb\/hr)\b/

const LIVE: [string, string, string][] = [
  [
    'RC-B capacity (grouped numbers)',
    'Coil C1: its nominal capacity of 200,000 BTU/hr is more than a parallel flow coil can give at its nominal flows, at most 181,910 BTU/hr. Lower the nominal capacity, raise the nominal flows, or change the configuration.',
    'Coil C1: its nominal capacity of 58.61 kW is more than a parallel flow coil can give at its nominal flows, at most 53.31 kW. Lower the nominal capacity, raise the nominal flows, or change the configuration.',
  ],
  [
    'nominal EWT range',
    'Coil C1: its nominal entering water temperature must be between 32 and 250 F. Fix `parameters.nominal.entering_water_temp_f` and try again.',
    'Coil C1: its nominal entering water temperature must be between 0.0 and 121.1 °C. Fix `parameters.nominal.entering_water_temp_f` and try again.',
  ],
  [
    'nominal EAT range',
    'Coil C1: its nominal entering air temperature must be between -99.67 and 302 F. Fix `parameters.nominal.entering_air_temp_f` and try again.',
    'Coil C1: its nominal entering air temperature must be between -73.2 and 150.0 °C. Fix `parameters.nominal.entering_air_temp_f` and try again.',
  ],
  [
    'setpoint too hot (both messages the engine gives)',
    'Coil C1: its leaving air temperature must be between -99.67 and 302 F. Fix `parameters.leaving_air_temp_f` and try again. Coil C1: setpoint must be a number from -99.67 to 302 F (got 400). Set a temperature in that range.',
    'Coil C1: its leaving air temperature must be between -73.2 and 150.0 °C. Fix `parameters.leaving_air_temp_f` and try again. Coil C1: setpoint must be a number from -73.2 to 150.0 °C (got 204.4 °C). Set a temperature in that range.',
  ],
  [
    'wrong side on RC-S C1 set to heating',
    'Coil C1: it is set to heating with a leaving air temperature of 55.0 F, but the air entering it is already 73.9 F. Raise the leaving air temperature above the entering air temperature, or set the coil to cooling.',
    'Coil C1: it is set to heating with a leaving air temperature of 12.8 °C, but the air entering it is already 23.3 °C. Raise the leaving air temperature above the entering air temperature, or set the coil to cooling.',
  ],
  [
    'max water below nominal (rc-k-max-11 style)',
    'Coil C1: its maximum water flow of 11.00 GPM is below its nominal water flow of 12.00 GPM. Enter at least the nominal flow, or clear the field to use 2 × nominal.',
    'Coil C1: its maximum water flow of 0.694 L/s is below its nominal water flow of 0.757 L/s. Enter at least the nominal flow, or clear the field to use 2 × nominal.',
  ],
  [
    'unusable entering water',
    'Coil C1: its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature.',
    'Coil C1: its entering water is 14.4 °C, which cannot cool the air to its 12.8 °C leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature.',
  ],
]

describe('tester round 1: live engine messages in IP and SI', () => {
  it.each(LIVE)('%s', (_n, ip, si) => {
    expect(messageInUnits(ip, 'ip')).toBe(ip)
    expect(messageInUnits(ip, 'si')).toBe(si)
    expect(messageInUnits(ip, 'si')).not.toMatch(IP_LEFTOVER)
  })
  it('SI conversion is stable: applying it twice changes nothing', () => {
    for (const [, ip] of LIVE) {
      const once = messageInUnits(ip, 'si')
      expect(messageInUnits(once, 'si')).toBe(once)
    }
  })
})

describe('tester round 1: grouped numbers and between ranges (edge cases)', () => {
  it('a grouped number with several groups converts as one quantity', () => {
    // 1,000,000 BTU/hr = 293.07 kW (1 BTU/hr = 0.29307107 W); never "1,000,000" left behind
    const out = messageInUnits('it needs 1,000,000 BTU/hr.', 'si')
    expect(out).not.toContain('BTU')
    expect(out).not.toContain('1,000,000')
    expect(out).toMatch(/^it needs 293(\.\d+)? kW\.$/)
  })
  it('a grouped number with decimals converts', () => {
    const out = messageInUnits('at most 1,234.5 BTU/hr here', 'si')
    expect(out).not.toContain('BTU')
    expect(out).not.toContain('1,234')
  })
  it('an ungrouped control and a grouped value agree (12,000 == 12000)', () => {
    expect(messageInUnits('x 12,000 BTU/hr y', 'si')).toBe(messageInUnits('x 12000 BTU/hr y', 'si'))
    expect(messageInUnits('x 12000 BTU/hr y', 'si')).toBe('x 3.52 kW y')
  })
  it('between ranges with negative bounds convert both bounds, one unit', () => {
    expect(messageInUnits('must be between -40 and 104 F.', 'si')).toBe('must be between -40.0 and 40.0 °C.')
  })
  it('the existing "to" range form still works', () => {
    expect(messageInUnits('from -40 to 104 F.', 'si')).toBe('from -40.0 to 40.0 °C.')
  })
  it('IP stays verbatim for grouped and between forms', () => {
    const s = 'a of 200,000 BTU/hr, b between 32 and 250 F, c 12000 BTU/hr, d from 1 to 2 F'
    expect(messageInUnits(s, 'ip')).toBe(s)
  })
  it('a message with no quantities is untouched in SI', () => {
    const s = 'Room R8 is not connected to any Air side coil. Connect it with ducts to a coil\'s air ports.'
    expect(messageInUnits(s, 'si')).toBe(s)
  })
})
