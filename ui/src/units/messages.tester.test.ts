import { describe, expect, it } from 'vitest'
import { messageInUnits } from './messages'

describe('tester: issue-message conversion', () => {
  it('range with got', () => {
    expect(messageInUnits('from 32 to 250 F (got 212)', 'si')).toBe('from 0.0 to 121.1 °C (got 100.0 °C)')
  })
  it('flows and load', () => {
    expect(messageInUnits('needs 7936.64144 lb/hr', 'si')).toBe('needs 1.000 kg/s')
    expect(messageInUnits('load 60000 BTU/hr ok', 'si')).toBe('load 17.58 kW ok')
    expect(messageInUnits('flow 60 GPM.', 'si')).toBe('flow 3.785 L/s.')
  })
  it('dT vs absolute', () => {
    expect(messageInUnits('inlet 180 F and a dT of 20 F', 'si')).toBe('inlet 82.2 °C and a dT of 11.1 K')
    expect(messageInUnits('the 20 F entered', 'si')).toBe('the 11.1 K entered')
  })
  it('untouched', () => {
    const m = 'Pipe P10 B1 CH2 at 12 % with 5F'
    expect(messageInUnits(m, 'si')).toBe(m)
    expect(messageInUnits('x 5 F', 'ip')).toBe('x 5 F')
  })
})
