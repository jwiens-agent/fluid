// V2.1.1-T9, AC5 (PLAN 70.3.5, D1 ruling): the geometric pass changes no stored reference in any
// loadable fixture, except the two named cross-network engine-invalid examples.
// The pass inside `parseDrawing` is mocked off here, so the loaded references are the raw
// (migrated) ones; the real pass is then run on them and the two are compared by value.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./connect', () => ({ connectByGeometry: <T,>(doc: T): T => doc }))

import { parseDrawing } from './checkDrawing'
import type { Pipe, SystemDescription } from './schema'

const { connectByGeometry } = await vi.importActual<typeof import('./connect')>('./connect')

const ROOT = `${process.cwd()}/../`
const files: string[] = []
const walk = (dir: string): void => {
  for (const f of readdirSync(dir)) {
    if (f.startsWith('._')) continue
    const p = `${dir}/${f}`
    if (statSync(p).isDirectory()) walk(p)
    else if (f.endsWith('.json')) files.push(p)
  }
}
walk(`${ROOT}schema/examples`)
walk(`${ROOT}engine/tests/golden`)

type End = Pipe['a']
interface Diff {
  file: string
  pipe: string
  end: 'a' | 'b'
  from: End
  to: End
}

describe('compatibility (70.3.5, AC5): the pass off versus on', () => {
  it('differs from the stored references in exactly the named files (v3 and v4 copies of the same two; L87: T4 added the v4 examples)', () => {
    const loaded = { 1: 0, 2: 0, 3: 0 } as Record<number, number>
    const diffs: Diff[] = []
    for (const f of files) {
      const raw = JSON.parse(readFileSync(f, 'utf8')) as { version?: number }
      const r = parseDrawing(raw)
      if (!r.ok) continue
      loaded[raw.version as number] = (loaded[raw.version as number] ?? 0) + 1
      const off: SystemDescription = r.doc
      const on = connectByGeometry(off)
      const rel = f.slice(ROOT.length).replace(/\\/g, '/').replace(/^\.\.\//, '')
      for (const kind of ['pipes', 'ducts'] as const) {
        const before = (off[kind] ?? []) as Pipe[]
        const after = (on[kind] ?? []) as Pipe[]
        expect([rel, kind, after.map((p) => p.id)]).toEqual([rel, kind, before.map((p) => p.id)])
        before.forEach((p, i) => {
          for (const end of ['a', 'b'] as const) {
            if (JSON.stringify(p[end]) !== JSON.stringify(after[i][end])) diffs.push({ file: rel, pipe: p.id, end, from: p[end], to: after[i][end] })
          }
        })
      }
    }
    // lower bounds, so a file cannot be skipped silently (T4 adds v4 examples)
    expect(loaded[1]).toBeGreaterThanOrEqual(6)
    expect(loaded[2]).toBeGreaterThanOrEqual(16)
    expect(loaded[3]).toBeGreaterThanOrEqual(35)
    expect(diffs.sort((x, y) => x.file.localeCompare(y.file))).toEqual([
      { file: 'schema/examples/v3/engine-invalid/duct-end-at-chiller.json', pipe: 'D1', end: 'a', from: { id: 'CH1', port: 'out' }, to: { id: 'C1', port: 'out' } },
      { file: 'schema/examples/v3/engine-invalid/pipe-end-at-room.json', pipe: 'P1', end: 'b', from: { id: 'R1', port: 'in' }, to: { id: 'J1' } },
      { file: 'schema/examples/v4/engine-invalid/duct-end-at-chiller.json', pipe: 'D1', end: 'a', from: { id: 'CH1', port: 'out' }, to: { id: 'C1', port: 'out' } },
      { file: 'schema/examples/v4/engine-invalid/pipe-end-at-room.json', pipe: 'P1', end: 'b', from: { id: 'R1', port: 'in' }, to: { id: 'J1' } },
      // coil-without-airside: C1 is unplaced in Airside, so D1.a and D6.b are open by design (70.1.3).
      { file: 'schema/examples/v4/valid/coil-without-airside.json', pipe: 'D1', end: 'a', from: { id: 'C1', port: 'out' }, to: undefined },
      { file: 'schema/examples/v4/valid/coil-without-airside.json', pipe: 'D6', end: 'b', from: { id: 'C1', port: 'in' }, to: undefined },
      // coil-without-position: C1 is unplaced in Water, so P1.b and P2.a are open by design (L87: it opens since V2.1.1-T8).
      { file: 'schema/examples/v4/valid/coil-without-position.json', pipe: 'P1', end: 'b', from: { id: 'C1', port: 'in' }, to: undefined },
      { file: 'schema/examples/v4/valid/coil-without-position.json', pipe: 'P2', end: 'a', from: { id: 'C1', port: 'out' }, to: undefined },
    ])
  })
})
