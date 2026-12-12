// V2.1-T9 AC1: the lens (PLAN 60.1). applyViewDoc(doc, v, viewDoc(doc, v)) is the
// identity for both views and 20 seeded random documents; the Water view is the
// document's own arrays; moving a coil in the Airside view changes only
// `airside.position`; renaming changes `name` in either view; deleting a coil in
// either view removes it with its pipes and its ducts.
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { defaultAirSideParameters } from './defaults'
import { portAnchor } from './geometry'
import type { CoilComponent, Component, GridPoint, Pipe, Room, SystemDescription } from './schema'
import { applyViewDoc, viewDoc, viewOf, type RoomComponent, type View, type ViewDoc } from './views'

/** mulberry32: a small seeded generator. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const direct = { coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: 'heating' } as const

function coil(id: string, at: GridPoint, air: GridPoint, extra: Partial<CoilComponent> = {}): CoilComponent {
  return { id, type: 'coil', position: at, airside: { position: air }, parameters: defaultAirSideParameters('cooling'), ...extra } // V2.1.1-T1: the Airside view shows Air side coils only
}

function straight(from: GridPoint, to: GridPoint): GridPoint[] {
  return from.x === to.x || from.y === to.y ? [from, to] : [from, { x: to.x, y: from.y }, to]
}

/** A random document: sources, coils with both placements, rooms, junctions, pipes and ducts. */
function randomDoc(seed: number): SystemDescription {
  const r = rng(seed)
  const int = (n: number) => Math.floor(r() * n)
  const components: Component[] = []
  const rooms: Room[] = []
  const nb = 1 + int(2)
  for (let i = 1; i <= nb; i++) {
    components.push({ id: `B${i}`, type: 'boiler', position: { x: -40, y: i * 10 }, parameters: { supply_temp_f: 150 + int(30) } })
  }
  const nc = 1 + int(4)
  for (let i = 1; i <= nc; i++) {
    const extra: Partial<CoilComponent> = {}
    if (r() < 0.5) extra.name = `Coil ${i}`
    if (r() < 0.3) extra.color = '#8e4ec6'
    if (r() < 0.3) extra.connectors = { sides: 'top-bottom' }
    const c = coil(`C${i}`, { x: 10 * i, y: 0 }, { x: 10 * i + int(5), y: 40 + int(5) }, extra)
    if (r() < 0.3) c.airside = { ...c.airside, connectors: { sides: 'top-bottom', switched: true } }
    components.push(c)
  }
  const nr = int(4)
  for (let i = 1; i <= nr; i++) {
    const room: Room = { id: `R${i}`, position: { x: 10 * i, y: 80 }, parameters: { mode: 'cooling', load_btu_hr: 12000, setpoint_f: 75 } }
    if (r() < 0.5) room.name = `Room ${i}`
    rooms.push(room)
  }
  const pipes: Pipe[] = []
  const ducts: Pipe[] = []
  const first = components.find((c) => c.type === 'coil') as CoilComponent
  const boiler = components[0]
  pipes.push({
    id: 'P1',
    a: { id: boiler.id, port: 'out' },
    b: { id: first.id, port: 'in' },
    route: straight(portAnchor(boiler, 'out'), portAnchor(first, 'in')),
  })
  if (rooms.length > 0) {
    const air = { position: first.airside.position, connectors: first.airside.connectors }
    ducts.push({
      id: 'D1',
      a: { id: first.id, port: 'out' },
      b: { id: rooms[0].id, port: 'in' },
      route: straight(portAnchor(air, 'out'), portAnchor(rooms[0], 'in')),
    })
  }
  return {
    version: 3,
    components,
    nodes: [{ id: 'J1', position: { x: -30, y: 5 } }],
    pipes,
    rooms,
    duct_nodes: r() < 0.5 ? [{ id: 'DJ1', position: { x: 5, y: 60 } }] : [],
    ducts,
  }
}

const VIEWS: View[] = ['water', 'airside']

describe('the generated documents are valid drawings', () => {
  it('all 20 pass parseDrawing', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = parseDrawing(JSON.parse(JSON.stringify(randomDoc(seed))))
      expect(r.ok, `seed ${seed}`).toBe(true)
    }
  })
})

describe('lens identity', () => {
  it.each(VIEWS)('applyViewDoc(doc, %s, viewDoc(doc, %s)) deep-equals doc, for 20 seeded documents', (view) => {
    for (let seed = 1; seed <= 20; seed++) {
      const doc = randomDoc(seed)
      const back = applyViewDoc(doc, view, viewDoc(doc, view))
      expect(back).toEqual(doc)
      expect(back).toBe(doc)
    }
  })

  it('an edit that changes nothing returns the same document', () => {
    const doc = randomDoc(3)
    const v = viewDoc(doc, 'airside')
    const copy: ViewDoc = { ...v, components: [...v.components], nodes: [...v.nodes], pipes: [...v.pipes] }
    expect(applyViewDoc(doc, 'airside', copy)).toBe(doc)
  })

  it('viewDoc is memoized per (doc, view)', () => {
    const doc = randomDoc(4)
    expect(viewDoc(doc, 'airside')).toBe(viewDoc(doc, 'airside'))
    expect(viewDoc(doc, 'water')).toBe(viewDoc(doc, 'water'))
    expect(viewDoc(randomDoc(4), 'airside')).not.toBe(viewDoc(doc, 'airside'))
  })
})

describe('Water view', () => {
  it("its components, nodes and pipes are the document's own arrays", () => {
    const doc = randomDoc(5)
    const v = viewDoc(doc, 'water')
    expect(v.components).toBe(doc.components)
    expect(v.nodes).toBe(doc.nodes)
    expect(v.pipes).toBe(doc.pipes)
  })

  it('a coil added in the Water view gets airside at its own position (L21)', () => {
    const doc = randomDoc(5)
    const v = viewDoc(doc, 'water')
    const bare = { id: 'C9', type: 'coil', position: { x: 33, y: 7 }, parameters: { ...direct } } as unknown as Component
    const next = applyViewDoc(doc, 'water', { ...v, components: [...v.components, bare] })
    const added = next.components.find((c) => c.id === 'C9') as CoilComponent
    expect(added.airside).toEqual({ position: { x: 33, y: 7 } })
    expect(parseDrawing(JSON.parse(JSON.stringify(next))).ok).toBe(true)
  })
})

describe('Airside view', () => {
  const doc = randomDoc(7)

  it('lists rooms (as type room) first, then every coil placed by its airside fields', () => {
    const v = viewDoc(doc, 'airside')
    const rooms = doc.rooms
    const coils = doc.components.filter((c): c is CoilComponent => c.type === 'coil')
    expect(v.components.map((c) => c.id)).toEqual([...rooms.map((r) => r.id), ...coils.map((c) => c.id)])
    for (const rc of v.components.filter((c): c is RoomComponent => c.type === 'room')) {
      expect(rc.parameters).toBe(rooms.find((r) => r.id === rc.id)!.parameters)
    }
    for (const c of coils) {
      const shown = v.components.find((x) => x.id === c.id)!
      expect(shown.position).toEqual(c.airside.position)
      expect(shown.connectors).toEqual(c.airside.connectors)
    }
    expect(v.nodes).toBe(doc.duct_nodes)
    expect(v.pipes).toBe(doc.ducts)
  })

  it('has no boilers or chillers', () => {
    expect(viewDoc(doc, 'airside').components.some((c) => c.type === 'boiler' || c.type === 'chiller')).toBe(false)
  })

  it('moving a coil changes only airside.position', () => {
    const v = viewDoc(doc, 'airside')
    const moved = v.components.map((c) => (c.id === 'C1' ? { ...c, position: { x: 99, y: 98 } } : c))
    const next = applyViewDoc(doc, 'airside', { ...v, components: moved })
    const before = doc.components.find((c) => c.id === 'C1') as CoilComponent
    const after = next.components.find((c) => c.id === 'C1') as CoilComponent
    expect(after.airside.position).toEqual({ x: 99, y: 98 })
    expect(after.position).toEqual(before.position)
    expect(after.connectors).toEqual(before.connectors)
    expect(after.parameters).toEqual(before.parameters)
    expect({ ...after, airside: before.airside }).toEqual(before)
    expect(next.rooms).toBe(doc.rooms)
    expect(next.pipes).toBe(doc.pipes)
  })

  it('a layout change in the Airside view writes airside.connectors, not the water ones', () => {
    const v = viewDoc(doc, 'airside')
    const edited = v.components.map((c) => (c.id === 'C1' ? { ...c, connectors: { sides: 'left' as const } } : c))
    const after = applyViewDoc(doc, 'airside', { ...v, components: edited }).components.find((c) => c.id === 'C1') as CoilComponent
    const before = doc.components.find((c) => c.id === 'C1') as CoilComponent
    expect(after.airside.connectors).toEqual({ sides: 'left' })
    expect(after.connectors).toEqual(before.connectors)
  })

  it('a room edit goes to rooms, without the type key', () => {
    const v = viewDoc(doc, 'airside')
    if (doc.rooms.length === 0) throw new Error('seed 7 has no room')
    const edited = v.components.map((c) =>
      c.id === 'R1' ? { ...c, parameters: { mode: 'heating' as const, load_btu_hr: 5000, setpoint_f: 70 } } : c,
    ) as ViewDoc['components']
    const next = applyViewDoc(doc, 'airside', { ...v, components: edited })
    expect(next.rooms[0]).toEqual({ ...doc.rooms[0], parameters: { mode: 'heating', load_btu_hr: 5000, setpoint_f: 70 } })
    expect(next.rooms[0]).not.toHaveProperty('type')
    expect(next.components).toBe(doc.components)
  })

  // V2.1.1-T1 (70.1.5, interim) replaces "coils that appear only in an edited Airside document are ignored".
  it('a coil that appears only in an edited Airside document is added, with its water position a copy', () => {
    const v = viewDoc(doc, 'airside')
    const added = coil('C77', { x: 2, y: 2 }, { x: 2, y: 2 })
    const next = applyViewDoc(doc, 'airside', { ...v, components: [...v.components, added] })
    const got = next.components.find((c) => c.id === 'C77') as CoilComponent
    expect(got.position).toEqual({ x: 2, y: 2 })
    expect(got.airside).toEqual({ position: { x: 2, y: 2 } })
    expect(parseDrawing(JSON.parse(JSON.stringify(next))).ok).toBe(true)
  })

  it('a Direct load coil is not in the Airside view, and an Airside edit keeps it as it is', () => {
    const withDirect: SystemDescription = {
      ...doc,
      components: [...doc.components, { ...coil('C88', { x: 5, y: 5 }, { x: 6, y: 6 }), parameters: { ...direct } }],
    }
    const v = viewDoc(withDirect, 'airside')
    expect(v.components.some((c) => c.id === 'C88')).toBe(false)
    const moved = v.components.map((c) => (c.id === 'C1' ? { ...c, position: { x: 99, y: 98 } } : c))
    const next = applyViewDoc(withDirect, 'airside', { ...v, components: moved })
    expect(next.components.find((c) => c.id === 'C88')).toBe(withDirect.components.find((c) => c.id === 'C88'))
    expect(viewDoc(withDirect, 'water').components.some((c) => c.id === 'C88')).toBe(true)
  })
})

describe('renaming', () => {
  it.each(VIEWS)('in the %s view changes name', (view) => {
    const doc = randomDoc(7)
    const v = viewDoc(doc, view)
    const edited = v.components.map((c) => (c.id === 'C2' ? { ...c, name: 'Renamed' } : c)) as ViewDoc['components']
    const next = applyViewDoc(doc, view, { ...v, components: edited })
    const before = doc.components.find((c) => c.id === 'C2') as CoilComponent
    const after = next.components.find((c) => c.id === 'C2') as CoilComponent
    expect(after.name).toBe('Renamed')
    expect({ ...after, name: before.name }).toEqual(before)
    if (view === 'airside') {
      expect(Object.keys(after).indexOf('name')).toBeLessThan(Object.keys(after).indexOf('position'))
    }
  })
})

describe('deleting a coil', () => {
  const doc = randomDoc(9)
  it.each(VIEWS)('in the %s view removes it, its pipes and its ducts (R20.3)', (view) => {
    const v = viewDoc(doc, view)
    const edited = v.components.filter((c) => c.id !== 'C1')
    const next = applyViewDoc(doc, view, { ...v, components: edited })
    expect(next.components.some((c) => c.id === 'C1')).toBe(false)
    const touches = (p: Pipe) => p.a?.id === 'C1' || p.b?.id === 'C1'
    expect(doc.pipes.some(touches)).toBe(true)
    expect(next.pipes.some(touches)).toBe(false)
    expect(next.ducts.some(touches)).toBe(false)
    expect(next.pipes.length).toBe(doc.pipes.filter((p) => !touches(p)).length)
    expect(next.ducts.length).toBe(doc.ducts.filter((p) => !touches(p)).length)
    expect(next.rooms).toBe(doc.rooms)
    expect(parseDrawing(JSON.parse(JSON.stringify(next))).ok).toBe(true)
  })

  it('has a duct on C1 to remove', () => {
    expect(doc.ducts.some((p) => p.a?.id === 'C1')).toBe(true)
  })
})

describe('viewOf', () => {
  const doc = randomDoc(9)
  it('names the view of every kind of object', () => {
    expect(viewOf(doc, 'B1')).toBe('water')
    expect(viewOf(doc, 'J1')).toBe('water')
    expect(viewOf(doc, 'P1')).toBe('water')
    expect(viewOf(doc, 'C1')).toBe('both')
    expect(viewOf(doc, 'R1')).toBe('airside')
    expect(viewOf(doc, 'D1')).toBe('airside')
    expect(viewOf(doc, 'nope')).toBeNull()
  })
  it('knows duct junctions', () => {
    const d: SystemDescription = { ...doc, duct_nodes: [{ id: 'DJ1', position: { x: 0, y: 0 } }] }
    expect(viewOf(d, 'DJ1')).toBe('airside')
  })
})
