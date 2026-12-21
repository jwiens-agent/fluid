// V2.1.1-T6, acceptance criterion 4: a saved file has "version": 4, validates against the v4 schema and
// reopens identically; an autosaved v3 drawing reopens as v4.
import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import Ajv2020 from 'ajv/dist/2020'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import { migrateV3toV4 } from '../model/migrate'
import type { SystemDescription as V3 } from '../model/schemaV3'
import { EMPTY_DOC, useFluidStore } from '../store'
import { drawingFileText, openDrawingFile } from './fileio'
import { STORAGE_KEY, usePersistence } from './persistence'

const root = `${process.cwd()}/../schema`
const read = (p: string): string => readFileSync(`${root}/${p}`, 'utf8')
const validateV4 = new Ajv2020({ strict: true, strictTypes: false, strictRequired: false, allErrors: true }).compile(
  JSON.parse(read('system-description.v4.schema.json')) as object,
)
const st = () => useFluidStore.getState()

function Harness() {
  usePersistence()
  return null
}

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  vi.restoreAllMocks()
})

describe('a saved file', () => {
  it('has version 4, validates against the v4 schema and reopens identically', async () => {
    const r = parseDrawing(JSON.parse(read('examples/v3/valid/rc-n.json')))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    st().resetDocument(r.doc)
    const saved = drawingFileText()
    const parsed = JSON.parse(saved)
    expect(parsed.version).toBe(4)
    expect(validateV4(parsed), JSON.stringify(validateV4.errors)).toBe(true)
    expect(saved).not.toContain('"mode"')

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    st().resetDocument(EMPTY_DOC)
    const out = await openDrawingFile(new File([saved], 'x.json'))
    expect(out.status).toBe('loaded')
    expect(st().doc).toEqual(r.doc)
    expect(drawingFileText()).toBe(saved)
  })
})

describe('an autosaved v3 drawing', () => {
  it('reopens as v4, without writing anything on load', () => {
    const v3text = read('examples/v3/valid/rc-n.json')
    window.localStorage.setItem('fluid.drawing.v3', v3text)
    render(<Harness />)
    expect(st().doc.version).toBe(4)
    expect(st().doc).toEqual(migrateV3toV4(JSON.parse(v3text) as V3))
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(window.localStorage.getItem('fluid.drawing.v3')).toBe(v3text)
  })
})
