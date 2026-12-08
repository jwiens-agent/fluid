// Tester cases for V2.1-T12 AC3/AC7: independent checks of messageInUnits for air units.
import { describe, expect, it } from 'vitest'
import { messageInUnits } from './messages'

describe('T12 tester: messageInUnits', () => {
  it('IP returns the message verbatim', () => {
    const m = 'Room R2: 1313.0 CFM at 76.3 F within 0.1 F, 0.1 F apart, 2451 BTU/hr·F.'
    expect(messageInUnits(m, 'ip')).toBe(m)
  })
  it('SI converts CFM to L/s', () => {
    expect(messageInUnits('airflow of 1313.0 CFM', 'si')).toBe('airflow of 619.7 L/s')
  })
  it('SI treats "within X F" and "X F apart" as temperature differences', () => {
    expect(messageInUnits('within 0.1 F', 'si')).toBe('within 0.1 K')
    expect(messageInUnits('at least 0.1 F apart', 'si')).toBe('at least 0.1 K apart')
    expect(messageInUnits('within 0.1 F and 0.1 F apart', 'si')).not.toMatch(/-17/)
  })
  it('SI keeps absolute temperatures in °C', () => {
    expect(messageInUnits('it reaches 76.3 F, not its 75.0 F setpoint', 'si')).toBe(
      'it reaches 24.6 °C, not its 23.9 °C setpoint',
    )
  })
  it('SI converts BTU/hr·F to W/K', () => {
    expect(messageInUnits('UA of 2451 BTU/hr·F', 'si')).toMatch(/W\/K/)
  })
})
