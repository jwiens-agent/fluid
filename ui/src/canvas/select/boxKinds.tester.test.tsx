// Tester cases for V2.1.1-T12: independent checks of the pure box functions and the overlay.
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { boxSelect, objectsInBox } from '../../model/selection'
import { EMPTY_DOC, useFluidStore } from '../../store'
import type { SystemDescription } from '../../model/schema'
import { BoxOverlay } from './BoxOverlay'

const doc: SystemDescription = {
  ...EMPTY_DOC,
  pipes: [
    // U-shape: both ends lie outside a middle box, the middle leg crosses it.
    { id: 'U', route: [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 0 }] },
    { id: 'S', route: [{ x: 3, y: 3 }, { x: 6, y: 3 }] },
  ],
}

describe('T12 tester: pipes and ducts selected whole', () => {
  it('crossing box touching only the middle of a leg selects the pipe', () => {
    expect(objectsInBox(doc, { x: 12, y: 12 }, { x: 8, y: 8 }, 'crossing')).toEqual(['U'])
  })
  it('window box over the same area selects nothing', () => {
    expect(objectsInBox(doc, { x: 8, y: 8 }, { x: 12, y: 12 }, 'window')).toEqual([])
  })
  it('window selects a pipe only when fully inside; crossing a miss selects nothing', () => {
    expect(objectsInBox(doc, { x: 2, y: 2 }, { x: 7, y: 4 }, 'window')).toEqual(['S'])
    expect(objectsInBox(doc, { x: 40, y: 40 }, { x: 30, y: 30 }, 'crossing')).toEqual([])
  })
  it('boxSelect uses drag direction and Ctrl adds keeping order', () => {
    expect(boxSelect(doc, [], { x: 7, y: 4 }, { x: 2, y: 2 }, false)).toEqual(['S'])
    expect(boxSelect(doc, ['U'], { x: 2, y: 2 }, { x: 7, y: 4 }, true)).toEqual(['U', 'S'])
  })
})

describe('T12 tester: overlay style', () => {
  it('solid for window, dashed for crossing', () => {
    render(<BoxOverlay />)
    act(() => useFluidStore.setState({ gesture: { kind: 'box', from: { x: 1, y: 1 }, to: { x: 5, y: 5 }, additive: false } as never }))
    let el = screen.getByTestId('box-overlay')
    expect(el.getAttribute('data-box-kind')).toBe('window')
    expect(el.style.border).toContain('solid')
    act(() => useFluidStore.setState({ gesture: { kind: 'box', from: { x: 5, y: 5 }, to: { x: 1, y: 1 }, additive: false } as never }))
    el = screen.getByTestId('box-overlay')
    expect(el.getAttribute('data-box-kind')).toBe('crossing')
    expect(el.style.border).toContain('dashed')
  })
})
