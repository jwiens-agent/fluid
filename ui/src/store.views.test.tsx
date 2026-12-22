// V2.1-T9 AC2-AC5 at store level: views, the lens in every document action,
// Airside editing, ids over the whole document, the clipboard view tag.
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from './model/checkDrawing'
import { deleteCount } from './canvas/deleteGuard'
import { portAnchor } from './model/geometry'
import type { CoilComponent, SystemDescription } from './model/schema'
import { EMPTY_DOC, selectShownDoc, selectViewDoc, useFluidStore } from './store'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length

/** B1 -P1-> C1 (water at 10,10; Airside at 10,30), no air objects yet. */
const AIR_SIDE: CoilComponent['parameters'] = { coil_type: 'air_side', leaving_air_temp_f: 100, nominal: { capacity_btu_hr: 60000, water_gpm: 12, air_cfm: 2500, entering_water_temp_f: 180, entering_air_temp_f: 60 }, configuration: 'counter_flow', r_nominal: 0.6666666666666666, n_w: 0.85, n_a: 0.8 }
const DIRECT_LOAD: CoilComponent['parameters'] = { coil_type: 'direct_load', load_btu_hr: -10000, dt_f: 20 }

/** coilType defaults to Air side (V2.1.1-T1: the Airside view shows no Direct load coil); the duct tests that need the Airside port rule pass 'air_side'. */
function base(coilType: 'direct_load' | 'air_side' = 'air_side'): SystemDescription {
  const b = { id: 'B1', type: 'boiler', position: { x: -10, y: 10 }, parameters: { supply_temp_f: 180 } } as const
  const c: CoilComponent = {
    id: 'C1',
    type: 'coil',
    position: { x: 10, y: 10 },
    ...(coilType === 'air_side' ? { airside: { position: { x: 10, y: 30 } } } : {}),
    parameters: coilType === 'air_side' ? AIR_SIDE : DIRECT_LOAD,
  }
  return {
    ...EMPTY_DOC,
    components: [b, c],
    pipes: [
      { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' }, route: [portAnchor(b, 'out'), portAnchor(c, 'in')].flatMap((p, i, a) => (i === 0 && p.y !== a[1].y ? [p, { x: p.x, y: a[1].y }] : [p])) },
    ],
  }
}

/** base() plus room R1 at (30,30) and duct D1 from C1 out (airside) to R1 in. */
function withDuct(coilType: 'direct_load' | 'air_side' = 'air_side'): SystemDescription {
  const d = base(coilType)
  const c = d.components[1] as CoilComponent
  const out = portAnchor({ position: c.airside?.position ?? { x: 10, y: 30 } }, 'out')
  const room = { id: 'R1', position: { x: 30, y: 30 }, parameters: { load_btu_hr: 12000, setpoint_f: 75 } }
  return {
    ...d,
    rooms: [room],
    ducts: [{ id: 'D1', a: { id: 'C1', port: 'out' }, b: { id: 'R1', port: 'in' }, route: [out, portAnchor(room, 'in')] }],
  }
}

const valid = (d: SystemDescription) => parseDrawing(JSON.parse(JSON.stringify(d))).ok

beforeEach(() => {
  st().setView('water')
  st().resetDocument(EMPTY_DOC)
  useFluidStore.setState({
    viewports: { water: { x: 0, y: 0, zoom: 1 }, airside: { x: 0, y: 0, zoom: 1 } },
    clipboard: null,
    clipboardView: null,
  })
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().showNotice(null)
})

describe('fixtures', () => {
  it('are valid drawings', () => {
    expect(valid(base())).toBe(true)
    expect(valid(withDuct())).toBe(true)
  })
})

describe('setView', () => {
  it('defaults to water and changes neither doc, revision nor history', () => {
    st().resetDocument(withDuct())
    expect(st().view).toBe('water')
    const { doc, revision } = st()
    const n = past()
    st().setView('airside')
    expect(st().view).toBe('airside')
    expect(st().doc).toBe(doc)
    expect(st().revision).toBe(revision)
    expect(past()).toBe(n)
    st().setView('water')
    expect(st().doc).toBe(doc)
    expect(past()).toBe(n)
  })

  it('keeps each view\'s selection and segments', () => {
    st().resetDocument(withDuct())
    st().setSelection(['B1'])
    st().setView('airside')
    expect(st().selection).toEqual([])
    st().setSelection(['R1'])
    st().selectSegment({ pipeId: 'D1', index: 0 })
    st().setView('water')
    expect(st().selection).toEqual(['B1'])
    expect(st().segments).toEqual([])
    st().setView('airside')
    expect(st().segments).toEqual([{ pipeId: 'D1', index: 0 }])
    st().setView('water')
    st().setView('airside')
    expect(st().selection).toEqual([])
  })

  it('prunes a stashed selection against the document when it comes back', () => {
    st().resetDocument(withDuct())
    st().setView('airside')
    st().setSelection(['R1', 'C1'])
    st().setView('water')
    st().setSelection(['C1'])
    st().deleteSelection()
    st().setView('airside')
    expect(st().selection).toEqual(['R1'])
  })

  it('keeps each view\'s pan and zoom', () => {
    st().setViewport('water', { x: 5, y: 6, zoom: 2 })
    st().setView('airside')
    expect(st().viewports.airside).toEqual({ x: 0, y: 0, zoom: 1 })
    st().setViewport('airside', { x: -7, y: 8, zoom: 0.5 })
    st().setView('water')
    expect(st().viewports.water).toEqual({ x: 5, y: 6, zoom: 2 })
    expect(st().viewports.airside).toEqual({ x: -7, y: 8, zoom: 0.5 })
  })

  it('cancels a pending placement, a pipe draft and a gesture', () => {
    st().resetDocument(base('air_side'))
    st().setTool({ kind: 'place', object: 'boiler' })
    st().setView('airside')
    expect(st().tool).toEqual({ kind: 'select' })
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick(portAnchor({ position: { x: 10, y: 30 } }, 'out'))
    const t = st().tool
    expect(t.kind === 'pipe' && t.draft !== null).toBe(true)
    st().setGesture({ kind: 'move', delta: { x: 1, y: 0 } })
    st().setView('water')
    expect(st().tool).toEqual({ kind: 'select' })
    expect(st().gesture).toBeNull()
  })

  it('one undo from the Water view undoes an Airside edit', () => {
    st().resetDocument(base('direct_load'))
    st().setView('airside')
    st().addObject('room', { x: 30, y: 30 })
    expect(st().doc.rooms.map((r) => r.id)).toEqual(['R1'])
    st().setView('water')
    st().undo()
    expect(st().doc.rooms).toEqual([])
    st().redo()
    expect(st().doc.rooms.map((r) => r.id)).toEqual(['R1'])
  })
})

describe('editing in the Airside view', () => {
  beforeEach(() => {
    st().resetDocument(base('air_side'))
    st().setView('airside')
  })

  it('places a room R1 and a duct junction DJ1, one undo step each', () => {
    const n = past()
    expect(st().addObject('room', { x: 40, y: 30 })).toBe('R1')
    expect(past()).toBe(n + 1)
    expect(st().addObject('junction', { x: 20, y: 40 })).toBe('DJ1')
    expect(past()).toBe(n + 2)
    expect(st().doc.rooms[0]).toEqual({ id: 'R1', position: { x: 40, y: 30 }, parameters: { load_btu_hr: 12000, setpoint_f: 75 } })
    expect(st().doc.duct_nodes).toEqual([{ id: 'DJ1', position: { x: 20, y: 40 } }])
    expect(st().doc.nodes).toEqual([])
    expect(valid(st().doc)).toBe(true)
    expect(selectViewDoc(st()).components.map((c) => c.id)).toEqual(['R1', 'C1'])
    st().undo()
    expect(st().doc.duct_nodes).toEqual([])
    st().undo()
    expect(st().doc.rooms).toEqual([])
  })

  it('draws a duct D1 from a coil\'s out to a room\'s in', () => {
    st().addObject('room', { x: 30, y: 30 })
    const n = past()
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick({ x: 12, y: 30 }) // C1 out (Airside position 10,30)
    expect(past()).toBe(n)
    st().pipeClick({ x: 28, y: 30 }) // R1 in
    expect(past()).toBe(n + 1)
    expect(st().doc.ducts).toEqual([
      { id: 'D1', a: { id: 'C1', port: 'out' }, b: { id: 'R1', port: 'in' }, route: [{ x: 12, y: 30 }, { x: 28, y: 30 }] },
    ])
    expect(st().doc.pipes.map((p) => p.id)).toEqual(['P1'])
    expect(valid(st().doc)).toBe(true)
    expect(st().tool).toEqual({ kind: 'pipe', draft: null })
  })

  it('a bent duct keeps its route', () => {
    st().addObject('room', { x: 30, y: 40 })
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick({ x: 12, y: 30 })
    st().pipeClick({ x: 20, y: 30 }) // a bend on empty grid
    st().pipeClick({ x: 28, y: 40 }) // R1 in
    expect(st().doc.ducts[0].route).toEqual([{ x: 12, y: 30 }, { x: 20, y: 30 }, { x: 20, y: 40 }, { x: 28, y: 40 }])
    expect(valid(st().doc)).toBe(true)
  })

  it('splits a duct at a duct junction (DJ and D ids) in one undo step', () => {
    st().resetDocument(withDuct())
    st().addObject('room', { x: 50, y: 50 }) // R2, in at (48,50)
    const n = past()
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick({ x: 48, y: 50 }) // R2 in
    st().pipeClick({ x: 20, y: 50 })
    st().pipeClick({ x: 20, y: 30 }) // the middle of D1
    expect(past()).toBe(n + 1)
    const d = st().doc
    expect(d.duct_nodes.map((j) => j.id)).toEqual(['DJ1'])
    expect(d.ducts.map((x) => x.id).sort()).toEqual(['D1', 'D2', 'D3'])
    expect(d.nodes).toEqual([])
    expect(d.pipes.map((p) => p.id)).toEqual(['P1'])
    expect(valid(d)).toBe(true)
    st().undo()
    expect(st().doc.ducts.map((x) => x.id)).toEqual(['D1'])
  })

  it('a pipe tool click never starts on a water port', () => {
    st().setTool({ kind: 'pipe', draft: null })
    st().pipeClick({ x: 8, y: 10 }) // C1 water in: no object here in the Airside view
    const t = st().tool
    expect(t.kind === 'pipe' ? t.draft?.start.kind : null).toBe('empty')
  })

  it('renames, recolours and edits a room and a coil\'s parameters', () => {
    st().resetDocument(withDuct())
    st().rename('R1', 'Lab')
    st().rename('C1', 'Coil A')
    st().setColor(['R1'], '#8e4ec6')
    st().updateParameters('R1', { load_btu_hr: 9000 })
    st().updateParameters('C1', { leaving_air_temp_f: 60 })
    const d = st().doc
    expect(d.rooms[0]).toMatchObject({ name: 'Lab', color: '#8e4ec6', parameters: { load_btu_hr: 9000 } })
    expect(d.components[1]).toMatchObject({ name: 'Coil A', parameters: { leaving_air_temp_f: 60 } })
    expect(d.components[1].position).toEqual({ x: 10, y: 10 })
    expect(valid(d)).toBe(true)
  })

  it('a layout change writes airside.connectors and leaves pipes and rooms alone', () => {
    st().resetDocument(withDuct())
    const { pipes, rooms } = st().doc
    st().setConnectorLayout(['C1'], { sides: 'top-bottom' })
    const c = st().doc.components[1] as CoilComponent
    expect(c.connectors).toBeUndefined()
    expect(c.airside.connectors).toBeDefined()
    expect(st().doc.pipes).toBe(pipes)
    expect(st().doc.rooms).toBe(rooms)
    expect(st().doc.ducts.length).toBeLessThanOrEqual(1)
    expect(valid(st().doc)).toBe(true)
  })

  it('moving a room, a coil and a duct segment together is one undo step', () => {
    st().resetDocument(withDuct())
    const before = st().doc
    const n = past()
    st().setSelection(['R1', 'C1'], [{ pipeId: 'D1', index: 0 }])
    st().moveSelection({ x: 2, y: 3 })
    expect(past()).toBe(n + 1)
    const c = st().doc.components[1] as CoilComponent
    expect(c.airside.position).toEqual({ x: 12, y: 33 })
    expect(c.position).toEqual({ x: 10, y: 10 })
    expect(st().doc.rooms[0].position).toEqual({ x: 32, y: 33 })
    expect(st().doc.ducts[0].route[0]).toEqual({ x: 12, y: 30 }) // the coil moved alone: the duct end stays and opens (R30)
    expect(st().doc.ducts[0].a).toBeUndefined()
    expect(st().doc.pipes).toBe(before.pipes)
    expect(valid(st().doc)).toBe(true)
    st().undo()
    expect(st().doc).toEqual(before)
  })

  it('selectShownDoc previews a running move on the view document', () => {
    st().resetDocument(withDuct())
    st().setSelection(['R1'])
    expect(selectShownDoc(st())).toBe(selectViewDoc(st()))
    st().setGesture({ kind: 'move', delta: { x: 1, y: 0 } })
    const shown = selectShownDoc(st())
    expect(shown.components.find((c) => c.id === 'R1')!.position).toEqual({ x: 31, y: 30 })
    expect(st().doc.rooms[0].position).toEqual({ x: 30, y: 30 })
  })

  it('dragging a duct segment is one undo step', () => {
    st().resetDocument(withDuct())
    const n = past()
    st().dragSegment({ pipeId: 'D1', index: 0 }, 2)
    expect(past()).toBe(n + 1)
    expect(valid(st().doc)).toBe(true)
  })

  it('deleting a room removes its ducts, in one undo step', () => {
    st().resetDocument(withDuct())
    st().setSelection(['R1'])
    st().deleteSelection()
    expect(st().doc.rooms).toEqual([])
    expect(st().doc.ducts).toEqual([])
    st().undo()
    expect(st().doc.ducts.map((d) => d.id)).toEqual(['D1'])
  })

  it('deleting the coil removes it, its pipe and its duct; undo brings them back', () => {
    st().resetDocument(withDuct())
    const before = st().doc
    st().setSelection(['C1'])
    st().deleteSelection()
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1'])
    expect(st().doc.pipes).toEqual([])
    expect(st().doc.ducts).toEqual([])
    expect(st().doc.rooms.map((r) => r.id)).toEqual(['R1'])
    expect(valid(st().doc)).toBe(true)
    st().setView('water')
    st().undo()
    expect(st().doc).toEqual(before)
  })

  it('a water edit leaves the Airside objects alone', () => {
    st().resetDocument(withDuct())
    st().setView('water')
    const rooms = st().doc.rooms
    st().addObject('boiler', { x: -30, y: 0 })
    expect(st().doc.rooms).toBe(rooms)
    expect(st().doc.ducts.map((d) => d.id)).toEqual(['D1'])
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1', 'C1', 'B2'])
  })
})

describe('deleteCount (the confirmation) counts what a coil takes with it', () => {
  it('counts the coil, its pipe and its duct in both views', () => {
    const d = withDuct()
    expect(deleteCount(d, ['C1'], 'water')).toBe(3)
    expect(deleteCount(d, ['C1'], 'airside')).toBe(3)
    expect(deleteCount(d, ['R1'], 'airside')).toBe(2)
    expect(deleteCount(d, ['B1'])).toBe(2)
  })
})

describe('ids over the whole document (L22)', () => {
  it('a water junction does not take the id of a room named J1', () => {
    const doc: SystemDescription = {
      ...EMPTY_DOC,
      rooms: [{ id: 'J1', position: { x: 0, y: 0 }, parameters: { load_btu_hr: 1000, setpoint_f: 75 } }],
    }
    expect(valid(doc)).toBe(true)
    st().resetDocument(doc)
    const id = st().addObject('junction', { x: 10, y: 10 })
    expect(id).not.toBe('J1')
    expect(id).toBe('J2')
    expect(valid(st().doc)).toBe(true)
  })

  it('an Airside id is fresh against water ids', () => {
    const doc: SystemDescription = { ...EMPTY_DOC, nodes: [{ id: 'R5', position: { x: 0, y: 40 } }] }
    st().resetDocument(doc)
    st().setView('airside')
    expect(st().addObject('room', { x: 10, y: 10 })).toBe('R6')
  })

  it('a duct junction id skips an id used by a water object', () => {
    st().resetDocument({ ...EMPTY_DOC, nodes: [{ id: 'DJ1', position: { x: 0, y: 40 } }] })
    st().setView('airside')
    expect(st().addObject('junction', { x: 10, y: 10 })).toBe('DJ2')
  })
})

describe('clipboard and views', () => {
  beforeEach(() => st().resetDocument(withDuct()))

  // L87 (R2 → R29.1, V2.1.1-T13): copy takes every selected object. Was "holds the room only".
  it('an Airside copy of a room and a coil holds both', () => {
    st().setView('airside')
    st().setSelection(['R1', 'C1'])
    st().copy()
    expect(st().clipboard?.map((c) => c.id)).toEqual(['R1', 'C1'])
    expect(st().clipboardView).toBe('airside')
  })

  // L87 (R2 → R29.1, R29.4, V2.1.1-T13): the coil is pasted with the room. Was "pastes the room ... as R2".
  it('pastes the room and the coil in the Airside view as R2 and C2', () => {
    st().setView('airside')
    st().setSelection(['R1', 'C1'])
    st().copy()
    const n = past()
    st().paste({ x: 60, y: 60 })
    expect(past()).toBe(n + 1)
    expect(st().doc.rooms.map((r) => r.id)).toEqual(['R1', 'R2'])
    // R1 (30,30) and C1 (10,30): their centre (20,30) lands on the pointer
    expect(st().doc.rooms[1].position).toEqual({ x: 70, y: 60 })
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1', 'C1', 'C2'])
    const c2 = st().doc.components[2] as CoilComponent
    expect(c2.airside?.position).toEqual({ x: 50, y: 60 })
    expect(c2).not.toHaveProperty('position') // unplaced in the Water view (R25.4)
    expect(st().doc.ducts.map((d) => d.id)).toEqual(['D1']) // D1 was not selected
    expect(st().selection).toEqual(['R2', 'C2'])
    expect(valid(st().doc)).toBe(true)
  })

  // L87 (PLAN 60.1 → R29.4, V2.1.1-T13): the count notice replaces NOTICE_PASTE_OTHER_VIEW.
  it('refuses to paste an Airside copy in the Water view, with the notice', () => {
    st().setView('airside')
    st().setSelection(['R1'])
    st().copy()
    st().setView('water')
    const n = past()
    const doc = st().doc
    st().paste({ x: 60, y: 60 })
    expect(st().doc).toBe(doc)
    expect(past()).toBe(n)
    expect(st().notice).toBe("1 copied object doesn't belong in the Water view and was not pasted.")
  })

  // L87 (PLAN 60.1 → R29.4, V2.1.1-T13): the count notice replaces NOTICE_PASTE_OTHER_VIEW.
  it('refuses to paste a Water copy in the Airside view', () => {
    st().setSelection(['B1'])
    st().copy()
    st().setView('airside')
    const n = past()
    const doc = st().doc
    st().paste({ x: 60, y: 60 })
    expect(st().doc).toBe(doc)
    expect(past()).toBe(n)
    expect(st().notice).toBe("1 copied object doesn't belong in the Airside view and was not pasted.")
  })

  // L87 (R20.3 → R25.3, V2.1.1-T8): replaces "a coil gets an airside placement".
  it('a Water copy pastes in the Water view as before, a coil is placed in the Water view only', () => {
    st().setSelection(['C1'])
    st().copy()
    st().paste({ x: 40, y: 0 })
    const c = st().doc.components.find((x) => x.id === 'C2') as CoilComponent
    expect(c.position).toEqual({ x: 40, y: 0 })
    expect(c).not.toHaveProperty('airside')
    expect(valid(st().doc)).toBe(true)
  })

  // L87 (R2 → R29.3, V2.1.1-T13): cut is copy plus Delete, so the coil goes too, in both views. Was "cuts rooms only".
  it('cutting in the Airside view cuts the room and the coil', () => {
    st().setView('airside')
    st().setSelection(['R1', 'C1'])
    const before = structuredClone(st().doc)
    const n = past()
    st().cut()
    expect(st().doc.rooms).toEqual([])
    expect(st().doc.components.map((c) => c.id)).toEqual(['B1'])
    expect([...st().doc.pipes, ...st().doc.ducts].flatMap((p) => [p.a?.id, p.b?.id])).not.toContain('C1')
    expect(st().clipboard?.map((c) => c.id)).toEqual(['R1', 'C1'])
    expect(valid(st().doc)).toBe(true)
    expect(past()).toBe(n + 1)
    st().undo()
    expect(st().doc).toEqual(before)
  })
})

describe('whole-document actions', () => {
  it('clearDrawing clears the Airside objects too and the stash', () => {
    st().resetDocument(withDuct())
    st().setView('airside')
    st().setSelection(['R1'])
    st().setView('water')
    st().clearDrawing()
    expect(st().doc.rooms).toEqual([])
    expect(st().doc.ducts).toEqual([])
    st().setView('airside')
    expect(st().selection).toEqual([])
  })

  it('an Airside-only drawing is not "empty" for clearDrawing', () => {
    st().resetDocument({ ...EMPTY_DOC, rooms: withDuct().rooms })
    const n = past()
    st().clearDrawing()
    expect(past()).toBe(n + 1)
    expect(st().doc.rooms).toEqual([])
  })
})
