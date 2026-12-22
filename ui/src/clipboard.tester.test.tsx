// Tester tests for V2.1.1-T13 (independent of the developer's clipboard.*.test.ts).
// Real Canvas and keyboard (Ctrl+C / X / V / Z / Y) over the real store. Case numbers are TEST_HANDOFF.md's.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { Canvas } from './canvas/Canvas'
import { parseDrawing } from './model/checkDrawing'
import { connectByGeometry } from './model/connect'
import { defaultAirSideParameters, defaultDirectLoadParameters } from './model/defaults'
import { everyId } from './model/lens'
import { changeType } from './model/ops'
import type { GridPoint, Pipe, SystemDescription } from './model/schema'
import { unplacedCoils, viewDoc, type View } from './model/views'
import { EMPTY_DOC, useFluidStore } from './store'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const P = (x: number, y: number): GridPoint => ({ x, y })
const shown = () => viewDoc(st().doc, st().view)
const boiler = (id: string, x: number, y: number) => ({ id, type: 'boiler', position: P(x, y), parameters: { supply_temp_f: 170 } })
const room = (id: string, x: number, y: number) => ({ id, position: P(x, y), parameters: { load_btu_hr: 9000, setpoint_f: 75 } })
const coil = (id: string, view: View, x: number, y: number) => ({
  id,
  type: 'coil',
  ...(view === 'water' ? { position: P(x, y) } : { airside: { position: P(x, y) } }),
  parameters: defaultAirSideParameters(),
})

/** Every state: reopens unchanged, and no coil that is unplaced in a view has a pipe or duct there. */
function settled(): void {
  const doc = st().doc
  expect(parseDrawing(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true, doc: JSON.parse(JSON.stringify(doc)) })
  const coils = doc.components.filter((c) => c.type === 'coil')
  const named = (ps: Pipe[]) => ps.flatMap((p) => [p.a?.id, p.b?.id])
  expect(named(doc.pipes).filter((id) => coils.some((c) => c.id === id && !('position' in c && c.position)))).toEqual([])
  expect(named(doc.ducts).filter((id) => coils.some((c) => c.id === id && !('airside' in c && c.airside)))).toEqual([])
}

function open(view: View, doc: object): void {
  st().setView('water')
  st().resetDocument({ ...EMPTY_DOC, ...doc } as unknown as SystemDescription)
  st().setView(view)
  settled()
}

// Looked up per key press: the canvas element is replaced when the view changes.
const key = (k: string) => fireEvent.keyDown(screen.getByTestId('canvas'), { key: k, ctrlKey: true })
const pasteAt = (x: number, y: number) => {
  st().setPointer(P(x, y))
  key('v')
}

/** The key press is exactly one undo step; Ctrl+Z restores byte for byte, Ctrl+Y redoes. */
function oneStep(act: () => void): void {
  const before = JSON.stringify(st().doc)
  const n = past()
  act()
  const after = JSON.stringify(st().doc)
  expect(past()).toBe(n + 1)
  settled()
  key('z')
  expect(JSON.stringify(st().doc)).toBe(before)
  settled()
  key('y')
  expect(JSON.stringify(st().doc)).toBe(after)
  settled()
}

beforeEach(() => {
  cleanup()
  st().setView('water')
  st().resetDocument(EMPTY_DOC)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().setResult(null)
  useFluidStore.setState({ clipboard: null, clipboardView: null, notice: null })
  render(<Canvas />)
})

/** The handoff's drawing for cases 1 to 3, in either view. */
const N = { water: { S: 'B', J: 'J', P: 'P' }, airside: { S: 'R', J: 'DJ', P: 'D' } } as const
function group(view: View): string[] {
  const n = N[view]
  const nodes = [{ id: `${n.J}1`, position: P(20, 10) }]
  const lines = [
    { id: `${n.P}1`, a: { id: `${n.S}1`, port: 'out' }, b: { id: `${n.J}1` }, route: [P(12, 10), P(20, 10)] },
    { id: `${n.P}2`, a: { id: `${n.J}1` }, b: { id: 'C1', port: 'in' }, route: [P(20, 10), P(28, 10)] },
    { id: `${n.P}3`, a: { id: 'C1', port: 'out' }, b: { id: 'C2', port: 'in' }, route: [P(32, 10), P(48, 10)] },
  ]
  const coils = [coil('C1', view, 30, 10), coil('C2', view, 50, 10)]
  open(
    view,
    view === 'water'
      ? { components: [boiler('B1', 10, 10), ...coils], nodes, pipes: lines }
      : { components: coils, rooms: [room('R1', 10, 10)], duct_nodes: nodes, ducts: lines },
  )
  return [`${n.S}1`, `${n.J}1`, 'C1', `${n.P}1`, `${n.P}2`, `${n.P}3`]
}

describe.each(['water', 'airside'] as const)('cases 1-3, %s view', (view) => {
  const n = N[view]
  const pasted = (S: number, J: number, L: number) => [
    { id: `${n.P}${L}`, a: { id: `${n.S}${S}`, port: 'out' }, b: { id: `${n.J}${J}` }, route: [P(23, 40), P(31, 40)] },
    { id: `${n.P}${L + 1}`, a: { id: `${n.J}${J}` }, b: { id: 'C3', port: 'in' }, route: [P(31, 40), P(39, 40)] },
    { id: `${n.P}${L + 2}`, a: { id: 'C3', port: 'out' }, route: [P(43, 40), P(59, 40)] },
  ]

  it('case 1/2: Ctrl+C then Ctrl+V at the pointer: new ids, inner lines connected, outer end open, selected, one step', () => {
    st().setSelection(group(view))
    const original = structuredClone(shown())
    key('c')
    expect(past()).toBe(0)
    oneStep(() => {
      pasteAt(40, 40)
      expect(st().selection).toEqual([`${n.S}2`, 'C3', `${n.J}2`, `${n.P}4`, `${n.P}5`, `${n.P}6`])
    })
    expect(shown().pipes.slice(3)).toEqual(pasted(2, 2, 4))
    expect(shown().pipes.slice(0, 3)).toEqual(original.pipes)
    expect(st().notice).toBeNull()
  })

  it('case 3: Ctrl+X is one step and leaves C2; the paste is the same group with freed ids', () => {
    st().setSelection(group(view))
    oneStep(() => key('x'))
    expect(shown().components.map((c) => c.id)).toEqual(['C2'])
    expect([shown().nodes, shown().pipes]).toEqual([[], []])
    oneStep(() => pasteAt(40, 40))
    expect(shown().pipes).toEqual(pasted(1, 1, 1))
    expect(shown().components.map((c) => c.id)).toEqual(view === 'water' ? ['C2', 'B1', 'C3'] : ['R1', 'C2', 'C3']) // the Airside view lists rooms first
  })

  it('a line selected by one segment only is copied and cut whole by the keys', () => {
    group(view)
    st().selectSegment({ pipeId: `${n.P}2`, index: 0 })
    key('c')
    pasteAt(100, 100)
    expect(shown().pipes.at(-1)).toEqual({ id: `${n.P}4`, route: [P(96, 100), P(104, 100)] })
    st().selectSegment({ pipeId: `${n.P}2`, index: 0 })
    oneStep(() => key('x'))
    expect(shown().pipes.map((p) => p.id)).toEqual([`${n.P}1`, `${n.P}3`, `${n.P}4`])
  })

  it('edges: cutting a junction alone removes it and its lines; an empty selection changes nothing and keeps the clipboard', () => {
    group(view)
    st().setSelection([`${n.J}1`])
    oneStep(() => key('x'))
    expect(shown().pipes.map((p) => p.id)).toEqual([`${n.P}3`])
    const doc = st().doc
    const clip = st().clipboard
    const steps = past()
    st().setSelection([])
    key('c')
    key('x')
    expect([st().doc === doc, st().clipboard === clip, past()]).toEqual([true, true, steps])
  })
})

describe('cases 4-8: paste into the other view', () => {
  it.each([
    ['water', 'airside', 'Airside'],
    ['airside', 'water', 'Water'],
  ] as const)('case 4/5/8: %s group pasted in %s keeps the coil only, which waits in the first view', (from, to, name) => {
    st().setSelection(group(from))
    key('c')
    st().setView(to)
    // the coils of this drawing are placed in `from` only, so they already wait in the other view
    const waiting = unplacedCoils(st().doc, from).map((c) => c.id)
    oneStep(() => pasteAt(60, 60))
    expect(st().notice).toBe(`5 copied objects don't belong in the ${name} view and were not pasted.`)
    expect(shown().components.at(-1)).toMatchObject({ id: 'C3', position: P(60, 60) })
    expect([shown().nodes, shown().pipes]).toEqual([[], []])
    st().setView(from)
    expect(unplacedCoils(st().doc, from).map((c) => c.id)).toEqual([...waiting, 'C3'])
    expect(shown().components.map((c) => c.id)).not.toContain('C3')
  })

  it.each([
    ['case 6: a boiler', boiler('B1', 10, 10)],
    ['case 7: a Direct load coil', { id: 'C1', type: 'coil', position: P(10, 10), parameters: defaultDirectLoadParameters() }],
  ])('%s alone: the singular notice, no change, no step, selection kept', (_name, object) => {
    open('water', { components: [object], rooms: [room('R1', 40, 40)] })
    st().setSelection([object.id])
    key('c')
    st().setView('airside')
    st().setSelection(['R1'])
    const doc = st().doc
    pasteAt(60, 60)
    expect(st().doc).toBe(doc)
    expect([past(), st().selection]).toEqual([0, ['R1']])
    expect(st().notice).toBe("1 copied object doesn't belong in the Airside view and was not pasted.")
  })
})

describe.each(['water', 'airside'] as const)('case 9 and shared points, %s view', (view) => {
  const n = N[view]
  const lines = view === 'water' ? 'pipes' : 'ducts'
  const source = (x: number, y: number) =>
    view === 'water' ? { components: [boiler('B1', x, y)] } : { rooms: [room('R1', x, y)] }

  it('case 9: a pasted open end on a lone connector connects, in one step', () => {
    open(view, { ...source(60, 40), [lines]: [{ id: `${n.P}1`, route: [P(0, 0), P(10, 0)] }] })
    st().setSelection([`${n.P}1`])
    key('c')
    oneStep(() => pasteAt(53, 40))
    expect(shown().pipes[1]).toEqual({ id: `${n.P}2`, b: { id: `${n.S}1`, port: 'in' }, route: [P(48, 40), P(58, 40)] })
  })

  it('a pasted open end on a point shared by two connectors stays open', () => {
    const s = source(60, 40)
    open(view, {
      ...s,
      components: [...(s.components ?? []), coil('C1', view, 64, 40)],
      [lines]: [{ id: `${n.P}1`, route: [P(0, 0), P(10, 0)] }],
    })
    st().setSelection([`${n.P}1`])
    key('c')
    pasteAt(57, 40)
    expect(shown().pipes[1]).toEqual({ id: `${n.P}2`, route: [P(52, 40), P(62, 40)] })
    settled()
  })

  it('cut and paste of a group holding a shared point keeps each line on its own object', () => {
    const s = source(10, 10)
    const at = P(12, 10)
    open(view, {
      ...s,
      components: [...(s.components ?? []), coil('C1', view, 14, 10)],
      [lines]: [
        { id: `${n.P}1`, a: { id: `${n.S}1`, port: 'out' }, route: [at, P(12, 0)] },
        { id: `${n.P}2`, a: { id: 'C1', port: 'in' }, route: [at, P(12, 20)] },
        { id: `${n.P}3`, route: [at, P(12, 30)] },
      ],
    })
    st().setSelection([`${n.S}1`, 'C1', `${n.P}1`, `${n.P}2`, `${n.P}3`])
    oneStep(() => key('x'))
    oneStep(() => pasteAt(60, 60))
    const coilId = shown().components.find((c) => c.id.startsWith('C'))!.id
    expect(shown().pipes.map((p) => p.a)).toEqual([{ id: `${n.S}1`, port: 'out' }, { id: coilId, port: 'in' }, undefined])
  })
})

it('no unplaced coil ever gets a pipe or duct: 600 random copy, cut, paste, view switch, undo and redo steps', () => {
  const both = (id: string, x: number, y: number, ay: number) => ({ ...coil(id, 'water', x, y), airside: { position: P(x, ay) } })
  open('water', {
    components: [boiler('B1', 10, 10), both('C1', 18, 10, 10), both('C2', 26, 10, 10)],
    nodes: [{ id: 'J1', position: P(14, 14) }],
    pipes: [
      { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [P(12, 10), P(16, 10)] },
      { id: 'P2', a: { id: 'C1', port: 'out' }, b: { id: 'C2', port: 'in' }, route: [P(20, 10), P(24, 10)] },
    ],
    rooms: [room('R1', 10, 10)],
    ducts: [{ id: 'D1', a: { id: 'R1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [P(12, 10), P(16, 10)] }],
  })
  let s = 7
  const rnd = (k: number) => (s = (s * 48271) % 2147483647) % k
  let pastes = 0
  let tabTakes = 0
  let tabPastes = 0
  const tabIds = () => unplacedCoils(st().doc, st().view).map((c) => c.id)
  const tabSelected = () => tabIds().some((id) => st().selection.includes(id))
  for (let i = 0; i < 600; i++) {
    const op = rnd(8)
    const d = shown()
    if (op <= 1) {
      const all = [...d.components, ...d.nodes, ...d.pipes].map((o) => o.id)
      st().setSelection([...all, ...tabIds()].filter(() => rnd(3) === 0))
    } else if (op === 2) {
      if (tabSelected()) tabTakes++
      key('c')
    } else if (op === 3 && rnd(2)) {
      if (tabSelected()) tabTakes++
      const cut = st().selection
      key('x')
      expect(everyId(st().doc).filter((id) => cut.includes(id))).toEqual([])
    } else if (op === 4 && d.components.length < 25) {
      const n = past()
      pasteAt(8 + 2 * rnd(12), 8 + 2 * rnd(4))
      if (past() > n) pastes++
      if (past() > n && st().clipboard!.some((o) => 'type' in o && o.position === undefined)) tabPastes++
    } else if (op === 5) st().setView(st().view === 'water' ? 'airside' : 'water')
    else if (op === 6) key('z')
    else if (op === 7) key('y')
    settled()
  }
  expect(pastes).toBeGreaterThan(20)
  expect(tabTakes).toBeGreaterThanOrEqual(10)
  expect(tabPastes).toBeGreaterThanOrEqual(10)
})

// PM note from V2.1.1-T10 (not a T13 pass condition): the type change itself drops the duct end.
it('changing a Water coil to a chiller leaves no duct end naming the new id, before the geometric pass', () => {
  const doc = {
    ...EMPTY_DOC,
    components: [{ ...coil('C1', 'water', 30, 10), airside: { position: P(30, 40) } }],
    ducts: [{ id: 'D1', a: { id: 'C1', port: 'in' }, route: [P(28, 40), P(20, 40)] }],
  } as unknown as SystemDescription
  expect(connectByGeometry(doc)).toEqual(doc)
  const r = changeType(doc, 'water', ['C1'], 'chiller')
  expect(r.ids).toEqual(['CH1'])
  expect(r.doc.ducts).toHaveLength(1)
  expect(r.doc.ducts[0].a).toBeUndefined()
})
