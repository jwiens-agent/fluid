import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { dragSegment, moveSelected } from './routing'
import type { GridPoint, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const route = (d: SystemDescription, id: string): GridPoint[] => d.pipes.find((p) => p.id === id)!.route
const rect = (r: GridPoint[]): boolean => r.every((p, i) => i === 0 || (p.x === r[i - 1].x) !== (p.y === r[i - 1].y))

/** B1 out (6,5) -P1-> J (10,5); J -P2-> open (10,9); J -P3-> C1 in (14,5). */
function doc(): SystemDescription {
  return {
    version: 3,
    components: [
      { id: 'B1', type: 'boiler', position: P(4, 5), parameters: { supply_temp_f: 180 } },
      { id: 'C1', type: 'coil', position: P(16, 5), airside: { position: P(16, 5) }, parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' } },
    ],
    nodes: [{ id: 'J', position: P(10, 5) }],
    pipes: [
      { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'J' }, route: [P(6, 5), P(10, 5)] },
      { id: 'P2', a: { id: 'J' }, route: [P(10, 5), P(10, 9)] },
      { id: 'P3', a: { id: 'J' }, b: { id: 'C1', port: 'in' }, route: [P(10, 5), P(14, 5)] },
    ],
    rooms: [],
    duct_nodes: [],
    ducts: [],
  } as unknown as SystemDescription
}

describe('T11 tester: junction carry next to connectors (criterion 2 + R30)', () => {
  for (const [name, move] of [
    ['moveSelected', (d: SystemDescription) => moveSelected(d, [], [{ pipeId: 'P1', index: 0 }], P(0, 2)).doc],
    ['dragSegment', (d: SystemDescription) => dragSegment(d, { pipeId: 'P1', index: 0 }, 2)],
  ] as const) {
    it(`${name}: connector end keeps its jog, J moves, connector pipe stays attached and rectilinear`, () => {
      const d = doc()
      const m = move(d)
      expect(m).not.toBe(d)
      expect(m.nodes[0].position).toEqual(P(10, 7))
      expect(route(m, 'P1')[0]).toEqual(P(6, 5)) // connector end fixed
      expect(route(m, 'P1').length).toBeGreaterThan(2) // jog inserted at the connector
      expect(route(m, 'P1').at(-1)).toEqual(P(10, 7))
      expect(route(m, 'P2')).toEqual([P(10, 7), P(10, 11)]) // open far end travels whole (handoff: known behaviour)
      expect(route(m, 'P3')[0]).toEqual(P(10, 7))
      expect(route(m, 'P3').at(-1)).toEqual(P(14, 5)) // far connector fixed
      for (const id of ['P1', 'P2', 'P3']) expect(rect(route(m, id))).toBe(true)
      for (const p of m.pipes) expect(p.a?.id === d.pipes.find((q) => q.id === p.id)!.a?.id && p.b?.id === d.pipes.find((q) => q.id === p.id)!.b?.id).toBe(true)
      expect(m.components).toEqual(d.components)
      expect(parseDrawing(JSON.parse(JSON.stringify(m))).ok).toBe(true)
    })
  }

  it('moving along the segment (nudge in x) changes nothing at the junction', () => {
    const d = doc()
    const m = moveSelected(d, [], [{ pipeId: 'P1', index: 0 }], P(1, 0))
    expect(m.doc.nodes[0].position).toEqual(P(10, 5))
  })

  it('does not mutate its input', () => {
    const d = doc()
    const before = JSON.stringify(d)
    dragSegment(d, { pipeId: 'P1', index: 0 }, 3)
    expect(JSON.stringify(d)).toBe(before)
  })
})
