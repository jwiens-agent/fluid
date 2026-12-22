/** V2.1.1-T13: paste into the other view, and where a pasted coil is placed (R29.4, R25.4, 70.5.3), criteria 3 and 4. */
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC, NOTICE_NO_ROOM, useFluidStore } from '../store'
import { parseDrawing } from './checkDrawing'
import { defaultAirSideParameters, defaultDirectLoadParameters } from './defaults'
import type { CoilComponent, SystemDescription } from './schema'
import { unplacedCoils, viewDoc, type View } from './views'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const P = (x: number, y: number) => ({ x, y })
const coil = (id: string) => st().doc.components.find((c) => c.id === id) as CoilComponent
const tab = (view: View) => unplacedCoils(st().doc, view).map((c) => c.id)
const canvas = (view: View) => viewDoc(st().doc, view).components.map((c) => c.id)

/** C1 is Air side and placed in both views with a different layout in each. C2 is a Direct load coil. */
const DOC = {
  ...EMPTY_DOC,
  components: [
    { id: 'B1', type: 'boiler', position: P(10, 10), parameters: { supply_temp_f: 170 } },
    { id: 'CH1', type: 'chiller', position: P(10, 20), parameters: { supply_temp_f: 45 } },
    {
      id: 'C1',
      type: 'coil',
      name: 'AHU',
      color: '#e5484d',
      connectors: { sides: 'left-right', switched: true },
      position: P(30, 10),
      airside: { position: P(30, 40), connectors: { sides: 'top' } },
      parameters: defaultAirSideParameters(),
    },
    { id: 'C2', type: 'coil', position: P(50, 10), parameters: defaultDirectLoadParameters() },
  ],
  nodes: [{ id: 'J1', position: P(20, 10) }],
  pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [P(12, 10), P(20, 10)] }],
  rooms: [{ id: 'R1', position: P(60, 40), parameters: { load_btu_hr: 9000, setpoint_f: 75 } }],
  duct_nodes: [{ id: 'DJ1', position: P(70, 40) }],
  ducts: [{ id: 'D1', a: { id: 'R1', port: 'out' }, b: { id: 'DJ1' }, route: [P(62, 40), P(70, 40)] }],
} as unknown as SystemDescription

function copyIn(view: View, ids: string[]): void {
  st().setView(view)
  st().setSelection(ids)
  st().copy()
}

/** Exactly one undo step, exact undo and redo, and every state reopens unchanged. */
function oneStep(act: () => void): void {
  const before = structuredClone(st().doc)
  const n = past()
  act()
  const after = structuredClone(st().doc)
  expect(past()).toBe(n + 1)
  st().undo()
  expect(st().doc).toEqual(before)
  st().redo()
  expect(st().doc).toEqual(after)
  for (const doc of [before, after]) expect(parseDrawing(structuredClone(doc))).toMatchObject({ ok: true, doc })
}

beforeEach(() => {
  st().setView('water')
  st().resetDocument(structuredClone(DOC))
  useFluidStore.setState({ clipboard: null, clipboardView: null, notice: null })
})

describe('criterion 3: only what belongs in the view is pasted', () => {
  it('Water → Airside: only the Air side coil; the rest is counted in the notice', () => {
    copyIn('water', ['B1', 'CH1', 'C1', 'J1', 'P1'])
    st().setView('airside')
    oneStep(() => st().paste(P(100, 60)))
    expect(st().notice).toBe("4 copied objects don't belong in the Airside view and were not pasted.")
    expect(st().selection).toEqual([]) // undo dropped the pasted id; see the next test
    // centred on what is pasted, not on what was copied
    expect(coil('C3')).toEqual({
      id: 'C3',
      type: 'coil',
      name: 'AHU',
      color: '#e5484d',
      airside: { position: P(100, 60), connectors: { sides: 'left-right', switched: true } },
      parameters: defaultAirSideParameters(),
    })
    expect(st().doc).toEqual({ ...DOC, components: [...DOC.components, coil('C3')] })
  })

  it('the paste into the other view becomes its selection', () => {
    copyIn('water', ['B1', 'C1'])
    st().setView('airside')
    st().paste(P(100, 60))
    expect(st().selection).toEqual(['C3'])
  })

  it('a Direct load coil does not belong in the Airside view (R25.2)', () => {
    copyIn('water', ['C1', 'C2'])
    st().setView('airside')
    st().paste(P(100, 60))
    expect(canvas('airside')).toEqual(['R1', 'C1', 'C3'])
    expect(st().notice).toBe("1 copied object doesn't belong in the Airside view and was not pasted.")
  })

  it('Airside → Water: only the coil; rooms, duct junctions and ducts are counted', () => {
    copyIn('airside', ['R1', 'C1', 'DJ1', 'D1'])
    st().setView('water')
    oneStep(() => st().paste(P(100, 60)))
    expect(st().notice).toBe("3 copied objects don't belong in the Water view and were not pasted.")
    expect(coil('C3')).toEqual({
      id: 'C3',
      type: 'coil',
      name: 'AHU',
      color: '#e5484d',
      connectors: { sides: 'top' },
      position: P(100, 60),
      parameters: defaultAirSideParameters(),
    })
    expect(st().doc).toEqual({ ...DOC, components: [...DOC.components, coil('C3')] })
  })

  it.each([
    ['water', 'airside', ['B1', 'CH1', 'J1', 'P1'], "4 copied objects don't belong in the Airside view and were not pasted."],
    ['airside', 'water', ['R1', 'DJ1', 'D1'], "3 copied objects don't belong in the Water view and were not pasted."],
  ] as const)('%s → %s with nothing that belongs: the notice only, no change and no undo step', (from, to, ids, notice) => {
    copyIn(from, [...ids])
    st().setView(to)
    st().setSelection(['C1'])
    const doc = st().doc
    st().paste(P(100, 60))
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
    expect(st().selection).toEqual(['C1'])
    expect(st().notice).toBe(notice)
  })

  it.each(['water', 'airside'] as const)('a paste in the view of the copy (%s) skips nothing and shows no notice', (view) => {
    const ids = view === 'water' ? ['B1', 'CH1', 'C1', 'C2', 'J1', 'P1'] : ['R1', 'C1', 'DJ1', 'D1']
    copyIn(view, ids)
    st().paste(P(100, 60))
    expect(st().selection).toHaveLength(ids.length)
    expect(st().notice).toBeNull()
  })

  it('the clipboard keeps the skipped objects: back in the first view everything is pasted', () => {
    copyIn('water', ['B1', 'J1', 'P1'])
    st().setView('airside')
    st().paste(P(100, 60))
    st().setView('water')
    st().paste(P(100, 60))
    expect(st().selection).toEqual(['B2', 'J2', 'P2'])
    expect(st().doc.pipes[1]).toMatchObject({ a: { id: 'B2', port: 'out' }, b: { id: 'J2' } })
  })
})

describe('criterion 4: a pasted coil is placed in the current view only', () => {
  it.each([
    ['water', 'water', 'airside'],
    ['airside', 'airside', 'water'],
    ['water', 'airside', 'water'],
    ['airside', 'water', 'airside'],
  ] as const)('copied in %s, pasted in %s: waits in the %s tab', (from, to, other) => {
    copyIn(from, ['C1'])
    st().setView(to)
    const waiting = tab(other)
    oneStep(() => st().paste(P(100, 60)))
    expect(canvas(to)).toContain('C3')
    expect(canvas(other)).not.toContain('C3')
    expect(tab(other)).toEqual([...waiting, 'C3'])
    expect(tab(to)).not.toContain('C3')
  })

  it('a pasted Direct load coil waits nowhere (R25.2)', () => {
    copyIn('water', ['C2'])
    st().paste(P(100, 60))
    expect(canvas('water')).toContain('C3')
    expect(tab('airside')).toEqual([])
  })

  it('cut and paste of a coil drops its place and its ducts in the other view, in two undo steps', () => {
    st().resetDocument(structuredClone({ ...DOC, components: [DOC.components[0], { ...DOC.components[2], airside: { position: P(30, 40) } }] }) as SystemDescription)
    st().setView('airside')
    st().resetDocument({ ...st().doc, ducts: [...st().doc.ducts, { id: 'D2', a: { id: 'C1', port: 'in' }, route: [P(28, 40), P(28, 30)] }] })
    st().setView('water')
    st().setSelection(['C1'])
    oneStep(() => st().cut())
    expect(st().doc.ducts.map((d) => d.id)).toEqual(['D1'])
    oneStep(() => st().paste(P(30, 10)))
    const id = st().doc.components.at(-1)!.id
    expect(coil(id).position).toEqual(P(30, 10))
    expect(tab('airside')).toEqual([id])
  })
})

describe('coils selected in the "Coils (n)" tab (R29.1, R29.3, architect round 1)', () => {
  const air = (id: string, place: object) => ({ id, type: 'coil', name: `AHU ${id}`, color: '#e5484d', ...place, parameters: { ...defaultAirSideParameters(), leaving_air_temp_f: 52 } })
  const water = P(30, 10)
  const airside = { position: P(30, 40), connectors: { sides: 'top' } }
  /** C1 and C2 wait in the Water tab, C3 and C4 in the Airside tab, C5 (Direct load) in the Water tab. */
  const TABS = {
    ...DOC,
    components: [
      DOC.components[0],
      air('C1', { airside }),
      air('C2', { airside: { position: P(40, 40) } }),
      air('C3', { position: water, connectors: { sides: 'top' } }),
      air('C4', { position: P(40, 10) }),
      { id: 'C5', type: 'coil', parameters: defaultDirectLoadParameters() },
    ],
    pipes: [...DOC.pipes, { id: 'P2', a: { id: 'J1' }, route: [P(20, 10), P(20, 4), P(28, 4)] }],
    ducts: [...DOC.ducts, { id: 'D2', a: { id: 'DJ1' }, route: [P(70, 40), P(70, 34), P(78, 34)] }],
  } as unknown as SystemDescription
  const at = P(100, 60)
  const place = (id: string, view: View) => (view === 'water' ? coil(id).position : coil(id).airside?.position)
  const inTab = { water: ['C1', 'C2'], airside: ['C3', 'C4'] }

  beforeEach(() => st().resetDocument(structuredClone(TABS)))

  it.each(['water', 'airside'] as const)('one coil alone, %s tab: copied without a place, pasted at the pointer', (view) => {
    const [id] = inTab[view]
    copyIn(view, [id])
    expect(past()).toBe(0)
    const { name, color, parameters } = coil(id)
    const layout = view === 'airside' ? { connectors: { sides: 'top' } } : {}
    expect(st().clipboard).toStrictEqual([{ id, type: 'coil', name, color, ...layout, parameters }])
    expect(st().clipboardView).toBe(view)
    oneStep(() => {
      st().paste(at)
      expect(st().selection).toEqual(['C6'])
    })
    // Placed as a drag from the tab places it: the default layout, and nothing in the other view.
    expect(coil('C6')).toStrictEqual({ id: 'C6', type: 'coil', name, color, ...(view === 'water' ? { position: at } : { airside: { position: at } }), parameters })
    expect(st().notice).toBeNull()
  })

  it.each(['water', 'airside'] as const)('two coils alone, %s tab: the second is 3 below the first', (view) => {
    copyIn(view, [...inTab[view]].reverse())
    oneStep(() => st().paste(at))
    expect([coil('C6').name, coil('C7').name]).toEqual(inTab[view].map((id) => `AHU ${id}`)) // document order
    expect([place('C6', view), place('C7', view)]).toEqual([at, P(100, 63)])
  })

  it.each([
    ['water', ['B1', 'J1', 'P1', 'P2'], P(115, 57), ['B2', 'J2', 'P3', 'P4']],
    ['airside', ['R1', 'DJ1', 'D1', 'D2'], P(115, 57), ['R2', 'DJ2', 'D3', 'D4']],
  ] as const)('a canvas group plus tab coils, %s: the group does not shift, the coils go to its right', (view, group, first, ids) => {
    copyIn(view, [...group])
    st().paste(at)
    const alone = structuredClone(viewDoc(st().doc, view))
    st().undo()

    copyIn(view, [...inTab[view], ...group])
    oneStep(() => {
      st().paste(at)
      expect(st().selection).toEqual([...ids, 'C6', 'C7'])
    })
    const both = viewDoc(st().doc, view)
    expect(both.components.filter((c) => c.id !== 'C6' && c.id !== 'C7')).toEqual(alone.components)
    expect([both.nodes, both.pipes]).toEqual([alone.nodes, alone.pipes])
    // x 10..28 or 60..78 and y 4..10 or 34..40, centred on the pointer: right edge 109, top 57
    expect([place('C6', view), place('C7', view)]).toEqual([first, P(first.x, first.y + 3)])
  })

  it('only the pasted canvas objects count for the place: skipped ones do not', () => {
    copyIn('water', ['B1', 'C1'])
    st().setView('airside')
    oneStep(() => st().paste(at))
    expect(coil('C6').airside).toEqual({ position: at })
    expect(st().notice).toBe("1 copied object doesn't belong in the Airside view and was not pasted.")
  })

  it('canvas coils of the same paste get their ids first', () => {
    copyIn('water', ['C1', 'C3'])
    st().paste(at)
    expect([coil('C6').name, coil('C7').name]).toEqual(['AHU C3', 'AHU C1'])
    expect([coil('C6').position, coil('C7').position]).toEqual([at, P(106, 60)])
  })

  it.each([
    ['C1', 'water', 'water', 'airside'],
    ['C1', 'water', 'airside', 'water'],
    ['C3', 'airside', 'airside', 'water'],
    ['C3', 'airside', 'water', 'airside'],
  ] as const)('Air side coil %s from the %s tab, pasted in %s: at the pointer, listed in the %s tab', (id, from, to, other) => {
    copyIn(from, [id])
    st().setView(to)
    const waiting = tab(other)
    oneStep(() => st().paste(at))
    expect(place('C6', to)).toEqual(at)
    expect(place('C6', other)).toBeUndefined()
    expect(tab(other)).toEqual([...waiting, 'C6'])
    expect(tab(to)).not.toContain('C6')
    expect(st().notice).toBeNull()
  })

  it('a Direct load coil from the Water tab: placed in Water, nowhere in Airside', () => {
    copyIn('water', ['C5'])
    const waiting = tab('airside')
    oneStep(() => st().paste(at))
    expect(coil('C6').position).toEqual(at)
    expect(tab('airside')).toEqual(waiting)
    expect(canvas('airside')).not.toContain('C6')
  })

  it('a Direct load coil from the Water tab is not pasted in Airside', () => {
    copyIn('water', ['C5'])
    st().setView('airside')
    st().setSelection(['R1'])
    const doc = st().doc
    st().paste(at)
    expect(st().doc).toBe(doc)
    expect([past(), st().selection]).toEqual([0, ['R1']])
    expect(st().notice).toBe("1 copied object doesn't belong in the Airside view and was not pasted.")
  })

  it('a coil placed in Water keeps its own Water layout when it is pasted in Water', () => {
    copyIn('airside', ['C3'])
    st().setView('water')
    st().paste(at)
    expect(coil('C6').connectors).toEqual({ sides: 'top' })
  })

  it('a tab coil that would land outside the drawing area refuses the whole paste and uses no ids', () => {
    const edge = P(999_990, 0) // the group's right edge is at 999,999, so the coil would be at 1,000,005
    copyIn('water', ['B1', 'J1', 'P1', 'P2'])
    oneStep(() => st().paste(edge))
    st().undo()
    copyIn('water', ['B1', 'J1', 'P1', 'P2', 'C1'])
    const doc = st().doc
    st().paste(edge)
    expect(st().doc).toBe(doc)
    expect([past(), st().notice]).toEqual([0, NOTICE_NO_ROOM])
    st().paste(at)
    expect(st().selection).toEqual(['B2', 'J2', 'P3', 'P4', 'C6'])
  })
})
