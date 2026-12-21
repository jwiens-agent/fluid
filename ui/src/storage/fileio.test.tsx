import { readFileSync, readdirSync } from 'node:fs'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { migrateV2toV4 } from '../model/migrate'
import { EMPTY_DOC, useFluidStore } from '../store'
import { DrawingMenu } from './DrawingMenu'
import {
  SAVE_FILE_NAME,
  drawingFileText,
  openDrawingFile,
  replaceConfirm,
  saveToFile,
  useFileError,
} from './fileio'

const root = `${process.cwd()}/../schema/examples`
const read = (p: string) => readFileSync(`${root}/${p}`, 'utf8')
const v3 = (p: string) => migrateV2toV4(JSON.parse(read(p)))
const st = () => useFluidStore.getState()
const file = (text: string, name = 'drawing.json') =>
  new File([text], name, { type: 'application/json' })

function* positions(doc: unknown): Generator<number> {
  if (typeof doc === 'object' && doc !== null) {
    for (const [k, v] of Object.entries(doc)) {
      if ((k === 'x' || k === 'y') && typeof v === 'number') yield v
      else yield* positions(v)
    }
  }
}

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  useFileError.getState().setMessage(null)
})
afterEach(() => vi.restoreAllMocks())

describe('Save to file', () => {
  it('downloads fluid-drawing.json with pretty JSON and a trailing newline', async () => {
    const doc = v3('v2/valid/ac5-bent.json')
    st().resetDocument(doc)
    let blob: Blob | undefined
    ;(URL as unknown as Record<string, unknown>).createObjectURL = vi.fn((b: Blob) => {
      blob = b
      return 'blob:x'
    })
    ;(URL as unknown as Record<string, unknown>).revokeObjectURL = vi.fn()
    let name = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      name = this.download
    })
    saveToFile()
    expect(name).toBe(SAVE_FILE_NAME)
    expect(SAVE_FILE_NAME).toBe('fluid-drawing.json')
    const text = await new Promise<string>((res) => {
      const fr = new FileReader()
      fr.onload = () => res(String(fr.result))
      fr.readAsText(blob!)
    })
    expect(text).toBe(JSON.stringify(doc, null, 2) + '\n')
    expect(text).toBe(drawingFileText())
    expect(blob!.type).toBe('application/json')
  })

  it('every position in the saved JSON is an integer', () => {
    st().resetDocument(v3('v2/valid/ac5-bent.json'))
    const xs = [...positions(JSON.parse(drawingFileText()))]
    expect(xs.length).toBeGreaterThan(10)
    expect(xs.every(Number.isInteger)).toBe(true)
  })
})

describe('openDrawingFile', () => {
  it('P2-8c: save → open gives the identical JSON, in one undo step', async () => {
    const original = v3('v2/valid/ac5-bent.json')
    st().resetDocument(original)
    const saved = drawingFileText()
    st().resetDocument(EMPTY_DOC)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const r = await openDrawingFile(file(saved, 'fluid-drawing.json'))
    expect(r).toEqual({ status: 'loaded' })
    expect(confirm).toHaveBeenCalledWith(replaceConfirm('fluid-drawing.json'))
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(original))
    expect(drawingFileText()).toBe(saved)
    expect(st().history.past).toHaveLength(1)
    act(() => st().undo())
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(EMPTY_DOC))
    act(() => st().redo())
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(original))
  })

  it('cancel changes nothing', async () => {
    const before = st().doc
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const r = await openDrawingFile(file(read('v2/valid/ac5-bent.json')))
    expect(r).toEqual({ status: 'cancelled' })
    expect(st().doc).toBe(before)
    expect(st().history.past).toHaveLength(0)
  })

  it('refuses text that is not JSON, without asking', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    const before = st().doc
    const r = await openDrawingFile(file('not json {', 'bad.json'))
    expect(r.status).toBe('refused')
    expect(useFileError.getState().message).toMatch(/bad\.json.*not valid JSON/)
    expect(confirm).not.toHaveBeenCalled()
    expect(st().doc).toBe(before)
  })

  it('refuses schema-invalid and geometry-invalid files, without asking', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    const before = st().doc
    const bad = [
      '{"version":2,"components":"x"}',
      '{"hello":1}',
      '[]',
      'null',
      ...readdirSync(`${root}/v2/invalid`).map((f) => read(`v2/invalid/${f}`)),
    ]
    expect(bad.length).toBeGreaterThan(5)
    for (const text of bad) {
      const r = await openDrawingFile(file(text, 'bad.json'))
      expect(r.status).toBe('refused')
      if (r.status === 'refused') expect(r.message.length).toBeGreaterThan(10)
    }
    expect(confirm).not.toHaveBeenCalled()
    expect(st().doc).toBe(before)
    expect(st().history.past).toHaveLength(0)
  })

  it('a v1 file is migrated to v4 grid coordinates', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const r = await openDrawingFile(file(read('valid/ac5-parallel-coils.json'), 'v1.json'))
    expect(r.status).toBe('loaded')
    expect(st().doc).toEqual(v3('v2/valid/ac5-parallel-coils.json'))
    expect(st().doc.version).toBe(4)
  })

  it('a file with open ends loads (engine problems are not refusals)', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const r = await openDrawingFile(file(read('v2/engine-invalid/open-end.json')))
    expect(r.status).toBe('loaded')
  })
})

describe('DrawingMenu file controls', () => {
  it('shows a readable alert for a refused file, which Dismiss clears', async () => {
    const user = userEvent.setup()
    render(<DrawingMenu />)
    expect(screen.getByRole('button', { name: 'Save to file' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open file…' })).toBeInTheDocument()
    await user.upload(screen.getByLabelText('Open drawing file'), file('nope', 'x.json'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('x.json is not a drawing file')
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('opens a valid file through the input after confirmation', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<DrawingMenu />)
    await user.upload(
      screen.getByLabelText('Open drawing file'),
      file(read('v2/valid/ac5-bent.json')),
    )
    await waitFor(() => expect(st().doc.components.length).toBeGreaterThan(0))
  })
})
