/**
 * V2.1.1-T8: placement per view (SPEC R25, PLAN 70.1.3 to 70.1.6, 70.3).
 * Criterion 2 (coil type switches), the lens by placement, and the owner's
 * invariant: a coil that is not placed in a view has no pipe or duct there.
 */
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { deleteCount } from '../canvas/deleteGuard'
import { EMPTY_DOC, useFluidStore } from '../store'
import { parseDrawing } from './checkDrawing'
import type { CoilComponent, Pipe, SystemDescription } from './schema'
import { unplacedCoils, viewDoc, viewOf, type View } from './views'

const st = () => useFluidStore.getState()
const coil = (id = 'C1') => st().doc.components.find((c) => c.id === id) as CoilComponent
const unplaced = (view: View) => unplacedCoils(st().doc, view).map((c) => c.id)
const shown = (view: View) => viewDoc(st().doc, view).components.map((c) => c.id)
const past = () => st().history.past.length

const pipe = (id: string, from: [number, number], to: [number, number]): Pipe => ({
  id,
  route: [
    { x: from[0], y: from[1] },
    { x: to[0], y: to[1] },
  ],
})

/** The owner's invariant (T4): no stored end names a coil that is not placed in that view. */
function expectInvariant(doc: SystemDescription = st().doc): void {
  const water = new Set(unplacedCoils(doc, 'water').map((c) => c.id))
  const air = new Set(doc.components.filter((c) => (c as CoilComponent).airside === undefined).map((c) => c.id))
  for (const p of doc.pipes) for (const e of [p.a, p.b]) if (e) expect(water.has(e.id), `${p.id} on ${e.id}`).toBe(false)
  for (const d of doc.ducts) for (const e of [d.a, d.b]) if (e) expect(air.has(e.id), `${d.id} on ${e.id}`).toBe(false)
}

function open(file: string): SystemDescription {
  const r = parseDrawing(JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/${file}`, 'utf8')))
  if (!r.ok) throw new Error((r as { message: string }).message)
  return r.doc
}

/** C1 placed at (10,10) in both views, a pipe on each water port and a duct on each air port. */
function bothPlaced(): void {
  st().resetDocument({
    ...EMPTY_DOC,
    pipes: [pipe('P1', [2, 10], [8, 10]), pipe('P2', [12, 10], [18, 10])],
    ducts: [pipe('D1', [2, 30], [8, 30]), pipe('D2', [12, 30], [18, 30])],
  })
  st().addObject('coil', { x: 10, y: 10 })
  st().setView('airside')
  st().placeCoil('C1', { x: 10, y: 30 })
}

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
  useFluidStore.setState({ notice: null, clipboard: null, clipboardView: null })
})

describe('a new coil is placed in one view only (70.1.5)', () => {
  it('Water: position, no airside; listed in the Airside tab only', () => {
    st().addObject('coil', { x: 10, y: 10 })
    expect(coil().position).toEqual({ x: 10, y: 10 })
    expect('airside' in coil()).toBe(false)
    expect(shown('water')).toEqual(['C1'])
    expect(shown('airside')).toEqual([])
    expect([unplaced('water'), unplaced('airside')]).toEqual([[], ['C1']])
  })

  it('Airside: airside, no position; listed in the Water tab only', () => {
    st().setView('airside')
    st().addObject('coil', { x: 10, y: 10 })
    expect('position' in coil()).toBe(false)
    expect(coil().airside).toEqual({ position: { x: 10, y: 10 } })
    expect(shown('water')).toEqual([])
    expect(shown('airside')).toEqual(['C1'])
    expect([unplaced('water'), unplaced('airside')]).toEqual([['C1'], []])
  })

  it('a pasted coil is placed in the Water view only', () => {
    bothPlaced()
    st().setView('water')
    st().select('C1')
    st().copy()
    st().paste({ x: 40, y: 40 })
    expect(coil('C2').position).toEqual({ x: 40, y: 40 })
    expect('airside' in coil('C2')).toBe(false)
  })

  it('both one-view drawings survive a save and re-open unchanged', () => {
    st().addObject('coil', { x: 10, y: 10 })
    st().setView('airside')
    st().addObject('coil', { x: 20, y: 20 })
    const r = parseDrawing(JSON.parse(JSON.stringify(st().doc)))
    expect(r.ok && JSON.stringify(r.doc)).toBe(JSON.stringify(st().doc))
  })
})

describe('the lens by placement (70.1.3)', () => {
  it('the Water view is the document itself while every component is placed', () => {
    st().addObject('coil', { x: 10, y: 10 })
    expect(viewDoc(st().doc, 'water')).toBe(st().doc)
  })

  it('an edit in Water keeps an unplaced coil, in its place in the array', () => {
    st().addObject('boiler', { x: 0, y: 0 })
    st().setView('airside')
    st().addObject('coil', { x: 10, y: 10 })
    st().setView('water')
    st().addObject('chiller', { x: 20, y: 0 })
    const before = coil()
    st().select('B1')
    st().moveSelection({ x: 1, y: 0 })
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1', 'C1', 'CH1'])
    expect(coil()).toBe(before)
    st().select('B1')
    st().deleteSelection()
    expect(st().doc.components.map((c) => c.id)).toEqual(['C1', 'CH1'])
  })

  it('viewOf: a Direct load coil belongs to the Water view only (R25.2)', () => {
    st().addObject('coil', { x: 10, y: 10 })
    expect(viewOf(st().doc, 'C1')).toBe('both')
    st().setCoilType(['C1'], 'direct_load')
    expect(viewOf(st().doc, 'C1')).toBe('water')
  })

  it('coil-without-position.json opens with the pipe ends on C1 open', () => {
    const d = open('v4/valid/coil-without-position.json')
    expect(unplacedCoils(d, 'water').map((c) => c.id)).toEqual(['C1'])
    expect(d.pipes.flatMap((p) => [p.a, p.b]).some((e) => e?.id === 'C1')).toBe(false)
    expectInvariant(d)
  })
})

describe('placing an unplaced coil (R25.4)', () => {
  it('connects the pipes and ducts that end on its connectors, in one step', () => {
    bothPlaced()
    expect(st().doc.pipes.map((p) => [p.a, p.b])).toEqual([
      [undefined, { id: 'C1', port: 'in' }],
      [{ id: 'C1', port: 'out' }, undefined],
    ])
    expect(st().doc.ducts.map((d) => [d.a, d.b])).toEqual([
      [undefined, { id: 'C1', port: 'in' }],
      [{ id: 'C1', port: 'out' }, undefined],
    ])
    expect(past()).toBe(2)
    expect(st().selection).toEqual(['C1'])
    st().undo()
    expect(unplaced('airside')).toEqual(['C1'])
    expectInvariant()
    st().redo()
    expect(coil().airside).toEqual({ position: { x: 10, y: 30 } })
  })

  it('places in Water too, and never touches the Airside placement', () => {
    st().setView('airside')
    st().addObject('coil', { x: 10, y: 10 })
    const air = coil().airside
    st().setView('water')
    expect(st().placeCoil('C1', { x: 3, y: 4 })).toBe(true)
    expect(coil().position).toEqual({ x: 3, y: 4 })
    expect(coil().airside).toEqual(air)
    expect(Object.keys(coil())).toEqual(['id', 'type', 'position', 'airside', 'parameters'])
  })

  it('uses the given connector layout; a stored Water layout wins', () => {
    st().addObject('coil', { x: 10, y: 10 }, { sides: 'top-bottom', switched: false })
    st().setView('airside')
    st().placeCoil('C1', { x: 1, y: 1 }, { sides: 'left', switched: true })
    expect(coil().airside).toEqual({ position: { x: 1, y: 1 }, connectors: { sides: 'left', switched: true } })
    expect(coil().connectors).toEqual({ sides: 'top-bottom' })
  })

  it('does nothing for a coil that is already placed, is Direct load in Airside, or does not exist', () => {
    st().addObject('coil', { x: 10, y: 10 })
    const doc = st().doc
    expect(st().placeCoil('C1', { x: 1, y: 1 })).toBe(false)
    expect(st().placeCoil('nope', { x: 1, y: 1 })).toBe(false)
    expect(st().doc).toBe(doc)
    st().setCoilType(['C1'], 'direct_load')
    st().setView('airside')
    expect(st().placeCoil('C1', { x: 1, y: 1 })).toBe(false)
    expect(st().notice).toBeNull()
  })

  it('refuses a point outside the drawing area with the notice', () => {
    st().addObject('coil', { x: 10, y: 10 })
    st().setView('airside')
    const doc = st().doc
    expect(st().placeCoil('C1', { x: 1000001, y: 0 })).toBe(false)
    expect(st().doc).toBe(doc)
    expect(st().notice).toMatch(/drawing area/)
  })
})

describe('coil type switches (criterion 2, V2.1.1-2)', () => {
  for (const view of ['water', 'airside'] as const) {
    it(`from the ${view} view: each switch is one undo step and the ducts open`, () => {
      bothPlaced()
      st().setView(view)
      st().select('C1')
      const placed = st().doc
      const n = past()

      st().setCoilType(['C1'], 'direct_load')
      const direct = st().doc
      expect(past()).toBe(n + 1)
      expect('airside' in coil()).toBe(false)
      expect(shown('airside')).toEqual([])
      expect(unplaced('airside')).toEqual([])
      expect(direct.ducts.map((d) => [d.a, d.b])).toEqual([[undefined, undefined], [undefined, undefined]])
      expect(direct.pipes).toEqual(placed.pipes)
      expect(st().selection).toEqual(view === 'water' ? ['C1'] : [])
      expectInvariant()

      st().setCoilType(['C1'], 'air_side')
      const back = st().doc
      expect(past()).toBe(n + 2)
      expect('airside' in coil()).toBe(false)
      expect(shown('airside')).toEqual([])
      expect(unplaced('airside')).toEqual(['C1'])
      expectInvariant()

      st().undo()
      expect(st().doc).toEqual(direct)
      expectInvariant()
      st().undo()
      expect(st().doc).toEqual(placed)
      expectInvariant()
      st().redo()
      st().redo()
      expect(st().doc).toEqual(back)
      expectInvariant()
    })
  }

  it('a coil placed only in Airside that becomes Direct load goes to the Water tab', () => {
    st().setView('airside')
    st().addObject('coil', { x: 10, y: 10 })
    st().setCoilType(['C1'], 'direct_load')
    expect([shown('water'), shown('airside')]).toEqual([[], []])
    expect([unplaced('water'), unplaced('airside')]).toEqual([['C1'], []])
    st().setView('water')
    expect(st().placeCoil('C1', { x: 5, y: 5 })).toBe(true)
    expect(shown('water')).toEqual(['C1'])
  })
})

describe('editing and deleting an unplaced coil', () => {
  for (const view of ['water', 'airside'] as const) {
    it(`${view}: edits reach the coil, are one step each and keep it unplaced and selected`, () => {
      const other = view === 'water' ? 'airside' : 'water'
      st().setView(other)
      st().addObject('coil', { x: 10, y: 10 })
      st().setView(view)
      st().select('C1')
      let n = past()
      const step = (fn: () => void) => {
        fn()
        expect(past()).toBe(++n)
        expect(unplaced(view)).toEqual(['C1'])
        expect(st().selection).toEqual(['C1'])
      }
      step(() => st().rename('C1', 'North coil'))
      expect(coil().name).toBe('North coil')
      step(() => st().setColor(['C1'], '#112233'))
      expect(coil().color).toBe('#112233')
      step(() => st().updateParameters('C1', { leaving_air_temp_f: 58 }))
      step(() => st().updateParametersMany(['C1'], { leaving_air_temp_f: 59 }))
      expect(coil().parameters).toMatchObject({ leaving_air_temp_f: 59 })
      step(() => st().setAirSideField(['C1'], ['max_water_gpm'], 7))
      expect(coil().parameters).toMatchObject({ max_water_gpm: 7 })
    })

    it(`${view}: Delete removes the coil and what is attached to it in the other view, in one step`, () => {
      const other = view === 'water' ? 'airside' : 'water'
      const lines = [pipe('X1', [2, 10], [8, 10]), pipe('X2', [30, 1], [35, 1])]
      st().resetDocument({ ...EMPTY_DOC, [other === 'water' ? 'pipes' : 'ducts']: lines })
      st().setView(other)
      st().addObject('coil', { x: 10, y: 10 })
      st().setView(view)
      st().select('C1')
      const before = st().doc
      const n = past()
      expect(deleteCount(before, ['C1'], view)).toBe(2)
      st().deleteSelection()
      expect(past()).toBe(n + 1)
      expect(st().doc.components).toEqual([])
      expect((other === 'water' ? st().doc.pipes : st().doc.ducts).map((p) => p.id)).toEqual(['X2'])
      expect(st().selection).toEqual([])
      st().undo()
      expect(st().doc).toEqual(before)
    })
  }

  it('a mixed selection is deleted and coloured in one step', () => {
    st().addObject('coil', { x: 10, y: 10 })
    st().setView('airside')
    st().addObject('room', { x: 30, y: 10 })
    st().setSelection(['R1', 'C1'])
    const n = past()
    st().setColor(['R1', 'C1'], '#112233')
    expect(past()).toBe(n + 1)
    expect([st().doc.rooms[0].color, coil().color]).toEqual(['#112233', '#112233'])
    st().deleteSelection()
    expect(past()).toBe(n + 2)
    expect([st().doc.rooms, st().doc.components]).toEqual([[], []])
  })

  // L87 (T8 interim → R29.1, R29.3, V2.1.1-T13): was "move, copy and cut do nothing to a selected unplaced coil".
  it('a selected unplaced coil does not move; copy takes it without a place, and cut deletes it', () => {
    for (const view of ['water', 'airside'] as const) {
      st().resetDocument(EMPTY_DOC)
      st().setView(view === 'water' ? 'airside' : 'water')
      st().addObject('coil', { x: 10, y: 10 })
      st().setView(view)
      st().select('C1')
      const before = st().doc
      const n = past()
      st().moveSelection({ x: 1, y: 0 })
      expect(st().doc, view).toBe(before)
      expect(past()).toBe(n)
      const copied = [{ id: 'C1', type: 'coil', parameters: coil().parameters }]
      useFluidStore.setState({ clipboard: null })
      st().copy()
      expect(st().doc, view).toBe(before)
      expect(past()).toBe(n)
      expect(st().clipboard).toStrictEqual(copied)
      useFluidStore.setState({ clipboard: null })
      st().cut()
      expect(st().doc.components).toEqual([])
      expect(past()).toBe(n + 1)
      expect(st().clipboard).toStrictEqual(copied)
    }
  })

  it('an unplaced coil stays selected across a view switch and back', () => {
    st().addObject('coil', { x: 10, y: 10 })
    st().setView('airside')
    st().select('C1')
    st().setView('water')
    st().setView('airside')
    expect(st().selection).toEqual(['C1'])
  })
})
