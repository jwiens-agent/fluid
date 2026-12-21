// V2.1-T8: storage and files in contract v3 (PLAN 59.5): key fluid.drawing.v3, read order v3,
// v2, v1, write v3 only; Save writes v3; opening v1/v2 files migrates; invalid v3 is refused.
import { readFileSync } from 'node:fs'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Canvas } from '../canvas/Canvas'
import { migrateV2toV4, migrateV3toV4 } from '../model/migrate'
import type { CalculationResult } from '../model/schema'
import type { SystemDescription as V2 } from '../model/schemaV2'
import type { SystemDescription as V3 } from '../model/schemaV3'
import { CalculateButton } from '../results/CalculateButton'
import { EMPTY_DOC, useFluidStore } from '../store'
import { DrawingMenu } from './DrawingMenu'
import { openDrawingFile, drawingFileText, useFileError } from './fileio'
import {
  AUTOSAVE_DEBOUNCE_MS,
  CORRUPTED_MESSAGE,
  STORAGE_KEY,
  V1_STORAGE_KEY,
  V2_STORAGE_KEY,
  usePersistence,
} from './persistence'

const root = `${process.cwd()}/../schema/examples`
const text = (p: string) => readFileSync(`${root}/${p}`, 'utf8')
const json = <T,>(p: string) => JSON.parse(text(p)) as T
/** The v4 migration of a v3 fixture (L87: the files are saved and reloaded as v4). */
const v4 = (p: string) => migrateV3toV4(json<V3>(p))
const st = () => useFluidStore.getState()
const get = (k: string) => window.localStorage.getItem(k)

function Harness() {
  usePersistence()
  return <DrawingMenu />
}

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
  useFileError.getState().setMessage(null)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('keys', () => {
  it('the autosave key is fluid.drawing.v4; v3, v2 and v1 are read-only fallbacks', () => {
    expect(STORAGE_KEY).toBe('fluid.drawing.v4')
    expect(V2_STORAGE_KEY).toBe('fluid.drawing.v2')
    expect(V1_STORAGE_KEY).toBe('fluid.drawing.v1')
  })
})

describe('AC2: a v2 autosave', () => {
  const v2text = text('v2/valid/ac5-parallel-coils.json')

  it('with only the v2 key: loads migrated, writes nothing on load, no notice', () => {
    window.localStorage.setItem(V2_STORAGE_KEY, v2text)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')
    const confirm = vi.spyOn(window, 'confirm')
    render(<Harness />)
    expect(st().doc).toEqual(migrateV2toV4(JSON.parse(v2text) as V2))
    expect(st().doc).toEqual(v4('v3/valid/ac5-parallel-coils.json'))
    expect(st().history).toEqual({ past: [], future: [], coalesceKey: null })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
    expect(get(STORAGE_KEY)).toBeNull()
    expect(get(V2_STORAGE_KEY)).toBe(v2text)
  })

  it('the first edit writes fluid.drawing.v4 and leaves the v2 value byte for byte', () => {
    vi.useFakeTimers()
    window.localStorage.setItem(V2_STORAGE_KEY, v2text)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    render(<Harness />)
    act(() => st().updateParameters('C1', { load_btu_hr: 61000 }))
    act(() => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 100)
    })
    const saved = JSON.parse(get(STORAGE_KEY)!)
    expect(saved.version).toBe(4)
    const c1 = saved.components.find((c: { id: string }) => c.id === 'C1')
    expect(c1.parameters).toEqual({ coil_type: 'direct_load', load_btu_hr: 61000, dt_f: 20 })
    expect(c1.airside).toBeUndefined() // a v2 coil is Direct load: no Airside position (L73, L74)
    expect(saved.rooms).toEqual([])
    expect(get(V2_STORAGE_KEY)).toBe(v2text)
    expect(setItem.mock.calls.every(([k]) => k === STORAGE_KEY)).toBe(true) // only the v3 key is written
  })

  it('with both keys present, v3 wins', () => {
    const v3 = JSON.stringify(v4('v3/valid/water-only.json'))
    window.localStorage.setItem(STORAGE_KEY, v3)
    window.localStorage.setItem(V2_STORAGE_KEY, v2text)
    window.localStorage.setItem(V1_STORAGE_KEY, text('valid/single-loop.json'))
    render(<Harness />)
    expect(JSON.stringify(st().doc)).toBe(v3)
  })

  it('v2 wins over v1', () => {
    window.localStorage.setItem(V2_STORAGE_KEY, text('v2/valid/single-loop.json'))
    window.localStorage.setItem(V1_STORAGE_KEY, text('valid/ac5-parallel-coils.json'))
    render(<Harness />)
    expect(st().doc).toEqual(migrateV2toV4(json<V2>('v2/valid/single-loop.json')))
  })

  it('a corrupt v3 value falls back as today: empty drawing and the notice, nothing overwritten', () => {
    window.localStorage.setItem(STORAGE_KEY, '{not json')
    window.localStorage.setItem(V2_STORAGE_KEY, v2text)
    render(<Harness />)
    expect(st().doc).toEqual(EMPTY_DOC)
    expect(screen.getByRole('alert')).toHaveTextContent(CORRUPTED_MESSAGE)
    expect(get(STORAGE_KEY)).toBe('{not json')
    expect(get(V2_STORAGE_KEY)).toBe(v2text)
  })

  it('a v1 autosave still opens, migrated through v2 to v3, without a write', () => {
    const v1 = text('valid/ac5-parallel-coils.json')
    window.localStorage.setItem(V1_STORAGE_KEY, v1)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    render(<Harness />)
    expect(st().doc).toEqual(v4('v3/valid/ac5-parallel-coils.json'))
    expect(setItem).not.toHaveBeenCalled()
    expect(get(V1_STORAGE_KEY)).toBe(v1)
  })
})

describe('AC3: the Water view is unchanged (AC5 from a v2 autosave)', () => {
  it('calculates with the v3 request and shows today\'s cards', { timeout: 30_000 }, async () => {
    window.localStorage.setItem(V2_STORAGE_KEY, text('v2/valid/ac5-parallel-coils.json'))
    const result = { ...json<CalculationResult>('v2/results/ac5.result.json'), version: 3 as const }
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(result), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(
      <>
        <Harness />
        <CalculateButton />
        <Canvas />
      </>,
    )
    await user.click(screen.getByRole('button', { name: 'Calculate' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Calculated'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual(v4('v3/valid/ac5-parallel-coils.json'))
    const b1 = within(screen.getByTestId('result-B1'))
    expect(b1.getByText('8,151 lb/hr')).toBeInTheDocument()
    expect(b1.getByText('16.77 GPM')).toBeInTheDocument()
    expect(b1.getByText('164.7 → 180.0 F')).toBeInTheDocument()
  })
})

describe('files', () => {
  const file = (t: string, name = 'd.json') => new File([t], name, { type: 'application/json' })

  it('Save to file writes version 4 with coil_type and no airside on a migrated drawing', () => {
    window.localStorage.setItem(V2_STORAGE_KEY, text('v2/valid/ac5-parallel-coils.json'))
    render(<Harness />)
    const saved = JSON.parse(drawingFileText())
    expect(saved.version).toBe(4)
    const coils = saved.components.filter((c: { type: string }) => c.type === 'coil')
    expect(coils.length).toBe(3)
    for (const c of coils) {
      expect(c.parameters.coil_type).toBe('direct_load')
      expect(c.airside).toBeUndefined()
    }
    expect(Object.keys(saved)).toEqual(['version', 'components', 'nodes', 'pipes', 'rooms', 'duct_nodes', 'ducts'])
    expect(drawingFileText().endsWith('}\n')).toBe(true)
  })

  it('opens a v1 file and a v2 file, both as v3; saving gives identical text when reopened', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    expect(await openDrawingFile(file(text('valid/two-loops.json')))).toEqual({ status: 'loaded' })
    const fromV1 = drawingFileText()
    expect(JSON.parse(fromV1).version).toBe(4)
    expect(await openDrawingFile(file(text('v2/valid/two-loops.json')))).toEqual({ status: 'loaded' })
    expect(drawingFileText()).toBe(fromV1)
    const saved = drawingFileText()
    st().resetDocument(EMPTY_DOC)
    expect(await openDrawingFile(file(saved))).toEqual({ status: 'loaded' })
    expect(drawingFileText()).toBe(saved)
  })

  it('opens every v2 and v3 valid example; every v3 valid file saves back to the same document', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    for (const f of ['water-only', 'ac5-parallel-coils']) {
      const r = await openDrawingFile(file(text(`v3/valid/${f}.json`)))
      expect(r, f).toEqual({ status: 'loaded' })
      expect(JSON.parse(drawingFileText()), f).toEqual(v4(`v3/valid/${f}.json`))
    }
  })

  it('refuses an invalid v3 file with the notice, without asking and without changing the drawing', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    const before = st().doc
    for (const f of ['room-load-zero', 'coil-without-airside', 'max-water-gpm-zero', 'missing-rooms', 'duct-null-end']) {
      const r = await openDrawingFile(file(text(`v3/invalid/${f}.json`), `${f}.json`))
      expect(r.status, f).toBe('refused')
      expect(useFileError.getState().message, f).toMatch(new RegExp(`^${f}\\.json was not opened: `))
    }
    expect(confirm).not.toHaveBeenCalled()
    expect(st().doc).toBe(before)
  })

  it('an unsupported version 5 file is refused with the notice', async () => {
    const r = await openDrawingFile(file(JSON.stringify({ version: 5 }), 'future.json'))
    expect(r).toEqual({
      status: 'refused',
      message: 'future.json was not opened: Unsupported drawing version 5. Expected 1, 2, 3 or 4.',
    })
  })
})
