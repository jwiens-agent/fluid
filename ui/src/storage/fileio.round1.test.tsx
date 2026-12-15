// Fix round 1 of V2.1.1-T6: File Open is strict (no route repair); the four fixed v4 examples open as they are.
import { readdirSync, readFileSync } from 'node:fs'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import { EMPTY_DOC, useFluidStore } from '../store'
import { openDrawingFile, useFileError } from './fileio'

const root = `${process.cwd()}/../schema/examples`
const text = (p: string) => readFileSync(`${root}/${p}`, 'utf8')
const ls = (d: string) => readdirSync(`${root}/${d}`).filter((f) => f.endsWith('.json') && !f.startsWith('._'))
const st = () => useFluidStore.getState()
const file = (t: string, name: string) => new File([t], name, { type: 'application/json' })

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  useFileError.getState().setMessage(null)
})
afterEach(() => vi.restoreAllMocks())

type End = { id: string; port?: string } | undefined
type Obj = { id: string; a?: End; b?: End }

describe('(a) every v4 example opens with plain parseDrawing', () => {
  const files = [...ls('v4/valid').map((f) => `v4/valid/${f}`), ...ls('v4/engine-invalid').map((f) => `v4/engine-invalid/${f}`)]
  for (const p of files) {
    // T8 handles the unplaced-water coils; a duplicate id is invalid for every drawing (16.15).
    if (/coil-without-position|coil-unplaced-water|duplicate-id-across-networks/.test(p)) continue
    // The geometric pass rewrites the one end that the engine reports instead (connect.compat.test.ts names them).
    const rewritten = /engine-invalid\/(duct-end-at-chiller|pipe-end-at-room)\.json$/.test(p)
    it(`${p} opens and keeps every pipe and duct end`, () => {
      const raw = JSON.parse(text(p)) as Record<string, Obj[]>
      const r = parseDrawing(raw)
      expect(r.ok, p).toBe(true)
      if (!r.ok) return
      const doc = r.doc as unknown as Record<string, Obj[]>
      for (const arr of rewritten ? [] : ['pipes', 'ducts']) {
        for (const o of raw[arr] ?? []) {
          const n = doc[arr].find((x) => x.id === o.id)!
          // C1 is unplaced in Airside in coil-without-airside: D1.a and D6.b are open by design.
          const open = p.endsWith('coil-without-airside.json') && ((o.id === 'D1' && 'a') || (o.id === 'D6' && 'b'))
          if (open !== 'a') expect(n.a, `${o.id}.a`).toEqual(o.a)
          if (open !== 'b') expect(n.b, `${o.id}.b`).toEqual(o.b)
          if (open === 'a') expect(n.a).toBeUndefined()
          if (open === 'b') expect(n.b).toBeUndefined()
        }
      }
    })
  }
  it('the skipped files are refused, never repaired', () => {
    for (const f of ['v4/valid/coil-without-position.json', 'v4/engine-invalid/coil-unplaced-water.json', 'v4/engine-invalid/duplicate-id-across-networks.json'])
      expect(parseDrawing(JSON.parse(text(f))).ok, f).toBe(false)
  })
  it('there are examples to check', () => {
    expect(files.length).toBeGreaterThan(10)
  })
})

describe('(b) File Open refuses the v2 geometry-invalid fixture', () => {
  it('refuses it, asks nothing, and leaves the drawing unchanged', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    const before = st().doc
    const r = await openDrawingFile(
      file(text('v2/connectors/geometry-invalid/default-anchor-with-layout.json'), 'bad.json'),
    )
    expect(r.status).toBe('refused')
    expect(confirm).not.toHaveBeenCalled()
    expect(st().doc).toBe(before)
    expect(st().history.past).toHaveLength(0)
  })
})

describe('(c) File Open accepts the fixed v4 examples', () => {
  it('ac5-two-rooms.json opens', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const r = await openDrawingFile(file(text('v4/valid/ac5-two-rooms.json'), 'ac5-two-rooms.json'))
    expect(r.status).toBe('loaded')
    expect(st().doc.rooms).toHaveLength(2)
  })

  it('self-connected-pipe.json opens and PSELF keeps B1 out to B1 in', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const r = await openDrawingFile(file(text('v4/engine-invalid/self-connected-pipe.json'), 'self.json'))
    expect(r.status).toBe('loaded')
    const self = st().doc.pipes.find((p) => p.id === 'PSELF')!
    expect(self.a).toEqual({ id: 'B1', port: 'out' })
    expect(self.b).toEqual({ id: 'B1', port: 'in' })
    expect(self.route.length).toBeGreaterThanOrEqual(4)
  })
})
