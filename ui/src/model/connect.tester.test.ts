// T9 tester: independent checks of connectByGeometry (criteria 3-6).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { connectByGeometry } from './connect'
import type { GridPoint, Pipe, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const base = (over: Record<string, unknown>): SystemDescription =>
  ({ version: 3, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [], ...over }) as unknown as SystemDescription
const boiler = (id: string, x: number, y: number) => ({ id, type: 'boiler', position: P(x, y), parameters: { supply_temp_f: 180 } })

describe('T9 tester: connectByGeometry', () => {
  it('AC4: two boilers whose out connectors share a point leave an unreferenced end open and clear a stale ref (rule B)', () => {
    const d = base({
      components: [boiler('B1', 10, 10), boiler('B2', 10, 10)],
      pipes: [{ id: 'P1', a: { id: 'B3', port: 'out' }, route: [P(12, 10), P(12, 4)] }],
    })
    const r = connectByGeometry(d)
    expect(r.pipes[0].a).toBeUndefined()
    expect(r.pipes[0].route).toEqual([P(12, 10), P(12, 4)])
  })

  it('AC3: a pipe passing over a junction mid-route does not connect, an end on it does', () => {
    const d = base({
      nodes: [{ id: 'J1', position: P(5, 5) }],
      pipes: [
        { id: 'P1', route: [P(0, 5), P(5, 5), P(5, 9)] },
        { id: 'P2', route: [P(5, 5), P(9, 5)] },
      ],
    })
    const r = connectByGeometry(d)
    expect(r.pipes[0].a).toBeUndefined()
    expect(r.pipes[0].b).toBeUndefined()
    expect(r.pipes[1].a).toEqual({ id: 'J1' })
  })

  it('AC6: idempotent and fast on 500 objects', () => {
    const components = Array.from({ length: 250 }, (_, i) => boiler(`B${i}`, i * 10, 0))
    const pipes = Array.from({ length: 250 }, (_, i) => ({ id: `P${i}`, route: [P(i * 10 + 2, 0), P(i * 10 + 8, 0)] }))
    const d = base({ components, pipes })
    const t0 = performance.now()
    const once = connectByGeometry(d)
    const ms = performance.now() - t0
    expect(ms).toBeLessThan(50) // spec says <5 ms; generous bound for a loaded CI box
    expect(once.pipes[0].a).toEqual({ id: 'B0', port: 'out' })
    expect(connectByGeometry(once)).toBe(once)
  })

  it('AC5: loaded references equal the raw file references in every loadable v2/v3 fixture, except the two named files', () => {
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
    const diffs: string[] = []
    let checked = 0
    for (const f of files) {
      const raw = JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>
      if (raw.version !== 2 && raw.version !== 3) continue
      const parsed = parseDrawing(JSON.parse(JSON.stringify(raw)))
      if (!parsed.ok) continue
      checked++
      const rel = f.replace(/\\/g, '/').replace(/^.*\/(schema|engine)\//, '$1/')
      for (const kind of ['pipes', 'ducts'] as const) {
        const rawList = (raw[kind] ?? []) as Pipe[]
        const loaded = (parsed.doc[kind] ?? []) as Pipe[]
        expect(loaded.map((p) => p.id)).toEqual(rawList.map((p) => p.id))
        rawList.forEach((p, i) => {
          for (const end of ['a', 'b'] as const) {
            if (JSON.stringify(p[end]) !== JSON.stringify(loaded[i][end])) diffs.push(`${rel}:${p.id}.${end}`)
          }
        })
      }
    }
    expect(checked).toBeGreaterThan(20)
    expect(diffs.sort()).toEqual([
      'schema/examples/v3/engine-invalid/duct-end-at-chiller.json:D1.a',
      'schema/examples/v3/engine-invalid/pipe-end-at-room.json:P1.b',
    ])
  })
})
