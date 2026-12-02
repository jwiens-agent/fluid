import { describe, expect, it } from 'vitest'
import { nextId } from './ids'

describe('nextId', () => {
  it('starts at 1 for each prefix', () => {
    expect(nextId('boiler', [])).toBe('B1')
    expect(nextId('chiller', [])).toBe('CH1')
    expect(nextId('coil', [])).toBe('C1')
    expect(nextId('junction', [])).toBe('J1')
    expect(nextId('pipe', [])).toBe('P1')
  })

  it('uses 1 + the highest number in use, not the first gap', () => {
    expect(nextId('coil', ['C1', 'C7', 'C3'])).toBe('C8')
  })

  it('keeps prefixes independent (C does not match CH)', () => {
    expect(nextId('coil', ['CH9', 'B4', 'J2'])).toBe('C1')
    expect(nextId('chiller', ['C9'])).toBe('CH1')
  })

  it('never returns a live id, even a non-numeric or odd one', () => {
    const used = new Set(['B1', 'B2', 'Boiler', 'B03'])
    const id = nextId('boiler', used)
    expect(used.has(id)).toBe(false)
    expect(id).toBe('B4')
  })

  it('does not reuse a deleted id while a higher one is live', () => {
    expect(nextId('pipe', ['P2'])).toBe('P3')
  })
})
