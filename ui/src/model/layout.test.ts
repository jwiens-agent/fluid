import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { CONNECTOR_SIDES, layoutOf, portSpot } from './connectors'
import type { ConnectorSides } from './connectors'
import { NOTICE_LAYOUT_REFUSED, layoutNotice, setConnectorLayout } from './layout'
import { makeComponent, makePipe } from './ops'
import type { Component, GridPoint, PortName, SystemDescription } from './schema'

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const mustParse = (d: SystemDescription): void => {
  const r = parseDrawing(clone(d))
  expect(r.ok, r.ok ? '' : (r as { message: string }).message).toBe(true)
  if (r.ok) expect(JSON.stringify(r.doc)).toBe(JSON.stringify(d))
}

const coil = (id: string, x: number, y: number, connectors?: Component['connectors']): Component =>
  makeComponent({
    id,
    type: 'coil',
    connectors,
    position: { x, y },
    parameters: { coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: 'heating' },
  })
const boiler = (id: string, x: number, y: number): Component =>
  makeComponent({
    id,
    type: 'boiler',
    position: { x, y },
    parameters: { supply_temp_f: 180 },
  })

const sidesOf = (c: Component): ConnectorSides => layoutOf(c).sides
const find = (d: SystemDescription, id: string): Component => d.components.find((c) => c.id === id)!
const anchor = (d: SystemDescription, id: string, port: PortName): GridPoint => portSpot(find(d, id), port).point

/**
 * One coil C1 with a pipe of `segs` segments leaving `port` to a far-away
 * coil C2 (which keeps the default layout). The route is a staircase, so the
 * segments are real and every point is distinct.
 */
function oneCoilDoc(port: PortName, segs: number, c1: Component): SystemDescription {
  const start = portSpot(c1, port).point
  // The far end is placed so that the route is a clean staircase of `segs` segments.
  const end: GridPoint = { x: start.x + 30, y: start.y + (segs === 1 ? 0 : 10) }
  const c2 = coil('C2', end.x + 2, end.y)
  const route: GridPoint[] =
    segs === 1
      ? [start, end]
      : segs === 2
        ? [start, { x: end.x, y: start.y }, end]
        : [start, { x: start.x + 15, y: start.y }, { x: start.x + 15, y: end.y }, end]
  return {
    version: 3, rooms: [], duct_nodes: [], ducts: [],
    components: [c1, c2],
    nodes: [],
    pipes: [makePipe({ id: 'P1', a: { id: 'C1', port }, b: { id: 'C2', port: 'in' }, route })],
  }
}

describe('layoutNotice', () => {
  it('has the exact texts', () => {
    expect(layoutNotice(0)).toBeNull()
    expect(layoutNotice(1)).toBe('Connector layout changed: 1 pipe section removed.')
    expect(layoutNotice(2)).toBe('Connector layout changed: 2 pipe sections removed.')
    expect(layoutNotice(11)).toBe('Connector layout changed: 11 pipe sections removed.')
    expect(NOTICE_LAYOUT_REFUSED).toBe('That change would make the drawing invalid.')
  })
})

describe('switch', () => {
  const doc: SystemDescription = (() => {
    const a = coil('C1', 0, 0)
    const b = coil('C2', 10, 0)
    const route = [portSpot(a, 'out').point, portSpot(b, 'in').point]
    return {
      version: 3, rooms: [], duct_nodes: [], ducts: [],
      components: [a, b],
      nodes: [],
      pipes: [makePipe({ id: 'P1', a: { id: 'C1', port: 'out' }, b: { id: 'C2', port: 'in' }, route })],
    }
  })()

  it('swaps the pipe port on the component and nothing else', () => {
    const r = setConnectorLayout(doc, ['C1'], { switched: true })
    expect(r.refused).toBe(false)
    expect(r.removed).toBe(0)
    expect(find(r.doc, 'C1').connectors).toEqual({ sides: 'left-right', switched: true })
    expect(r.doc.pipes[0].a).toEqual({ id: 'C1', port: 'in' })
    expect(r.doc.pipes[0].b).toEqual({ id: 'C2', port: 'in' })
    expect(r.doc.pipes[0].route).toEqual(doc.pipes[0].route)
    expect(find(r.doc, 'C2')).toBe(doc.components[1])
    mustParse(r.doc)
    // G3: anchors still match the ends of the route.
    expect(anchor(r.doc, 'C1', 'in')).toEqual(doc.pipes[0].route[0])
  })

  it('switching twice returns a deep-equal doc', () => {
    const once = setConnectorLayout(doc, ['C1', 'C2'], { switched: true }).doc
    const twice = setConnectorLayout(once, ['C1', 'C2'], { switched: false }).doc
    expect(twice).toEqual(doc)
    expect(JSON.stringify(twice)).toBe(JSON.stringify(doc))
  })

  it('swaps both ends of a self-pipe', () => {
    const c = coil('C1', 0, 0)
    const route = [portSpot(c, 'out').point, { x: 5, y: 0 }, { x: 5, y: 3 }, { x: -5, y: 3 }, { x: -5, y: 0 }, portSpot(c, 'in').point]
    const d: SystemDescription = {
      version: 3, rooms: [], duct_nodes: [], ducts: [],
      components: [c],
      nodes: [],
      pipes: [makePipe({ id: 'P1', a: { id: 'C1', port: 'out' }, b: { id: 'C1', port: 'in' }, route })],
    }
    const r = setConnectorLayout(d, ['C1'], { switched: true })
    expect(r.doc.pipes[0].a).toEqual({ id: 'C1', port: 'in' })
    expect(r.doc.pipes[0].b).toEqual({ id: 'C1', port: 'out' })
    mustParse(r.doc)
  })

  it('keeps junction ends and open ends as they are', () => {
    const c = coil('C1', 0, 0)
    const d: SystemDescription = {
      version: 3, rooms: [], duct_nodes: [], ducts: [],
      components: [c],
      nodes: [{ id: 'J1', position: { x: 10, y: 0 } }],
      pipes: [
        makePipe({ id: 'P1', a: { id: 'C1', port: 'out' }, b: { id: 'J1' }, route: [{ x: 2, y: 0 }, { x: 10, y: 0 }] }),
        makePipe({ id: 'P2', route: [{ x: 20, y: 0 }, { x: 21, y: 0 }] }),
      ],
    }
    const r = setConnectorLayout(d, ['C1'], { switched: true })
    expect(r.doc.pipes[0]).toEqual({ id: 'P1', a: { id: 'C1', port: 'in' }, b: { id: 'J1' }, route: d.pipes[0].route })
    expect(r.doc.pipes[1]).toBe(d.pipes[1])
    mustParse(r.doc)
  })
})

describe('sides: every ordered pair, in and out, switched or not, 1 to 3 segments', () => {
  const pairs: [ConnectorSides, ConnectorSides][] = []
  for (const a of CONNECTOR_SIDES) for (const b of CONNECTOR_SIDES) if (a !== b) pairs.push([a, b])

  it('has 30 ordered pairs', () => expect(pairs).toHaveLength(30))

  it.each(pairs)('%s -> %s', (from, to) => {
    for (const switched of [false, true]) {
      for (const port of ['in', 'out'] as const) {
        for (const segs of [1, 2, 3]) {
          const c1 = coil('C1', 0, 0, switched ? { sides: from, switched: true } : { sides: from })
          const before = oneCoilDoc(port, segs, c1)
          mustParse(before)
          const r = setConnectorLayout(before, ['C1'], { sides: to })
          const label = `${switched} ${port} ${segs}`
          expect(r.refused, label).toBe(false)
          expect(r.removed, label).toBe(1)
          expect(sidesOf(find(r.doc, 'C1')), label).toBe(to)
          expect(layoutOf(find(r.doc, 'C1')).switched, label).toBe(switched)
          if (segs === 1) {
            expect(r.doc.pipes, label).toEqual([])
          } else {
            const p = r.doc.pipes[0]
            const old = before.pipes[0]
            expect(p.a, label).toBeUndefined()
            expect('a' in p, label).toBe(false)
            expect(p.b, label).toEqual(old.b)
            expect(p.route, label).toEqual(old.route.slice(1))
          }
          expect(find(r.doc, 'C2'), label).toBe(before.components[1])
          mustParse(r.doc)
        }
      }
    }
  })
})

describe('sides: edge cases', () => {
  // Both anchors of every layout share an x or a y, so a valid 2-segment self-pipe cannot exist
  // (it would have to fold back on itself and normalization removes that); 1 and 3 segments can.
  it('self-pipe with 1 and 3 segments', () => {
    for (const segs of [1, 3]) {
      const c = coil('C1', 0, 0, { sides: 'top-bottom' })
      const s = portSpot(c, 'out').point
      const e = portSpot(c, 'in').point
      // Staircase between the two anchors with `segs` segments.
      const route: GridPoint[] = [s]
      for (let i = 1; i < segs; i++) {
        const prev = route[i - 1]
        route.push(i % 2 === 1 ? { x: prev.x + 4, y: prev.y } : { x: prev.x, y: e.y })
      }
      route.push(e)
      const doc: SystemDescription = {
        version: 3, rooms: [], duct_nodes: [], ducts: [],
        components: [c],
        nodes: [],
        pipes: [makePipe({ id: 'P1', a: { id: 'C1', port: 'out' }, b: { id: 'C1', port: 'in' }, route })],
      }
      mustParse(doc)
      const r = setConnectorLayout(doc, ['C1'], { sides: 'left-right' })
      if (segs === 1) {
        expect(r.doc.pipes, `segs ${segs}`).toEqual([])
        expect(r.removed).toBe(1)
      } else {
        expect(r.removed).toBe(2)
        const p = r.doc.pipes[0]
        expect(p.a).toBeUndefined()
        expect(p.b).toBeUndefined()
        expect(p.route).toEqual(route.slice(1, -1))
      }
      mustParse(r.doc)
    }
  })

  it('two pipes on one port are both cut', () => {
    const c1 = coil('C1', 0, 0)
    const c2 = coil('C2', 20, -5)
    const c3 = coil('C3', 20, 5)
    const s = portSpot(c1, 'out').point
    const mk = (id: string, to: Component) =>
      makePipe({
        id,
        a: { id: 'C1', port: 'out' },
        b: { id: to.id, port: 'in' },
        route: [s, { x: s.x, y: portSpot(to, 'in').point.y }, portSpot(to, 'in').point],
      })
    const doc: SystemDescription = { version: 3, rooms: [], duct_nodes: [], ducts: [], components: [c1, c2, c3], nodes: [], pipes: [mk('P1', c2), mk('P2', c3)] }
    mustParse(doc)
    const r = setConnectorLayout(doc, ['C1'], { sides: 'top' })
    expect(r.removed).toBe(2)
    expect(r.doc.pipes.map((p) => p.a)).toEqual([undefined, undefined])
    expect(r.doc.pipes.map((p) => p.route.length)).toEqual([2, 2])
    mustParse(r.doc)
  })

  it('a pipe between two changed components loses both end sections; 2 segments go entirely', () => {
    const c1 = coil('C1', 0, 0)
    const c2 = coil('C2', 10, 0)
    const mk = (route: GridPoint[]): SystemDescription => ({
      version: 3, rooms: [], duct_nodes: [], ducts: [],
      components: [c1, c2],
      nodes: [],
      pipes: [makePipe({ id: 'P1', a: { id: 'C1', port: 'out' }, b: { id: 'C2', port: 'in' }, route })],
    })
    const s = portSpot(c1, 'out').point
    const e = portSpot(c2, 'in').point
    const three = mk([s, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 8, y: 3 }, { x: 8, y: 0 }, e])
    const r3 = setConnectorLayout(three, ['C1', 'C2'], { sides: 'top-bottom' })
    expect(r3.removed).toBe(2)
    expect(r3.doc.pipes[0].a).toBeUndefined()
    expect(r3.doc.pipes[0].b).toBeUndefined()
    expect(r3.doc.pipes[0].route).toEqual(three.pipes[0].route.slice(1, -1))
    mustParse(r3.doc)
    const two = mk([s, { x: 6, y: 0 }, e])
    const r2 = setConnectorLayout(two, ['C1', 'C2'], { sides: 'top-bottom' })
    expect(r2.removed).toBe(2)
    expect(r2.doc.pipes).toEqual([])
    // Only one of the two changes: one end cut only.
    const r1 = setConnectorLayout(two, ['C1'], { sides: 'top-bottom' })
    expect(r1.removed).toBe(1)
    expect(r1.doc.pipes[0].a).toBeUndefined()
    expect(r1.doc.pipes[0].b).toEqual({ id: 'C2', port: 'in' })
  })

  it('pipes on other components are untouched and junctions are kept', () => {
    const c1 = coil('C1', 0, 0)
    const c2 = coil('C2', 20, 0)
    const doc: SystemDescription = {
      version: 3, rooms: [], duct_nodes: [], ducts: [],
      components: [c1, c2],
      nodes: [{ id: 'J1', position: { x: 10, y: 0 } }],
      pipes: [
        makePipe({ id: 'P1', a: { id: 'C1', port: 'out' }, b: { id: 'J1' }, route: [{ x: 2, y: 0 }, { x: 10, y: 0 }] }),
        makePipe({ id: 'P2', a: { id: 'J1' }, b: { id: 'C2', port: 'in' }, route: [{ x: 10, y: 0 }, { x: 18, y: 0 }] }),
      ],
    }
    mustParse(doc)
    const r = setConnectorLayout(doc, ['C1'], { sides: 'top-bottom' })
    expect(r.removed).toBe(1)
    expect(r.doc.pipes).toHaveLength(1)
    expect(r.doc.pipes[0]).toBe(doc.pipes[1])
    expect(r.doc.nodes).toBe(doc.nodes)
    mustParse(r.doc)
  })
})

describe('arrangement', () => {
  const cases: [ConnectorSides, 'opposite' | 'same', ConnectorSides][] = [
    ['left-right', 'same', 'left'],
    ['top-bottom', 'same', 'top'],
    ['left', 'opposite', 'left-right'],
    ['right', 'opposite', 'left-right'],
    ['top', 'opposite', 'top-bottom'],
    ['bottom', 'opposite', 'top-bottom'],
  ]
  it.each(cases)('%s -> %s gives %s', (from, arr, to) => {
    const doc: SystemDescription = { version: 3, rooms: [], duct_nodes: [], ducts: [], components: [coil('C1', 0, 0, { sides: from })], nodes: [], pipes: [] }
    const r = setConnectorLayout(doc, ['C1'], { arrangement: arr })
    expect(sidesOf(find(r.doc, 'C1'))).toBe(to)
    mustParse(r.doc)
  })

  it.each([
    ['left-right', 'opposite'],
    ['top-bottom', 'opposite'],
    ['left', 'same'],
    ['right', 'same'],
    ['top', 'same'],
    ['bottom', 'same'],
  ] as const)('%s already %s: same doc reference', (from, arr) => {
    const doc: SystemDescription = { version: 3, rooms: [], duct_nodes: [], ducts: [], components: [coil('C1', 0, 0, { sides: from })], nodes: [], pipes: [] }
    const r = setConnectorLayout(doc, ['C1'], { arrangement: arr })
    expect(r.doc).toBe(doc)
    expect(r.removed).toBe(0)
    expect(r.refused).toBe(false)
  })

  it('keeps switched', () => {
    const doc: SystemDescription = {
      version: 3, rooms: [], duct_nodes: [], ducts: [],
      components: [coil('C1', 0, 0, { sides: 'left-right', switched: true })],
      nodes: [],
      pipes: [],
    }
    const r = setConnectorLayout(doc, ['C1'], { arrangement: 'same' })
    expect(find(r.doc, 'C1').connectors).toEqual({ sides: 'left', switched: true })
  })
})

describe('no-op, targets, canonical form', () => {
  const doc: SystemDescription = {
    version: 3, rooms: [], duct_nodes: [], ducts: [],
    components: [coil('C1', 0, 0), boiler('B1', 10, 0)],
    nodes: [{ id: 'J1', position: { x: 30, y: 0 } }],
    pipes: [],
  }

  it('returns the same reference when nothing changes', () => {
    for (const change of [{ switched: false }, { sides: 'left-right' as const }, { arrangement: 'opposite' as const }]) {
      const r = setConnectorLayout(doc, ['C1', 'B1'], change)
      expect(r.doc).toBe(doc)
      expect(r.removed).toBe(0)
      expect(r.refused).toBe(false)
    }
  })

  it('ignores junctions, pipes and unknown ids; deduplicates', () => {
    const r = setConnectorLayout(doc, ['J1', 'P9', 'nope', 'C1', 'C1'], { sides: 'top' })
    expect(sidesOf(find(r.doc, 'C1'))).toBe('top')
    expect(find(r.doc, 'B1')).toBe(doc.components[1])
    expect(r.doc.nodes).toBe(doc.nodes)
    expect(setConnectorLayout(doc, ['J1', 'nope'], { sides: 'top' }).doc).toBe(doc)
  })

  it('the default layout removes the connectors key; switched only when true; key order kept', () => {
    const named = makeComponent({ ...coil('C1', 0, 0), name: 'Coil', color: '#aabbcc' })
    const d: SystemDescription = { version: 3, rooms: [], duct_nodes: [], ducts: [], components: [named], nodes: [], pipes: [] }
    const a = setConnectorLayout(d, ['C1'], { sides: 'bottom' }).doc
    expect(find(a, 'C1').connectors).toEqual({ sides: 'bottom' })
    expect(Object.keys(find(a, 'C1'))).toEqual(['id', 'type', 'name', 'color', 'connectors', 'position', 'airside', 'parameters'])
    const b = setConnectorLayout(a, ['C1'], { switched: true }).doc
    expect(JSON.stringify(find(b, 'C1').connectors)).toBe('{"sides":"bottom","switched":true}')
    const c = setConnectorLayout(b, ['C1'], { sides: 'left-right' }).doc
    expect(JSON.stringify(find(c, 'C1').connectors)).toBe('{"sides":"left-right","switched":true}')
    const e = setConnectorLayout(c, ['C1'], { switched: false }).doc
    expect('connectors' in find(e, 'C1')).toBe(false)
    expect(Object.keys(find(e, 'C1'))).toEqual(['id', 'type', 'name', 'color', 'position', 'airside', 'parameters'])
    mustParse(e)
  })

  it('does not mutate its input', () => {
    const before = JSON.stringify(doc)
    setConnectorLayout(doc, ['C1', 'B1'], { sides: 'top' })
    expect(JSON.stringify(doc)).toBe(before)
  })
})

describe('R-VALID', () => {
  it('a refusal returns the input doc', () => {
    // A component whose pipe cut cannot make things invalid, so force a refusal by a doc that is
    // already invalid in a way the gate sees: a position outside the drawing area.
    const c = coil('C1', 5_000_000, 0)
    const doc: SystemDescription = { version: 3, rooms: [], duct_nodes: [], ducts: [], components: [c], nodes: [], pipes: [] }
    const r = setConnectorLayout(doc, ['C1'], { sides: 'top' })
    expect(r.refused).toBe(true)
    expect(r.removed).toBe(0)
    expect(r.doc).toBe(doc)
  })
})

describe('property: random layout changes keep the drawing valid', () => {
  it(
    'every result parses, is canonical, and G3 holds for the remaining attached ends',
    () => {
      let seed = 12345
      const rnd = (n: number): number => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        return seed % n
      }
      for (let run = 0; run < 150; run++) {
        let doc = oneCoilDoc(rnd(2) ? 'in' : 'out', 1 + rnd(3), coil('C1', 0, 0))
        for (let step = 0; step < 6; step++) {
          const change =
            rnd(3) === 0
              ? { switched: rnd(2) === 1 }
              : rnd(2) === 0
                ? { arrangement: rnd(2) ? ('same' as const) : ('opposite' as const) }
                : { sides: CONNECTOR_SIDES[rnd(6)] }
          const r = setConnectorLayout(doc, ['C1', 'C2'].slice(0, 1 + rnd(2)), change)
          expect(r.refused).toBe(false)
          mustParse(r.doc)
          for (const p of r.doc.pipes) {
            for (const [end, pt] of [[p.a, p.route[0]], [p.b, p.route.at(-1)!]] as const) {
              if (end?.port) expect(anchor(r.doc, end.id, end.port)).toEqual(pt)
            }
          }
          doc = r.doc
        }
      }
    },
    30_000,
  )
})
