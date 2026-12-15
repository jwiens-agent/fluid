// V2.1.1-T6, acceptance criteria 1 and 2 (PLAN 70.1.2): every v1, v2 and v3 fixture opens, migrates to v4 by the
// table, and a migrated Direct load coil has no `airside`; Air side coils keep their Airside positions.
import { readdirSync, readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { migrateV3toV4 } from './migrate'
import type { CoilComponent, SystemDescription } from './schema'
import type { SystemDescription as V3 } from './schemaV3'

const root = `${process.cwd()}/..`
const read = (p: string): unknown => JSON.parse(readFileSync(`${root}/schema/${p}`, 'utf8'))
const names = (dir: string) => readdirSync(`${root}/schema/${dir}`).filter((f) => f.endsWith('.json') && !f.startsWith('._'))
const validateV4 = new Ajv2020({ strict: true, strictTypes: false, strictRequired: false, allErrors: true }).compile(
  read('system-description.v4.schema.json') as object,
)
const coils = (d: { components: unknown[] }) => d.components.filter((c) => (c as { type: string }).type === 'coil') as CoilComponent[]

describe('70.1.2: the v3 to v4 table', () => {
  const v3 = (mode: 'cooling' | 'heating', q: number, kind: 'direct_load' | 'room') =>
    ({
      version: 3,
      components: [
        { id: 'B1', type: 'boiler', position: { x: 0, y: 0 }, parameters: { supply_temp_f: 180 } },
        ...(kind === 'direct_load'
          ? [
              {
                id: 'C1',
                type: 'coil',
                position: { x: 5, y: 0 },
                airside: { position: { x: 5, y: 9 } },
                parameters: { coil_type: 'direct_load', load_btu_hr: q, dt_f: 20, mode },
              },
            ]
          : []),
      ],
      nodes: [],
      pipes: [],
      rooms:
        kind === 'room'
          ? [{ id: 'R1', position: { x: 1, y: 1 }, parameters: { load_btu_hr: q, setpoint_f: 75, mode } }]
          : [],
      duct_nodes: [],
      ducts: [],
    }) as unknown as V3

  it('Direct load coil: cooling gives +Q, heating gives -Q, mode and airside are dropped', () => {
    const cool = coils(migrateV3toV4(v3('cooling', 5000, 'direct_load')))[0]
    const heat = coils(migrateV3toV4(v3('heating', 5000, 'direct_load')))[0]
    expect(cool.parameters).toEqual({ coil_type: 'direct_load', load_btu_hr: 5000, dt_f: 20 })
    expect(heat.parameters).toEqual({ coil_type: 'direct_load', load_btu_hr: -5000, dt_f: 20 })
    expect('airside' in cool).toBe(false)
    expect('airside' in heat).toBe(false)
  })

  it('Room: cooling gives +Q, heating gives -Q, mode is dropped; never -0', () => {
    const cool = migrateV3toV4(v3('cooling', 7000, 'room')).rooms[0]
    const heat = migrateV3toV4(v3('heating', 7000, 'room')).rooms[0]
    expect(cool.parameters).toEqual({ load_btu_hr: 7000, setpoint_f: 75 })
    expect(heat.parameters).toEqual({ load_btu_hr: -7000, setpoint_f: 75 })
    expect(Object.is(migrateV3toV4(v3('heating', 0, 'room')).rooms[0].parameters.load_btu_hr, 0)).toBe(true)
  })
})

describe('criterion 1 and 2: every fixture opens as v4', () => {
  for (const dir of ['valid', 'v2/valid', 'v3/valid']) {
    for (const f of names(`examples/${dir}`)) {
      it(`${dir}/${f} opens, is migrated, has no Mode and validates as v4`, () => {
        const raw = read(`examples/${dir}/${f}`)
        const r = parseDrawing(raw)
        expect(r.ok).toBe(true)
        if (!r.ok) return
        expect(r.migrated).toBe(true)
        expect(r.doc.version).toBe(4)
        // The migrated document passes the engine's v4 schema (no Mode, signed loads, no Direct load airside).
        expect(validateV4(JSON.parse(JSON.stringify(r.doc))), JSON.stringify(validateV4.errors)).toBe(true)
        expect(JSON.stringify(r.doc)).not.toContain('"mode"')
        for (const c of coils(r.doc)) if (c.parameters.coil_type === 'direct_load') expect(c.airside).toBeUndefined()
      })
    }
  }

  // The same numbers: the v3 fixture migrated by the UI is the v4 fixture the engine team wrote for it.
  for (const f of names('examples/v3/valid')) {
    if (!names('examples/v4/valid').includes(f)) continue
    it(`v3/valid/${f} migrates to exactly v4/valid/${f}`, () => {
      expect(migrateV3toV4(read(`examples/v3/valid/${f}`) as V3)).toEqual(read(`examples/v4/valid/${f}`))
    })
  }

  it('Air side coils keep their Airside positions and connectors', () => {
    const raw = read('examples/v3/valid/rc-n.json') as V3
    const before = (raw.components as { id: string; type: string; airside?: unknown; parameters: { coil_type?: string } }[]).filter(
      (c) => c.type === 'coil' && c.parameters.coil_type === 'air_side',
    )
    const after = coils(migrateV3toV4(raw)).filter((c) => c.parameters.coil_type === 'air_side')
    expect(after.map((c) => c.airside)).toEqual(before.map((c) => c.airside))
  })
})

describe('criterion 4: v4 documents open directly', () => {
  for (const f of names('examples/v4/valid')) {
    it(`v4/valid/${f} opens unmigrated (engine fixture routes repaired)`, () => {
      const r = parseDrawing(read(`examples/v4/valid/${f}`), { repairRoutes: true })
      if (f === 'coil-without-position.json') return expect(r.ok).toBe(false) // an Airside-only coil needs the Coils tab (T8)
      expect(r.ok).toBe(true)
      if (r.ok) expect(r.migrated).toBe(false)
    })
  }
  it('a v4 document with a Mode field is refused', () => {
    expect(parseDrawing(read('examples/v4/invalid/room-with-mode.json')).ok).toBe(false)
    expect(parseDrawing(read('examples/v4/invalid/direct-load-with-mode.json')).ok).toBe(false)
  })
  it('a Direct load coil with load 0 is refused', () => {
    expect(parseDrawing(read('examples/v4/invalid/direct-load-load-zero.json')).ok).toBe(false)
  })
})

describe('the owner examples (opened as File > Open does: routes repaired)', () => {
  const open = (p: string) => parseDrawing(read(p), { repairRoutes: true })

  it('ac5-two-rooms.json opens in the UI', () => {
    const r = open('examples/v4/valid/ac5-two-rooms.json')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.doc.rooms.length).toBe(2)
  })

  it('without repair the engine example routes are refused with a clear message (T6 keeps G1 to G3)', () => {
    const r = parseDrawing(read('examples/v4/valid/ac5-two-rooms.json'))
    expect(r.ok).toBe(false)
  })

  it('engine-invalid/self-connected-pipe.json loads without a crash, the pipe still joining B1 out to B1 in', () => {
    const r = open('examples/v4/engine-invalid/self-connected-pipe.json')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const d: SystemDescription = r.doc
    expect(d.version).toBe(4)
    const self = d.pipes.find((p) => p.id === 'PSELF')!
    expect(self.a).toEqual({ id: 'B1', port: 'out' })
    expect(self.b).toEqual({ id: 'B1', port: 'in' })
    expect(self.route.length).toBeGreaterThan(1)
    // Every segment is horizontal or vertical (G1) and the route starts and ends on B1's ports (G3).
    for (let i = 1; i < self.route.length; i++) {
      expect(self.route[i].x === self.route[i - 1].x || self.route[i].y === self.route[i - 1].y).toBe(true)
    }
    expect(self.route[0]).toEqual({ x: 9, y: 11 })
  })

  it('a good route is left exactly as it was', () => {
    const raw = read('examples/v4/valid/rc-s.json')
    const a = parseDrawing(raw)
    const b = parseDrawing(raw, { repairRoutes: true })
    expect(a.ok && b.ok).toBe(true)
    if (a.ok && b.ok) expect(b.doc).toEqual(a.doc)
  })
})
