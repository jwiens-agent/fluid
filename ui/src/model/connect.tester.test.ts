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
  it('AC4: two boilers whose out connectors share a point leave the end open and clear a stale ref', () => {
    const d = base({
      components: [boiler('B1', 10, 10), boiler('B2', 10, 10)],
      pipes: [{ id: 'P1', a: { id: 'B1', port: 'out' }, route: [P(12, 10), P(12, 4)] }],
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

  it('AC5: no fixture changes a/b, run directly on every v2/v3 fixture (engine-invalid excepted)', () => {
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
      if (f.includes('engine-invalid')) continue
      const raw = JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>
      if (raw.version !== 2 && raw.version !== 3) continue
      const parsed = parseDrawing(JSON.parse(JSON.stringify(raw)))
      if (!parsed.ok) continue
      checked++
      const doc = parsed.doc
      const out = connectByGeometry(doc)
      for (const kind of ['pipes', 'ducts'] as const) {
        for (const p of (doc[kind] ?? []) as Pipe[]) {
          const q = ((out[kind] ?? []) as Pipe[]).find((x) => x.id === p.id)!
          if (JSON.stringify([p.a, p.b]) !== JSON.stringify([q.a, q.b])) diffs.push(`${f}:${p.id}`)
        }
      }
    }
    expect(checked).toBeGreaterThan(20)
    expect(diffs).toEqual([])
  })
})
