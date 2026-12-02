/**
 * Undo/redo as whole-document snapshots (PLAN E9, 16.9, 16.10). Pure: every
 * function returns a new `History` and never mutates its input. The store
 * owns the current document; history holds the snapshots around it.
 */
import type { SystemDescription } from './schema'

/** Maximum undo steps kept (SPEC asks for at least 100). */
export const HISTORY_LIMIT = 200

export interface History {
  past: SystemDescription[]
  future: SystemDescription[]
  /** Key of the last coalescable commit, or null. */
  coalesceKey: string | null
}

export function emptyHistory(): History {
  return { past: [], future: [], coalesceKey: null }
}

/**
 * Record the change `prev` → `next`.
 * - Same key as `history.coalesceKey`: `past` is kept (the commit merges into
 *   the previous step).
 * - Otherwise `prev` is pushed onto `past`, trimming the oldest beyond
 *   `HISTORY_LIMIT`.
 * In both cases `future` is cleared and `coalesceKey` becomes `key ?? null`.
 * A commit where `next === prev` (same reference) is a no-op.
 */
export function commit(
  history: History,
  prev: SystemDescription,
  next: SystemDescription,
  key?: string | null,
): History {
  if (next === prev) return history
  const k = key ?? null
  if (k !== null && k === history.coalesceKey) {
    return { past: history.past, future: [], coalesceKey: k }
  }
  const past = [...history.past, prev]
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT)
  return { past, future: [], coalesceKey: k }
}

/** Stop coalescing: the next commit starts a new step. */
export function endCoalesce(history: History): History {
  return history.coalesceKey === null ? history : { ...history, coalesceKey: null }
}

export function canUndo(history: History): boolean {
  return history.past.length > 0
}

export function canRedo(history: History): boolean {
  return history.future.length > 0
}

export interface HistoryStep {
  history: History
  /** The document to show now. */
  doc: SystemDescription
}

/** Step back. Returns null when there is nothing to undo. */
export function undo(history: History, current: SystemDescription): HistoryStep | null {
  if (history.past.length === 0) return null
  const doc = history.past[history.past.length - 1]
  return {
    doc,
    history: { past: history.past.slice(0, -1), future: [...history.future, current], coalesceKey: null },
  }
}

/** Step forward. Returns null when there is nothing to redo. */
export function redo(history: History, current: SystemDescription): HistoryStep | null {
  if (history.future.length === 0) return null
  const doc = history.future[history.future.length - 1]
  return {
    doc,
    history: { past: [...history.past, current], future: history.future.slice(0, -1), coalesceKey: null },
  }
}
