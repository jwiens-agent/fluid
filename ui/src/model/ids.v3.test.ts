// V2.1-T8 (L22): id prefixes R (room), DJ (duct junction), D (duct) and their independence.
import { describe, expect, it } from 'vitest'
import { ID_PREFIX, nextId } from './ids'

describe('v3 id prefixes', () => {
  it('are R, DJ and D', () => {
    expect(ID_PREFIX.room).toBe('R')
    expect(ID_PREFIX.duct_junction).toBe('DJ')
    expect(ID_PREFIX.duct).toBe('D')
  })

  it('start at 1', () => {
    expect(nextId('room', [])).toBe('R1')
    expect(nextId('duct_junction', [])).toBe('DJ1')
    expect(nextId('duct', [])).toBe('D1')
  })

  it('continue after the highest number in use', () => {
    expect(nextId('room', ['R1', 'R4'])).toBe('R5')
    expect(nextId('duct_junction', ['DJ2'])).toBe('DJ3')
    expect(nextId('duct', ['D9', 'D2'])).toBe('D10')
  })

  it('do not collide with each other or with the water prefixes', () => {
    const used = ['DJ7', 'D3', 'R2', 'C5', 'CH4', 'J8', 'P6', 'B1']
    expect(nextId('duct', used)).toBe('D4') // DJ7 is not a D<n>
    expect(nextId('duct_junction', used)).toBe('DJ8')
    expect(nextId('room', used)).toBe('R3')
    expect(nextId('coil', used)).toBe('C6') // R2, D3 do not count
    expect(nextId('junction', used)).toBe('J9') // DJ7 does not count for J
    expect(nextId('pipe', used)).toBe('P7')
  })
})
