/**
 * The lens context for the editing functions in `model/` (PLAN 60.1, L22).
 *
 * Those functions work on a view document and gate every edit with the
 * R-VALID check (the result must survive a save and re-open). A view document
 * of the Airside view is not a document `parseDrawing` accepts (rooms are
 * components there), and its ids are only the Airside ones. While the store
 * runs an edit it wraps the call in `withLens`, and the three helpers below
 * then look through the lens at the full document:
 *
 *  - `reopens(next)`  the R-VALID gate, on the full document the edit gives;
 *  - `takenIds(doc)`  every id in the whole document plus those of `doc`;
 *  - `idKind(kind)`   the Airside prefixes (`DJ`, `D`) for junctions and pipes.
 *
 * Outside `withLens` they behave exactly as the code they replaced.
 */
import { parseDrawing } from './checkDrawing'
import { connectByGeometry } from './connect'
import type { IdKind } from './ids'
import type { SystemDescription } from './schema'
import { applyViewDoc, viewDoc, type View, type ViewDoc } from './views'

interface Active {
  full: SystemDescription
  view: View
}

let active: Active | null = null

/** Run `fn` with the lens on `full` seen through `view`. Not re-entrant across views. */
export function withLens<T>(full: SystemDescription, view: View, fn: () => T): T {
  const prev = active
  active = { full, view }
  try {
    return fn()
  } finally {
    active = prev
  }
}

/** Ids of every object of a document, all six arrays. */
export function everyId(doc: Partial<SystemDescription>): string[] {
  return [
    ...(doc.components ?? []).map((c) => c.id),
    ...(doc.nodes ?? []).map((n) => n.id),
    ...(doc.pipes ?? []).map((p) => p.id),
    ...(doc.rooms ?? []).map((r) => r.id),
    ...(doc.duct_nodes ?? []).map((n) => n.id),
    ...(doc.ducts ?? []).map((d) => d.id),
  ]
}

/** R-VALID: true when `next` (a view document or a full one) still passes `parseDrawing` after a JSON round trip. */
export function reopens(next: object): boolean {
  const full = active ? applyViewDoc(active.full, active.view, next as ViewDoc) : next
  return parseDrawing(JSON.parse(JSON.stringify(full))).ok
}

/**
 * The geometric pass (70.3) on an edited view document: the same document with
 * every pipe or duct end's `a`/`b` derived from geometry. Looks through the
 * lens at the full document, so the result is a view document of the same view.
 * The same reference when nothing changes.
 */
export function settle<T extends object>(next: T): T {
  if (!active) return connectByGeometry(next as unknown as SystemDescription) as unknown as T
  const full = applyViewDoc(active.full, active.view, next as unknown as ViewDoc)
  const derived = connectByGeometry(full)
  if (derived === full) return next
  return viewDoc(derived, active.view) as unknown as T
}

/** Every id in use: all of `doc`'s, plus the whole document's while a lens is on (L22). */
export function takenIds(doc: Partial<SystemDescription>): string[] {
  return active ? [...everyId(active.full), ...everyId(doc)] : everyId(doc)
}

/** The id kind for a junction or a pipe in the current view: `duct_junction` and `duct` in Airside. */
export function idKind(kind: 'junction' | 'pipe'): IdKind {
  if (active?.view !== 'airside') return kind
  return kind === 'junction' ? 'duct_junction' : 'duct'
}
