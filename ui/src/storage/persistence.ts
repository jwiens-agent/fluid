/**
 * `usePersistence` hook: autosave/load behaviour against localStorage key
 * `fluid.drawing.v1` (section 6 of `docs/PLAN.md`).
 *
 * - On start the stored drawing is parsed, validated against the shared
 *   JSON Schema with ajv, and loaded through `loadDocument`.
 * - Unparseable, schema-invalid or other-version data starts an empty
 *   drawing, raises a dismissible notice, and leaves the stored value
 *   untouched until the user edits.
 * - Every document change (not selection) is saved, debounced 500 ms.
 */
import Ajv2020 from 'ajv/dist/2020'
import { useEffect } from 'react'
import { create } from 'zustand'
import schema from '../../../schema/system-description.v1.schema.json'
import type { SystemDescription } from '../model/schemaV1'
import { serialize } from '../model/serialize'
import { useFluidStore } from '../store'

export const STORAGE_KEY = 'fluid.drawing.v1'
export const AUTOSAVE_DEBOUNCE_MS = 500

export const CORRUPTED_MESSAGE =
  'The saved drawing could not be read, so the app started with an empty drawing. The saved data is kept until you make an edit.'

const validate = new Ajv2020({ strict: true, allErrors: true }).compile(schema as object)

/** Notice state, shown by `DrawingMenu`. */
export const useStorageNotice = create<{
  corrupted: boolean
  setCorrupted: (corrupted: boolean) => void
}>((set) => ({ corrupted: false, setCorrupted: (corrupted) => set({ corrupted }) }))

export type LoadResult =
  | { status: 'empty' }
  | { status: 'loaded'; doc: SystemDescription }
  | { status: 'corrupted' }

/** Read and validate the stored drawing. Never writes. */
export function readStoredDrawing(): LoadResult {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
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
  if (!validate(parsed)) return { status: 'corrupted' }
  return { status: 'loaded', doc: parsed as unknown as SystemDescription }
}

function currentJson(): string {
  const { nodes, edges } = useFluidStore.getState()
  return JSON.stringify(serialize(nodes, edges))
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
    if (loaded.status === 'loaded') useFluidStore.getState().loadDocument(loaded.doc)
    else useFluidStore.getState().clearDrawing()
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
      if (s.nodes === prev.nodes && s.edges === prev.edges) return
      const json = currentJson()
      if (json === lastJson) return // selection or calc-only change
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
