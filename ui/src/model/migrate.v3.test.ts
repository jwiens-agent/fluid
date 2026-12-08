// V2.1-T8: migration v2 → v3 (PLAN 59.5) and parseDrawing over versions 1, 2 and 3.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { migrateToV3, migrateV1, migrateV2 } from './migrate'
import type { SystemDescription } from './schema'
import type { SystemDescription as V1 } from './schemaV1'
import type { SystemDescription as V2 } from './schemaV2'

const examples = `${process.cwd()}/../schema/examples`
const read = (p: string): unknown => JSON.parse(readFileSync(`${examples}/${p}`, 'utf8'))
const names = (dir: string): string[] =>
  readdirSync(`${examples}/${dir}`).filter((f) => f.endsWith('.json')).sort()
const parse = (j: unknown) => {
  const r = parseDrawing(j)
  if ('message' in r) throw new Error(r.message)
  return r
}

const v2Names = names('v2/valid')
const v2Engine = names('v2/engine-invalid')
const v2Connectors = names('v2/connectors/valid')

describe('migrateV2: the 59.5 rule', () => {
  const sample = (): V2 => ({
    version: 2,
    components: [
      { id: 'B1', type: 'boiler', name: 'Boil', color: '#aa0000', position: { x: 4, y: 5 }, parameters: { supply_temp_f: 180 } },
      {
        id: 'C1',
        type: 'coil',
        name: 'AHU',
        color: '#0090ff',
        connectors: { sides: 'top-bottom', switched: true },
        position: { x: 20, y: 5 },
        parameters: { load_btu_hr: 1000, dt_f: 20, mode: 'cooling' },
      },
    ],
    nodes: [{ id: 'J1', position: { x: 9, y: 9 } }],
    pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, route: [{ x: 6, y: 5 }, { x: 9, y: 5 }] }],
  })

  it('sets version 3 and appends the three empty arrays', () => {
    const out = migrateV2(sample())
    expect(out.version).toBe(3)
    expect(out.rooms).toEqual([])
    expect(out.duct_nodes).toEqual([])
    expect(out.ducts).toEqual([])
    expect(Object.keys(out)).toEqual(['version', 'components', 'nodes', 'pipes', 'rooms', 'duct_nodes', 'ducts'])
  })

  it('every coil gets coil_type direct_load and an airside copy of its position, no air connectors', () => {
    const out = migrateV2(sample())
    const c = out.components[1]
    if (c.type !== 'coil') throw new Error('coil expected')
    expect(c.parameters).toEqual({ coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'cooling' })
    expect(c.airside).toEqual({ position: { x: 20, y: 5 } })
    expect(c.airside.position).not.toBe(c.position) // a copy, not an alias
    expect(c.airside).not.toHaveProperty('connectors')
  })

  it('keeps ids, order, names, colours, water connectors and routes; uses the model key order', () => {
    const v2 = sample()
    const out = migrateV2(v2)
    expect(out.components.map((c) => c.id)).toEqual(['B1', 'C1'])
    expect(out.components[0]).toEqual(v2.components[0])
    const c = out.components[1]
    expect(c.name).toBe('AHU')
    expect(c.color).toBe('#0090ff')
    expect(c.connectors).toEqual({ sides: 'top-bottom', switched: true })
    expect(Object.keys(c)).toEqual(['id', 'type', 'name', 'color', 'connectors', 'position', 'airside', 'parameters'])
    expect(out.nodes).toEqual(v2.nodes)
    expect(out.pipes).toEqual(v2.pipes)
  })

  it('does not mutate its input', () => {
    const v2 = sample()
    const before = structuredClone(v2)
    migrateV2(v2)
    expect(v2).toEqual(before)
  })

  it('never writes max_water_gpm (the default is not stored)', () => {
    expect(JSON.stringify(migrateV2(sample()))).not.toContain('max_water_gpm')
  })
})

describe('migrateToV3', () => {
  it('returns a v3 document unchanged: the same reference', () => {
    const doc = parse(read('v3/valid/water-only.json')).doc
    expect(migrateToV3(doc)).toBe(doc)
  })

  it('migrates v2 and v1 (through v2)', () => {
    const v2 = read('v2/valid/ac5-parallel-coils.json') as V2
    expect(migrateToV3(v2)).toEqual(migrateV2(v2))
    const v1 = read('valid/ac5-parallel-coils.json') as V1
    expect(migrateToV3(v1)).toEqual(migrateV2(migrateV1(v1)))
    expect(migrateToV3(v1)).toEqual(migrateV2(v2))
  })

  it('is idempotent: migrating the result again changes nothing', () => {
    const once = migrateToV3(read('v2/valid/two-loops.json') as V2)
    expect(migrateToV3(once)).toBe(once)
  })
})

describe('migrateV2 on every v2 fixture (deep-equal to the v3 rule)', () => {
  const dirs: [string, string[]][] = [
    ['v2/valid', v2Names],
    ['v2/engine-invalid', v2Engine],
    ['v2/connectors/valid', v2Connectors],
  ]
  for (const [dir, files] of dirs) {
    for (const f of files) {
      it(`${dir}/${f}`, () => {
        const v2 = read(`${dir}/${f}`) as V2
        const v3 = migrateV2(v2)
        // Every v2 field survives, bit for bit.
        const strip = (d: SystemDescription) => ({
          ...d,
          version: 2,
          rooms: undefined,
          duct_nodes: undefined,
          ducts: undefined,
          components: d.components.map((c) => {
            if (c.type !== 'coil') return c
            const { airside: _a, parameters, ...rest } = c
            void _a
            const { coil_type: _t, ...p } = parameters as unknown as Record<string, unknown>
            void _t
            return { ...rest, parameters: p }
          }),
        })
        expect(JSON.parse(JSON.stringify(strip(v3)))).toEqual(v2)
        // And the loader gives the same document and says it migrated.
        const loaded = parse(v2)
        expect(loaded.migrated).toBe(true)
        expect(loaded.doc).toEqual(v3)
      })
    }
  }

  it('the AC5 drawing migrates to the v3 AC5 fixture', () => {
    expect(migrateV2(read('v2/valid/ac5-parallel-coils.json') as V2)).toEqual(
      read('v3/valid/ac5-parallel-coils.json'),
    )
  })

  it('a migrated file saved and reopened is identical', () => {
    for (const f of v2Names) {
      const first = parse(read(`v2/valid/${f}`))
      const saved = JSON.stringify(first.doc, null, 2) + '\n'
      const again = parse(JSON.parse(saved))
      expect(again.doc, f).toEqual(first.doc)
      expect(again.migrated, f).toBe(false)
      expect(JSON.stringify(again.doc, null, 2) + '\n', f).toBe(saved)
    }
  })

  it('v1 files migrate through v2 to the same v3 document', () => {
    for (const f of names('valid')) {
      const loaded = parse(read(`valid/${f}`))
      expect(loaded.migrated, f).toBe(true)
      expect(loaded.doc, f).toEqual(migrateV2(read(`v2/valid/${f}`) as V2))
    }
  })
})

/**
 * KNOWN FIXTURE GAP (flagged on the card): the Air side fixtures
 * `rc-s*.json` and some engine-invalid ones carry a duct (D7) whose route is
 * one diagonal segment. PLAN 59.1 gives ducts the pipe invariants G1–G3, so
 * the UI refuses it (a pipe or duct is always orthogonal). The engine ignores
 * geometry. `orthogonal()` bends such a route with one corner so the rest of
 * the file can still be checked; the refusal itself is asserted separately.
 */
function orthogonal(json: unknown): unknown {
  const doc = structuredClone(json) as SystemDescription
  for (const list of [doc.pipes, doc.ducts]) {
    for (const p of list) {
      const out = [p.route[0]]
      for (const q of p.route.slice(1)) {
        const prev = out[out.length - 1]
        if (prev.x !== q.x && prev.y !== q.y) out.push({ x: q.x, y: prev.y })
        out.push(q)
      }
      p.route = out
    }
  }
  return doc
}

const G1 = /^Duct D7's route has a diagonal segment/

describe('parseDrawing on v3 files', () => {
  const valid = names('v3/valid')
  it('there are v3 valid examples', () => expect(valid.length).toBeGreaterThanOrEqual(4))

  for (const f of valid) {
    it(`round-trips v3/valid/${f}: loads, not migrated, content unchanged`, () => {
      const raw = read(`v3/valid/${f}`)
      const direct = parseDrawing(raw)
      const json = direct.ok ? raw : orthogonal(raw)
      if ('message' in direct) expect(direct.message).toMatch(G1) // the known fixture gap, nothing else
      const r = parse(json)
      expect(r.migrated).toBe(false)
      expect(r.doc).toEqual(json)
      // Save text reopens to the same document.
      const saved = JSON.stringify(r.doc, null, 2) + '\n'
      expect(parse(JSON.parse(saved)).doc).toEqual(r.doc)
    })
  }

  for (const f of names('v3/invalid')) {
    it(`refuses v3/invalid/${f} with a message`, () => {
      const r = parseDrawing(read(`v3/invalid/${f}`))
      expect(r.ok, f).toBe(false)
      if ('message' in r) expect(r.message.length).toBeGreaterThan(0)
    })
  }

  for (const f of names('v3/engine-invalid')) {
    it(`v3/engine-invalid/${f}: the UI loads it (the engine reports it), or refuses a duplicate id`, () => {
      const raw = read(`v3/engine-invalid/${f}`)
      const direct = parseDrawing(raw)
      if (f === 'duplicate-id-across-networks.json') {
        expect(direct.ok).toBe(false)
        if ('message' in direct) expect(direct.message).toMatch(/used twice/)
        return
      }
      if ('message' in direct) expect(direct.message).toMatch(G1) // the known fixture gap
      expect(parseDrawing(direct.ok ? raw : orthogonal(raw)).ok, f).toBe(true)
    })
  }

  it('an unsupported version 4 is refused', () => {
    const r = parseDrawing({ version: 4 })
    expect(r).toEqual({ ok: false, message: 'Unsupported drawing version 4. Expected 1, 2 or 3.' })
  })

  it('a diagonal duct is refused like a diagonal pipe (G1 applies to ducts)', () => {
    const bad = orthogonal(read('v3/valid/rc-s.json')) as SystemDescription
    bad.ducts[0].route = [bad.ducts[0].route[0], { x: bad.ducts[0].route[0].x + 3, y: bad.ducts[0].route[0].y + 3 }]
    const r = parseDrawing(bad)
    expect(r.ok).toBe(false)
    if ('message' in r) expect(r.message).toMatch(/^Duct D\d+'s route has a diagonal segment/)
  })
})

describe('Air side coil max_water_gpm (L14, 57.2)', () => {
  const air = (extra: Record<string, unknown>): unknown => {
    const doc = structuredClone(orthogonal(read('v3/valid/rc-s.json'))) as SystemDescription
    const c = doc.components.find((x) => x.type === 'coil')!
    Object.assign(c.parameters as unknown as Record<string, unknown>, extra)
    return doc
  }
  const without = (): unknown => {
    const doc = structuredClone(orthogonal(read('v3/valid/rc-s.json'))) as SystemDescription
    const c = doc.components.find((x) => x.type === 'coil')!
    delete (c.parameters as unknown as Record<string, unknown>).max_water_gpm
    return doc
  }

  it('accepts an Air side coil with and without max_water_gpm', () => {
    expect(parseDrawing(without()).ok).toBe(true)
    expect(parseDrawing(air({ max_water_gpm: 15 })).ok).toBe(true)
  })

  it('refuses 0, a negative number and null', () => {
    for (const v of [0, -1, null]) expect(parseDrawing(air({ max_water_gpm: v })).ok, String(v)).toBe(false)
  })

  it('a coil without max_water_gpm opens and saves without one', () => {
    const r = parse(without())
    expect(JSON.stringify(r.doc)).not.toContain('max_water_gpm')
    expect(JSON.stringify(parse(JSON.parse(JSON.stringify(r.doc))).doc)).not.toContain('max_water_gpm')
  })

  it('a coil with max_water_gpm keeps it exactly', () => {
    const r = parse(air({ max_water_gpm: 15 }))
    const c = r.doc.components.find((x) => x.type === 'coil')!
    expect((c.parameters as { max_water_gpm?: number }).max_water_gpm).toBe(15)
  })
})
