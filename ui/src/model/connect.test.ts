// V2.1.1-T9 geometric connections (PLAN 70.3, SPEC R30).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { connectByGeometry } from './connect'
import type { Component, GridPoint, Pipe, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const boiler = (id: string, x: number, y: number): Component => ({ id, type: 'boiler', position: P(x, y), parameters: { supply_temp_f: 180 } })
const coil = (id: string, x: number, y: number): Component => ({
  id,
  type: 'coil',
  position: P(x, y),
  airside: { position: P(x, y + 30) },
  parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' },
})
const doc = (over: Partial<SystemDescription>): SystemDescription => ({
  version: 3,
  components: [],
  nodes: [],
  pipes: [],
  rooms: [],
  duct_nodes: [],
  ducts: [],
  ...over,
} as SystemDescription)
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

// B1 (10,10): out (12,10).  C1 (30,10): in (28,10).
describe('connectByGeometry: pipes', () => {
  it('connects an end that lies on a connector, with its port', () => {
    const d = doc({ components: [boiler('B1', 10, 10), coil('C1', 30, 10)], pipes: [{ id: 'P1', route: [P(12, 10), P(28, 10)] }] })
    const r = connectByGeometry(d)
    expect(r.pipes[0].a).toEqual({ id: 'B1', port: 'out' })
    expect(r.pipes[0].b).toEqual({ id: 'C1', port: 'in' })
    expect(d.pipes[0].a).toBeUndefined() // input untouched
  })

  it('connects an end on a junction, with no port', () => {
    const d = doc({ nodes: [{ id: 'J1', position: P(5, 5) }], pipes: [{ id: 'P1', route: [P(5, 5), P(5, 9)] }] })
    expect(connectByGeometry(d).pipes[0].a).toEqual({ id: 'J1' })
    expect(connectByGeometry(d).pipes[0].b).toBeUndefined()
  })

  it('opens an end whose connector is gone and keeps the route', () => {
    const d = doc({ components: [boiler('B1', 10, 12)], pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, route: [P(12, 10), P(12, 5)] }] })
    const r = connectByGeometry(d)
    expect(r.pipes[0].a).toBeUndefined()
    expect('a' in r.pipes[0]).toBe(false)
    expect(r.pipes[0].route).toEqual(d.pipes[0].route)
  })

  it('a route passing over a connector without ending there does not connect (criterion 3)', () => {
    const d = doc({ components: [boiler('B1', 10, 10)], pipes: [{ id: 'P1', route: [P(12, 5), P(12, 10), P(16, 10)].slice(0, 2).concat([P(12, 14)]) }] })
    const r = connectByGeometry(d)
    expect(r.pipes[0].a).toBeUndefined()
    expect(r.pipes[0].b).toBeUndefined()
    expect(r).toBe(d)
  })

  it('a pipe end landing mid-pipe still makes a junction (criterion 3)', () => {
    // The T-junction operation puts a junction on the mid-pipe point; the pipe end then lies on it.
    const d = doc({ nodes: [{ id: 'J1', position: P(8, 5) }], pipes: [{ id: 'P1', route: [P(0, 5), P(20, 5)] }, { id: 'P2', route: [P(8, 5), P(8, 12)] }] })
    const r = connectByGeometry(d)
    expect(r.pipes[1].a).toEqual({ id: 'J1' })
    expect(r.pipes[0].a).toBeUndefined() // the long pipe's ends are elsewhere
  })

  it('two matching connectors on one grid point leave the end open (criterion 4)', () => {
    // B1 out (12,10) and B2 out (12,10): both at the same point.
    const d = doc({ components: [boiler('B1', 10, 10), boiler('B2', 10, 10)], pipes: [{ id: 'P1', route: [P(12, 10), P(12, 5)] }] })
    expect(connectByGeometry(d).pipes[0].a).toBeUndefined()
    // a connector and a junction on one point are also two matches
    const e = doc({ components: [boiler('B1', 10, 10)], nodes: [{ id: 'J1', position: P(12, 10) }], pipes: [{ id: 'P1', route: [P(12, 10), P(12, 5)] }] })
    expect(connectByGeometry(e).pipes[0].a).toBeUndefined()
  })

  it('an end that stored a reference on an ambiguous point is opened, not kept', () => {
    const d = doc({ components: [boiler('B1', 10, 10), boiler('B2', 10, 10)], pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, route: [P(12, 10), P(12, 5)] }] })
    expect(connectByGeometry(d).pipes[0].a).toBeUndefined()
  })

  it('returns the same reference when nothing changes, and is idempotent', () => {
    const d = doc({ components: [boiler('B1', 10, 10)], pipes: [{ id: 'P1', route: [P(12, 10), P(12, 5)] }] })
    const once = connectByGeometry(d)
    expect(connectByGeometry(once)).toBe(once)
    expect(connectByGeometry(d)).not.toBe(d)
  })

  it('keeps id, name, colour and route of a changed pipe', () => {
    const d = doc({ components: [boiler('B1', 10, 10)], pipes: [{ id: 'P1', name: 'Supply', color: '#0090ff', route: [P(12, 10), P(12, 5)] } as Pipe] })
    const p = connectByGeometry(d).pipes[0]
    expect(p).toMatchObject({ id: 'P1', name: 'Supply', color: '#0090ff', route: d.pipes[0].route })
  })
})

describe('connectByGeometry: ducts', () => {
  const room = { id: 'R1', position: P(50, 40), parameters: { mode: 'cooling', load_btu_hr: 12000, setpoint_f: 75 } }
  const air = (): SystemDescription =>
    doc({
      components: [{ ...coil('C1', 20, 0), parameters: { ...coil('C1', 0, 0).parameters, coil_type: 'air_side' } } as Component],
      rooms: [room] as never,
      ducts: [{ id: 'D1', route: [P(22, 30), P(22, 40), P(48, 40)] }] as never,
    })

  it('connects a duct end to an Air side coil and to a room connector', () => {
    const r = connectByGeometry(air())
    expect(r.ducts[0].a).toEqual({ id: 'C1', port: 'out' })
    expect(r.ducts[0].b).toEqual({ id: 'R1', port: 'in' })
  })

  it('water connectors never connect a duct, and air connectors never a pipe', () => {
    const d = doc({ components: [boiler('B1', 10, 10)], ducts: [{ id: 'D1', route: [P(12, 10), P(12, 4)] }] as never })
    expect(connectByGeometry(d).ducts[0].a).toBeUndefined()
    const e = air()
    e.pipes = [{ id: 'P1', route: [P(22, 30), P(22, 33)] }]
    expect(connectByGeometry(e).pipes[0].a).toBeUndefined()
  })

  it('a duct node connects like a junction', () => {
    const d = doc({ duct_nodes: [{ id: 'N1', position: P(3, 3) }] as never, ducts: [{ id: 'D1', route: [P(3, 3), P(3, 9)] }] as never })
    expect(connectByGeometry(d).ducts[0].a).toEqual({ id: 'N1' })
  })
})

describe('connectByGeometry: speed', () => {
  it('takes under 5 ms on a 500-object drawing', () => {
    const components: Component[] = []
    const pipes: Pipe[] = []
    for (let i = 0; i < 250; i++) {
      components.push(boiler(`B${i}`, i * 6, 10))
      pipes.push({ id: `P${i}`, route: [P(i * 6 + 2, 10), P(i * 6 + 2, 4)] })
    }
    const d = doc({ components, pipes })
    connectByGeometry(d) // warm up
    const t = performance.now()
    const r = connectByGeometry(d)
    expect(performance.now() - t).toBeLessThan(5)
    expect(r.pipes.every((p) => p.a !== undefined)).toBe(true)
  })
})

describe('compatibility (70.3.5, criterion 5)', () => {
  const files: string[] = []
  const walk = (dir: string): void => {
    for (const f of readdirSync(dir)) {
      if (f.startsWith('._')) continue
      const p = `${dir}/${f}`
      if (statSync(p).isDirectory()) walk(p)
      else if (f.endsWith('.json')) files.push(p)
    }
  }
  walk(`${process.cwd()}/../schema/examples`)
  walk(`${process.cwd()}/../engine/tests/golden`)

  it('finds the fixtures', () => expect(files.length).toBeGreaterThan(40))

  it('derives no a/b change in any fixture that loads', () => {
    let loaded = 0
    for (const f of files) {
      const raw = JSON.parse(readFileSync(f, 'utf8')) as { version?: number; pipes?: Pipe[]; ducts?: Pipe[] }
      // engine-invalid fixtures are wrong on purpose (a duct end naming a chiller): the UI would correct them, the engine never sees that.
      if (f.includes('engine-invalid') || (raw.version !== 2 && raw.version !== 3)) continue
      const r = parseDrawing(clone(raw))
      if (!r.ok) continue
      loaded++
      const same = (a: Pipe[] | undefined, b: Pipe[]): void => {
        for (const p of a ?? []) {
          const q = b.find((x) => x.id === p.id)!
          expect([f, p.id, 'a', q.a]).toEqual([f, p.id, 'a', p.a])
          expect([f, p.id, 'b', q.b]).toEqual([f, p.id, 'b', p.b])
        }
      }
      same(raw.pipes, r.doc.pipes)
      same(raw.ducts, r.doc.ducts)
    }
    expect(loaded).toBeGreaterThan(20)
  })
})
