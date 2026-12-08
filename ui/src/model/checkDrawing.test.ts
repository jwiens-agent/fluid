import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { migrateV2 } from './migrate'
import type { SystemDescription as SystemDescriptionV2 } from './schemaV2'
import type { SystemDescription } from './schema'

const examples = `${process.cwd()}/../schema/examples`
const read = (p: string): unknown => JSON.parse(readFileSync(`${examples}/${p}`, 'utf8'))
const names = (dir: string): string[] =>
  readdirSync(`${examples}/${dir}`).filter((f) => f.endsWith('.json')).sort()
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

function bad(json: unknown): string {
  const r = parseDrawing(json)
  if (!('message' in r)) throw new Error('expected a refusal')
  return r.message
}

/** A small valid v2 drawing: B1 (10,5) → J1 (14,5) → C1 (20,5). */
function small(): SystemDescription {
  return {
    version: 3,
    rooms: [],
    duct_nodes: [],
    ducts: [],
    components: [
      { id: 'B1', type: 'boiler', position: { x: 10, y: 5 }, parameters: { supply_temp_f: 180 } },
      { id: 'C1', type: 'coil', position: { x: 20, y: 5 }, airside: { position: { x: 20, y: 5 } }, parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' } },
    ],
    nodes: [{ id: 'J1', position: { x: 14, y: 5 } }],
    pipes: [
      { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [{ x: 12, y: 5 }, { x: 14, y: 5 }] },
      { id: 'P2', a: { id: 'J1' }, b: { id: 'C1', port: 'in' }, route: [{ x: 14, y: 5 }, { x: 18, y: 5 }] },
    ],
  }
}

describe('parseDrawing: fixtures', () => {
  for (const dir of ['v2/valid', 'v2/engine-invalid']) {
    for (const name of names(dir)) {
      it(`accepts ${dir}/${name} unchanged`, () => {
        const json = read(`${dir}/${name}`)
        const r = parseDrawing(json)
        expect(r.ok).toBe(true)
        if (r.ok) {
          expect(r.migrated).toBe(true)
          const expected = migrateV2(json as SystemDescriptionV2)
          expect(r.doc).toEqual(expected)
          expect(JSON.stringify(r.doc)).toBe(JSON.stringify(expected))
        }
      })
    }
  }

  for (const name of names('v2/invalid')) {
    it(`rejects v2/invalid/${name} with a message`, () => {
      expect(bad(read(`v2/invalid/${name}`)).length).toBeGreaterThan(10)
    })
  }

  for (const name of names('valid')) {
    it(`accepts v1 valid/${name} with migrated: true, equal to v2/valid/${name}`, () => {
      const r = parseDrawing(read(`valid/${name}`))
      expect(r.ok).toBe(true)
      if (r.ok) {
        expect(r.migrated).toBe(true)
        expect(r.doc).toEqual(migrateV2(read(`v2/valid/${name}`) as SystemDescriptionV2))
      }
    })
  }

  it('v1 schema-invalid fixtures are rejected', () => {
    for (const name of names('invalid')) {
      expect(parseDrawing(read(`invalid/${name}`)).ok).toBe(false)
    }
  })

  it('does not mutate its input', () => {
    const json = read('v2/valid/ac5-bent.json')
    const before = JSON.stringify(json)
    parseDrawing(json)
    expect(JSON.stringify(json)).toBe(before)
  })
})

describe('parseDrawing: basic input', () => {
  it('accepts the small drawing', () => {
    const r = parseDrawing(small())
    expect(r.ok).toBe(true)
  })
  it('refuses non-objects', () => {
    for (const x of [null, 5, 'x', [], undefined]) expect(bad(x)).toMatch(/JSON object/)
  })
  it('refuses unknown versions', () => {
    expect(bad({ version: 4 })).toMatch(/Unsupported drawing version 4\. Expected 1, 2 or 3\./)
    expect(bad({})).toMatch(/Unsupported drawing version/)
  })
  it('a schema failure names the place', () => {
    const d = clone(small()) as unknown as { components: { position: { x: number } }[] }
    d.components[0].position.x = 1.5
    expect(bad(d)).toMatch(/\/components\/0\/position\/x/)
  })
})

describe('parseDrawing: refusals name the object', () => {
  it('route not starting at its anchor (G3)', () => {
    const d = small()
    d.pipes[0].route = [{ x: 12, y: 6 }, { x: 14, y: 6 }, { x: 14, y: 5 }]
    expect(bad(d)).toMatch(/Pipe P1's route does not start at its connector B1 out/)
  })
  it('route not ending at its anchor (G3)', () => {
    const d = small()
    d.pipes[1].route = [{ x: 14, y: 5 }, { x: 17, y: 5 }]
    expect(bad(d)).toMatch(/Pipe P2's route does not end at its connector C1 in/)
  })
  it('anchor of a junction end', () => {
    const d = small()
    d.pipes[0].route = [{ x: 12, y: 5 }, { x: 15, y: 5 }]
    expect(bad(d)).toMatch(/Pipe P1's route does not end at its connector J1/)
  })
  it('a diagonal segment (G1)', () => {
    const d = small()
    d.pipes[0].route = [{ x: 12, y: 5 }, { x: 13, y: 6 }, { x: 14, y: 5 }]
    expect(bad(d)).toMatch(/Pipe P1's route has a diagonal segment/)
  })
  it('a duplicate id, across kinds', () => {
    const d = small()
    d.nodes[0].id = 'B1'
    d.pipes[0].b = { id: 'B1', port: 'in' }
    expect(bad(d)).toMatch(/id B1 is used twice \(component B1 and junction B1\)/)
    const e = small()
    e.pipes[1].id = 'P1'
    expect(bad(e)).toMatch(/id P1 is used twice/)
    const f = small()
    f.pipes[1].id = 'J1'
    expect(bad(f)).toMatch(/J1/)
  })
  it('a dangling end id', () => {
    const d = small()
    d.pipes[0].b = { id: 'GHOST' }
    expect(bad(d)).toMatch(/Pipe P1's end b refers to GHOST, which is not in the drawing/)
  })
  it('a port on a junction end', () => {
    const d = small()
    d.pipes[0].b = { id: 'J1', port: 'in' }
    expect(bad(d)).toMatch(/Pipe P1's end b is junction J1, which has no ports/)
  })
  it('a component end without a port', () => {
    const d = small()
    d.pipes[0].a = { id: 'B1' }
    expect(bad(d)).toMatch(/Pipe P1's end a is component B1.*port/)
  })
  it('a pipe whose end is a pipe id is dangling', () => {
    const d = small()
    d.pipes[1].a = { id: 'P1' }
    expect(bad(d)).toMatch(/Pipe P2's end a refers to P1/)
  })
})

describe('parseDrawing: engine-level problems are not refusals', () => {
  it('open ends, shared ports and unconnected ports load', () => {
    const d = small()
    delete d.pipes[1].b
    d.pipes[1].route = [{ x: 14, y: 5 }, { x: 16, y: 5 }]
    expect(parseDrawing(d).ok).toBe(true)
    const e = small()
    e.pipes.push({ id: 'P3', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [{ x: 12, y: 5 }, { x: 14, y: 5 }] })
    expect(parseDrawing(e).ok).toBe(true)
  })
  it('a fully open pipe with any route loads', () => {
    const d = small()
    d.pipes.push({ id: 'P9', route: [{ x: 0, y: 0 }, { x: 0, y: 3 }] })
    expect(parseDrawing(d).ok).toBe(true)
  })
})

describe('parseDrawing: G2 normalization', () => {
  function withRoute(route: { x: number; y: number }[]): SystemDescription {
    const d = small()
    d.pipes.push({ id: 'P9', route })
    return d
  }
  function routeOf(r: ReturnType<typeof parseDrawing>) {
    if ('message' in r) throw new Error(r.message)
    return r.doc.pipes.find((p) => p.id === 'P9')!.route
  }

  it('straight run: the redundant middle point is removed', () => {
    const r = parseDrawing(withRoute([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 3, y: 0 }]))
    expect(routeOf(r)).toEqual([{ x: 0, y: 0 }, { x: 3, y: 0 }])
  })
  it('doubled back: (0,0)→(3,0)→(1,0) becomes (0,0)→(1,0)', () => {
    const r = parseDrawing(withRoute([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 1, y: 0 }]))
    expect(routeOf(r)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }])
  })
  it('collapse to one point: the default detour', () => {
    const r = parseDrawing(withRoute([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 0 }]))
    expect(routeOf(r)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 0, y: 0 }])
  })
  it('a repeated point is a G1 refusal naming the pipe and the point', () => {
    const m = bad(withRoute([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 2, y: 0 }]))
    expect(m).toContain('P9')
    expect(m).toContain('(0, 0)')
    expect(m).toMatch(/non-zero length/)
  })
  it('normalizing keeps a connected end on its anchor (G3 still holds)', () => {
    const d = small()
    d.pipes[0].route = [{ x: 12, y: 5 }, { x: 16, y: 5 }, { x: 14, y: 5 }]
    const r = parseDrawing(d)
    if ('message' in r) throw new Error(r.message)
    expect(r.doc.pipes[0].route).toEqual([{ x: 12, y: 5 }, { x: 14, y: 5 }])
  })
  it('a hand-edited v1 file never ends with a stored -0', () => {
    const r = parseDrawing(read('valid/single-loop.json'))
    expect(r.ok && !JSON.stringify(r.doc).includes('-0')).toBe(true)
  })
})

describe('parseDrawing: v1 problems', () => {
  it('a v1 document with a broken reference is refused', () => {
    const v1 = clone(read('valid/single-loop.json')) as { pipes: { to: { id: string } }[] }
    v1.pipes[0].to.id = 'GHOST'
    expect(bad(v1)).toMatch(/P1.*GHOST/)
  })
  it('a schema-invalid v1 document is refused', () => {
    const v1 = clone(read('valid/single-loop.json')) as { components: { parameters: { supply_temp_f: number } }[] }
    v1.components[0].parameters.supply_temp_f = 999
    expect(bad(v1)).toMatch(/does not match the file format/)
  })
})

describe('parseDrawing: never returns a document that fails the v2 schema', () => {
  const open = (route: { x: number; y: number }[]): SystemDescription => ({
    version: 3, components: [], nodes: [], pipes: [{ id: 'P1', route }], rooms: [], duct_nodes: [], ducts: [],
  })
  it('(a) a v1 junction at px (20000020, 0) is refused, naming J1', () => {
    const v1 = clone(read('valid/single-loop.json')) as { nodes: unknown[] }
    v1.nodes = [{ id: 'J1', position: { x: 20000020, y: 0 } }]
    expect(bad(v1)).toMatch(/Junction J1/)
  })
  it('(b) a v1 component in range whose port anchor is out of range is refused', () => {
    const v1 = clone(read('valid/single-loop.json')) as { components: { position: { x: number; y: number } }[] }
    v1.components[0].position = { x: 19999960, y: 200 }
    const m = bad(v1)
    expect(m).toMatch(/P\d|B1/)
    expect(m).toMatch(/outside the drawing area/)
  })
  it('(c) a detour that leaves the grid range is refused, naming P1', () => {
    const m = bad(open([{ x: 1000000, y: 0 }, { x: 999999, y: 0 }, { x: 1000000, y: 0 }]))
    expect(m).toContain('P1')
    expect(m).toMatch(/outside the drawing area/)
  })
  it('(d) the same shape inside the range is accepted with an in-range detour', () => {
    const r = parseDrawing(open([{ x: 999998, y: 0 }, { x: 999997, y: 0 }, { x: 999998, y: 0 }]))
    expect(r.ok).toBe(true)
  })
  for (const dir of ['v2/valid', 'v2/engine-invalid', 'valid']) {
    for (const name of names(dir)) {
      it(`(e) save→open round trip of ${dir}/${name} is exact`, () => {
        const first = parseDrawing(read(`${dir}/${name}`))
        if ('message' in first) throw new Error(first.message)
        const again = parseDrawing(JSON.parse(JSON.stringify(first.doc)))
        expect(again.ok).toBe(true)
        if (again.ok) {
          expect(again.migrated).toBe(false)
          expect(again.doc).toEqual(first.doc)
        }
      })
    }
  }
})
