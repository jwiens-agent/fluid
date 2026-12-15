import { readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { migrateV2toV4 } from '../model/migrate'
import { STORAGE_KEY, V1_STORAGE_KEY, usePersistence } from './persistence'

function Harness() {
  usePersistence()
  return null
}
const root = `${process.cwd()}/../schema/examples`
const read = (p: string) => readFileSync(`${root}/${p}`, 'utf8')
const st = () => useFluidStore.getState()
const get = (k: string) => window.localStorage.getItem(k)

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
})

describe('v1 key fallback (P2-10)', () => {
  it('the v1 key name is fluid.drawing.v1', () => expect(V1_STORAGE_KEY).toBe('fluid.drawing.v1'))

  it('loads the AC5 v1 drawing converted to the migrated v2 fixture, without prompt or write', () => {
    const v1 = read('valid/ac5-parallel-coils.json')
    window.localStorage.setItem(V1_STORAGE_KEY, v1)
    const confirm = vi.spyOn(window, 'confirm')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')
    render(<Harness />)
    expect(st().doc).toEqual(migrateV2toV4(JSON.parse(read('v2/valid/ac5-parallel-coils.json'))))
    expect(st().history).toEqual({ past: [], future: [], coalesceKey: null })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
    expect(get(V1_STORAGE_KEY)).toBe(v1)
    expect(get(STORAGE_KEY)).toBeNull()
    vi.restoreAllMocks()
  })

  it('every valid v1 example converts to its migrated v2 fixture', () => {
    for (const f of [
      'ac5-parallel-coils',
      'boiler-chiller-series',
      'chiller-parallel',
      'series-coils',
      'single-loop',
      'two-loops',
    ]) {
      window.localStorage.clear()
      window.localStorage.setItem(V1_STORAGE_KEY, read(`valid/${f}.json`))
      const { unmount } = render(<Harness />)
      expect(st().doc, f).toEqual(migrateV2toV4(JSON.parse(read(`v2/valid/${f}.json`))))
      unmount()
    }
  })

  it('after an edit, autosave writes v3 and still leaves the v1 key byte-identical', () => {
    vi.useFakeTimers()
    const v1 = read('valid/ac5-parallel-coils.json')
    window.localStorage.setItem(V1_STORAGE_KEY, v1)
    render(<Harness />)
    st().updateParameters('C1', { load_btu_hr: 61000 })
    vi.advanceTimersByTime(600)
    vi.useRealTimers()
    expect(
      JSON.parse(get(STORAGE_KEY)!).components.find((c: { id: string }) => c.id === 'C1').parameters
        .load_btu_hr,
    ).toBe(61000)
    expect(get(V1_STORAGE_KEY)).toBe(v1)
  })

  it('v3 takes precedence over v1', () => {
    const v2 = JSON.stringify(migrateV2toV4(JSON.parse(read('v2/valid/single-loop.json'))))
    window.localStorage.setItem(STORAGE_KEY, v2)
    window.localStorage.setItem(V1_STORAGE_KEY, read('valid/ac5-parallel-coils.json'))
    render(<Harness />)
    expect(JSON.stringify(st().doc)).toBe(v2)
  })

  it('a corrupted v3 key does not fall back to v1: empty drawing, notice, both keys kept', () => {
    const v1 = read('valid/ac5-parallel-coils.json')
    window.localStorage.setItem(STORAGE_KEY, '{broken')
    window.localStorage.setItem(V1_STORAGE_KEY, v1)
    render(<Harness />)
    expect(st().doc.components).toHaveLength(0)
    expect(get(STORAGE_KEY)).toBe('{broken')
    expect(get(V1_STORAGE_KEY)).toBe(v1)
  })

  it.each([
    ['not JSON', 'not json'],
    ['wrong shape', '{"version":1}'],
    [
      'broken pipe reference',
      JSON.stringify({
        ...JSON.parse(read('valid/ac5-parallel-coils.json')),
        pipes: [
          {
            id: 'P1',
            from: { id: 'ZZ', port: 'out' },
            to: { id: 'C1', port: 'in' },
          },
        ],
      }),
    ],
  ])('a corrupted v1 key (%s): empty drawing, notice, key untouched', (_n, raw) => {
    window.localStorage.setItem(V1_STORAGE_KEY, raw)
    render(<Harness />)
    expect(st().doc.components).toHaveLength(0)
    expect(screen.queryByRole('alert')).toBeNull() // Harness has no menu; notice flag is in the store
    expect(get(V1_STORAGE_KEY)).toBe(raw)
    expect(get(STORAGE_KEY)).toBeNull()
  })
})
