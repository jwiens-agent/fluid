/**
 * `usePersistence` hook: autosave/load behaviour against localStorage key
 * `fluid.drawing.v4` (PLAN 16.15, P2-T9, 59.5, V2.1-T8, V2.1.1-T6).
 *
 * - On start the stored drawing goes through `parseDrawing` (schema, ids,
 *   geometry; a v1 or v2 document is migrated to v4) and is installed with
 *   `resetDocument`, which empties the history. Loading never writes.
 * - Unreadable or invalid data starts an empty drawing, raises a dismissible
 *   notice, and leaves the stored value untouched until the user edits.
 * - Every document change (not selection) is saved as `JSON.stringify(doc)`,
 *   debounced 500 ms, and flushed on `pagehide`.
 *
 * Read order: `fluid.drawing.v4`, then `fluid.drawing.v3`, then `fluid.drawing.v2`, then `fluid.drawing.v1`.
 * A value found under an older key is migrated by `parseDrawing` with no
 * prompt, and the first edit writes `fluid.drawing.v4`. Only the v4 key is
 * ever written: the v3, v2 and v1 keys are never written or deleted, so an older
 * build keeps its own drawing. A corrupt v4 value is not skipped over: it
 * starts an empty drawing and shows the notice, as before.
 * File open/save lives in `fileio.ts` (P2-T16).
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { parseDrawing } from '../model/checkDrawing'
import type { SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'

export const STORAGE_KEY = 'fluid.drawing.v4'
/** Read only, never written or deleted (V2.1.1-T6). */
export const V3_STORAGE_KEY = 'fluid.drawing.v3'
/** Read only, never written or deleted (PLAN 59.5). */
export const V2_STORAGE_KEY = 'fluid.drawing.v2'
/** Read only, never written or deleted (PLAN E6). */
export const V1_STORAGE_KEY = 'fluid.drawing.v1'
export const AUTOSAVE_DEBOUNCE_MS = 500

export const CORRUPTED_MESSAGE =
  'The saved drawing could not be read, so the app started with an empty drawing. The saved data is kept until you make an edit.'

/** Notice state, shown by `DrawingMenu`. */
export const useStorageNotice = create<{
  corrupted: boolean
  setCorrupted: (corrupted: boolean) => void
}>((set) => ({
  corrupted: false,
  setCorrupted: (corrupted) => set({ corrupted }),
}))

export type LoadResult =
  { status: 'empty' } | { status: 'loaded'; doc: SystemDescription } | { status: 'corrupted' }

/** Read and validate the stored drawing. Never writes. */
export function readStoredDrawing(): LoadResult {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === null) raw = window.localStorage.getItem(V3_STORAGE_KEY)
    if (raw === null) raw = window.localStorage.getItem(V2_STORAGE_KEY)
    if (raw === null) raw = window.localStorage.getItem(V1_STORAGE_KEY)
  } catch {
    return { status: 'empty' } // storage unavailable: nothing to load
  }
  if (raw === null) return { status: 'empty' }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 'corrupted' }
  }
  const r = parseDrawing(parsed)
  return r.ok ? { status: 'loaded', doc: r.doc } : { status: 'corrupted' }
}

function currentJson(): string {
  return JSON.stringify(useFluidStore.getState().doc)
}

/** Write the current drawing now. Returns false if the write failed. */
export function saveNow(json: string = currentJson()): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, json)
    return true
  } catch {
    return false // quota or privacy mode: autosave is best effort
  }
}

let cancelPending: () => void = () => {}

/** Drop any scheduled autosave (used by "New drawing", which saves at once). */
export function cancelPendingSave(): void {
  cancelPending()
}

export function usePersistence(): void {
  useEffect(() => {
    const loaded = readStoredDrawing()
    useFluidStore.getState().resetDocument(loaded.status === 'loaded' ? loaded.doc : EMPTY_DOC)
    useStorageNotice.getState().setCorrupted(loaded.status === 'corrupted')

    let lastJson = currentJson()
    let timer: ReturnType<typeof setTimeout> | null = null

    const flush = () => {
      if (timer === null) return
      clearTimeout(timer)
      timer = null
      saveNow()
    }
    cancelPending = () => {
      if (timer !== null) clearTimeout(timer)
      timer = null
      lastJson = currentJson()
    }

    const unsubscribe = useFluidStore.subscribe((s, prev) => {
      if (s.doc === prev.doc) return
      const json = JSON.stringify(s.doc)
      if (json === lastJson) return // nothing new to save
      lastJson = json
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        saveNow(json)
      }, AUTOSAVE_DEBOUNCE_MS)
    })

    // A reload inside the debounce window must not lose the last edit.
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      unsubscribe()
      flush()
      cancelPending = () => {}
    }
  }, [])
}
