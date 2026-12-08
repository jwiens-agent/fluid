import { describe, expect, it } from 'vitest'
import { addToSelection, boxRect, boxSelect, clickSelection, objectsInBox, pruneSelection, removeFromSelection } from './selection'
import type { SystemDescription } from './schema'

/**
 * B1 box x 8..12, y 4..6. C1 box x 18..22, y 4..6. J1 at (14,5).
 * P1 B1.out(12,5) → J1(14,5). P2 J1 → C1.in(18,5) via a bend at (14,9)... kept simple: straight.
 * P3 open pipe from J1 down to (14,12) then (16,12).
 */
const doc: SystemDescription = {
  version: 3, rooms: [], duct_nodes: [], ducts: [],
  components: [
    { id: 'B1', type: 'boiler', position: { x: 10, y: 5 }, parameters: { supply_temp_f: 180 } },
    { id: 'C1', type: 'coil', position: { x: 20, y: 5 }, airside: { position: { x: 20, y: 5 } }, parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' } },
  ],
  nodes: [{ id: 'J1', position: { x: 14, y: 5 } }],
  pipes: [
    { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [{ x: 12, y: 5 }, { x: 14, y: 5 }] },
    { id: 'P2', a: { id: 'J1' }, b: { id: 'C1', port: 'in' }, route: [{ x: 14, y: 5 }, { x: 18, y: 5 }] },
    { id: 'P3', a: { id: 'J1' }, route: [{ x: 14, y: 5 }, { x: 14, y: 12 }, { x: 16, y: 12 }] },
  ],
}

describe('click semantics', () => {
  it('plain click selects only the object', () => {
    expect(clickSelection(['B1', 'C1'], 'J1')).toEqual(['J1'])
    expect(clickSelection([], 'P1')).toEqual(['P1'])
  })
  it('Ctrl or Cmd adds, without duplicates, in insertion order', () => {
    expect(clickSelection(['B1'], 'C1', { ctrlKey: true })).toEqual(['B1', 'C1'])
    expect(clickSelection(['B1'], 'C1', { metaKey: true })).toEqual(['B1', 'C1'])
    expect(clickSelection(['B1', 'C1'], 'B1', { ctrlKey: true })).toEqual(['B1', 'C1'])
  })
  it('Shift removes (and removing an absent id changes nothing)', () => {
    expect(clickSelection(['B1', 'C1', 'J1'], 'C1', { shiftKey: true })).toEqual(['B1', 'J1'])
    expect(clickSelection(['B1'], 'C1', { shiftKey: true })).toEqual(['B1'])
    expect(clickSelection(['B1', 'C1'], 'C1', { shiftKey: true, ctrlKey: true })).toEqual(['B1'])
  })
  it('empty canvas clears, whatever the modifiers', () => {
    expect(clickSelection(['B1', 'C1'], null)).toEqual([])
    expect(clickSelection(['B1'], null, { ctrlKey: true })).toEqual([])
    expect(clickSelection(['B1'], null, { shiftKey: true })).toEqual([])
  })
  it('does not mutate the input', () => {
    const sel = Object.freeze(['B1']) as readonly string[]
    expect(addToSelection(sel, ['C1', 'C1'])).toEqual(['B1', 'C1'])
    expect(removeFromSelection(sel, 'B1')).toEqual([])
    expect(sel).toEqual(['B1'])
  })
})

describe('pruneSelection', () => {
  it('drops ids that are not in the document, keeping order', () => {
    expect(pruneSelection(['P2', 'X9', 'B1', 'J1', 'P7'], doc)).toEqual(['P2', 'B1', 'J1'])
    expect(pruneSelection([], doc)).toEqual([])
  })
})

describe('box select: fully inside (E11)', () => {
  it('boxRect accepts corners in any order and fractional values', () => {
    expect(boxRect({ x: 5.5, y: 9 }, { x: 1, y: 2.25 })).toEqual({ x: 1, y: 2.25, w: 4.5, h: 6.75 })
  })

  it('selects everything when the box covers the whole drawing', () => {
    expect(boxSelect(doc, [], { x: 0, y: 0 }, { x: 30, y: 20 }, false)).toEqual(['B1', 'C1', 'J1', 'P1', 'P2', 'P3'])
  })

  it('a component is selected only when its whole box is inside', () => {
    expect(objectsInBox(doc, { x: 8, y: 4 }, { x: 12, y: 6 })).toEqual(['B1'])
    // one cell short on any side
    expect(objectsInBox(doc, { x: 8.5, y: 4 }, { x: 12, y: 6 })).toEqual([])
    expect(objectsInBox(doc, { x: 8, y: 4 }, { x: 11.9, y: 6 })).toEqual([])
    expect(objectsInBox(doc, { x: 8, y: 4 }, { x: 12, y: 5.9 })).toEqual([])
    expect(objectsInBox(doc, { x: 8, y: 4.1 }, { x: 12, y: 6 })).toEqual([])
  })

  it('a junction is selected when its point is inside, edge included', () => {
    expect(objectsInBox(doc, { x: 13, y: 4 }, { x: 15, y: 6 })).toEqual(['J1'])
    expect(objectsInBox(doc, { x: 14, y: 4 }, { x: 15, y: 6 })).toEqual(['J1'])
    expect(objectsInBox(doc, { x: 14.5, y: 4 }, { x: 15, y: 6 })).toEqual([])
  })

  it('a pipe is selected only when every route point is inside', () => {
    // P1 spans (12,5)-(14,5): inside; P2 reaches (18,5): not; P3 bends to (16,12): not.
    expect(objectsInBox(doc, { x: 12, y: 4 }, { x: 14, y: 6 })).toEqual(['J1', 'P1'])
    // a long pipe merely passing through the box is not grabbed
    expect(objectsInBox(doc, { x: 15, y: 4 }, { x: 17, y: 6 })).toEqual([])
    // P3 fully inside
    expect(objectsInBox(doc, { x: 13, y: 4 }, { x: 17, y: 13 })).toEqual(['J1', 'P3'])
  })

  it('corners can be dragged in any direction', () => {
    expect(objectsInBox(doc, { x: 12, y: 6 }, { x: 8, y: 4 })).toEqual(['B1'])
  })

  it('additive mode adds to the selection; replace mode replaces it', () => {
    expect(boxSelect(doc, ['C1'], { x: 8, y: 4 }, { x: 12, y: 6 }, true)).toEqual(['C1', 'B1'])
    expect(boxSelect(doc, ['C1'], { x: 8, y: 4 }, { x: 12, y: 6 }, false)).toEqual(['B1'])
    // already selected ids are not duplicated
    expect(boxSelect(doc, ['B1'], { x: 8, y: 4 }, { x: 12, y: 6 }, true)).toEqual(['B1'])
  })

  it('an empty box: replace clears, additive keeps; zero-area selects nothing', () => {
    expect(boxSelect(doc, ['C1'], { x: 40, y: 40 }, { x: 45, y: 45 }, false)).toEqual([])
    expect(boxSelect(doc, ['C1'], { x: 40, y: 40 }, { x: 45, y: 45 }, true)).toEqual(['C1'])
    expect(objectsInBox(doc, { x: 14, y: 5 }, { x: 14, y: 5 })).toEqual([])
    expect(objectsInBox(doc, { x: 14, y: 4 }, { x: 14, y: 6 })).toEqual([])
  })

  it('works on an empty document and at negative coordinates', () => {
    expect(objectsInBox({ version: 3, rooms: [], duct_nodes: [], ducts: [], components: [], nodes: [], pipes: [] }, { x: 0, y: 0 }, { x: 9, y: 9 })).toEqual([])
    const neg: SystemDescription = {
      version: 3, rooms: [], duct_nodes: [], ducts: [],
      components: [],
      nodes: [{ id: 'J1', position: { x: -5, y: -3 } }],
      pipes: [],
    }
    expect(objectsInBox(neg, { x: -6, y: -4 }, { x: -4, y: -2 })).toEqual(['J1'])
  })
})
