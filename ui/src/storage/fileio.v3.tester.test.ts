// Tester (V2.1-T8): real Open-file path over the shipped fixtures, plus a v2 autosave.
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { drawingFileText, openDrawingFile, useFileError } from './fileio'
import { migrateV3toV4 } from '../model/migrate'
import type { SystemDescription as V3 } from '../model/schemaV3'
import { readStoredDrawing } from './persistence'

const root = `${process.cwd()}/../schema/examples`
const text = (p: string) => readFileSync(`${root}/${p}`, 'utf8')
const names = (d: string) => readdirSync(`${root}/${d}`).filter((f) => f.endsWith('.json')).sort()
const st = () => useFluidStore.getState()
const mk = (t: string, n: string) => new File([t], n, { type: 'application/json' })

let confirm: ReturnType<typeof vi.fn>
beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  useFileError.getState().setMessage(null)
  confirm = vi.fn(() => true)
  window.confirm = confirm as unknown as typeof window.confirm
})
afterEach(() => vi.restoreAllMocks())

describe('tester: open v3 valid files and save text (as v4, 70.1.2; L87)', () => {
  for (const f of names('v3/valid')) {
    const t0 = it
    t0(`v3/valid/${f} opens and saves as its v4 migration`, async () => {
      const t = text(`v3/valid/${f}`)
      const r = await openDrawingFile(mk(t, f))
      if (r.status === 'refused') {
        // Known fixture defect: diagonal duct D7 (G1 applies to ducts, PLAN 59.1).
        throw new Error(`REFUSED: ${r.message}`)
      }
      expect(JSON.parse(drawingFileText())).toEqual(migrateV3toV4(JSON.parse(t) as V3))
    }, 30_000)
  }
})

describe('tester: invalid v3 files are refused with the notice, no prompt', () => {
  for (const f of names('v3/invalid')) {
    it(`v3/invalid/${f}`, async () => {
      const before = st().doc
      const r = await openDrawingFile(mk(text(`v3/invalid/${f}`), f))
      expect(r.status).toBe('refused')
      expect(useFileError.getState().message).toMatch(new RegExp(`^${f.replace('.', '\\.')} was not opened: `))
      expect(confirm).not.toHaveBeenCalled()
      expect(st().doc).toBe(before)
    }, 30_000)
  }
  it('version 5 is refused', async () => {
    const r = await openDrawingFile(mk('{"version":5}', 'v5.json'))
    expect(r.status).toBe('refused')
    expect(useFileError.getState().message).toContain('Unsupported drawing version 5. Expected 1, 2, 3 or 4.')
  })
})

describe('tester: v1/v2 files and a v2 autosave migrate to v4', () => {
  for (const f of names('v2/valid')) {
    it(`v2/valid/${f} opens and saves as version 4`, async () => {
      const r = await openDrawingFile(mk(text(`v2/valid/${f}`), f))
      expect(r.status).toBe('loaded')
      const saved = JSON.parse(drawingFileText())
      expect(saved.version).toBe(4)
      expect(saved.rooms).toEqual([])
      expect(saved.ducts).toEqual([])
      expect(saved.duct_nodes).toEqual([])
      for (const c of saved.components.filter((x: { type: string }) => x.type === 'coil')) {
        expect(c.parameters.coil_type).toBe('direct_load')
        expect(c.airside).toBeUndefined() // a v2 coil is Direct load with no Airside position (L73, L74)
      }
    }, 30_000)
  }
  for (const f of names('valid')) {
    it(`v1 valid/${f} opens and saves as version 4`, async () => {
      const r = await openDrawingFile(mk(text(`valid/${f}`), f))
      expect(r.status).toBe('loaded')
      expect(JSON.parse(drawingFileText()).version).toBe(4)
    }, 30_000)
  }
  it('v2 autosave is read migrated, not rewritten, v2 key untouched', () => {
    const v2 = text('v2/valid/ac5-parallel-coils.json')
    window.localStorage.setItem('fluid.drawing.v2', v2)
    const set = vi.spyOn(Storage.prototype, 'setItem')
    const r = readStoredDrawing()
    expect(r.status).toBe('loaded')
    if (r.status === 'loaded') expect(r.doc.version).toBe(4)
    expect(set).not.toHaveBeenCalled()
    expect(window.localStorage.getItem('fluid.drawing.v2')).toBe(v2)
    expect(window.localStorage.getItem('fluid.drawing.v4')).toBeNull()
  })
})
