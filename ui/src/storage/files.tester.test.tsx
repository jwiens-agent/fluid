// Tester cases for P2-T16: every shared example through Open file and the v1 key.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { migrateV2toV4 } from '../model/migrate'
import { EMPTY_DOC, useFluidStore } from '../store'
import { DrawingMenu } from './DrawingMenu'
import { openDrawingFile, useFileError } from './fileio'
import { AUTOSAVE_DEBOUNCE_MS, STORAGE_KEY, V1_STORAGE_KEY, usePersistence } from './persistence'

const ex = `${process.cwd()}/../schema/examples`
const list = (d: string) => readdirSync(`${ex}/${d}`).filter((f) => f.endsWith('.json')).sort()
const read = (p: string) => readFileSync(`${ex}/${p}`, 'utf8')
const v3 = (p: string) => migrateV2toV4(JSON.parse(read(p)))
const st = () => useFluidStore.getState()
const file = (text: string, name: string) => new File([text], name, { type: 'application/json' })

function Harness() {
  usePersistence()
  return <DrawingMenu />
}

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  useFileError.getState().setMessage(null)
})
afterEach(() => vi.restoreAllMocks())

describe('Open file: every v2 invalid example is refused without a prompt', () => {
  it.each(list('v2/invalid'))('%s', async (name) => {
    const keep = v3('v2/valid/ac5-bent.json')
    st().resetDocument(keep)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const r = await openDrawingFile(file(read(`v2/invalid/${name}`), name))
    expect(r.status).toBe('refused')
    expect(confirm).not.toHaveBeenCalled()
    expect(useFileError.getState().message).toContain(name)
    expect(st().doc).toEqual(keep)
    expect(st().history.past).toHaveLength(0)
  })
})

describe('Open file: every v1 example migrates to the (migrated) v2 example', () => {
  const v1 = list('valid').filter((f) => existsSync(`${ex}/v2/valid/${f}`))
  it('has v1/v2 pairs to compare', () => expect(v1.length).toBeGreaterThan(3))
  it.each(v1)('%s', async (name) => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const r = await openDrawingFile(file(read(`valid/${name}`), name))
    expect(r.status).toBe('loaded')
    expect(st().doc).toEqual(v3(`v2/valid/${name}`))
    expect(st().history.past).toHaveLength(1)
  })
})

describe('v1 localStorage key is read-only', () => {
  it('loads converted, then an edit writes v3 and leaves v1 byte-identical', () => {
    vi.useFakeTimers()
    const raw = read('valid/ac5-parallel-coils.json')
    window.localStorage.setItem(V1_STORAGE_KEY, raw)
    render(<Harness />)
    expect(st().doc).toEqual(v3('v2/valid/ac5-parallel-coils.json'))
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()
    act(() => {
      st().setSelection([st().doc.components[0].id])
      st().moveSelection({ x: 1, y: 0 })
    })
    act(() => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 50)
    })
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(st().doc))
    expect(window.localStorage.getItem(V1_STORAGE_KEY)).toBe(raw)
    vi.useRealTimers()
  })
})
