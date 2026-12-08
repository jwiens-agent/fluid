/**
 * Confirm large deletes (PLAN 47.3, SPEC P3.2-6). One guarded Delete command
 * shared by the keyboard and every Inspector Delete button.
 */
import { withLens } from '../model/lens'
import { deleteObjects } from '../model/ops'
import type { SystemDescription } from '../model/schema'
import { applyViewDoc, viewDoc, type View, type ViewDoc } from '../model/views'
import { usePrefs } from '../prefs/prefs'
import { selectedObjectIds, useFluidStore } from '../store'

const size = (d: SystemDescription): number =>
  d.components.length +
  d.nodes.length +
  d.pipes.length +
  (d.rooms?.length ?? 0) +
  (d.duct_nodes?.length ?? 0) +
  (d.ducts?.length ?? 0)

/**
 * Objects a Delete of `ids` would remove in `view`, including every pipe and
 * duct removed because it was attached (a coil takes both kinds with it).
 */
export function deleteCount(doc: SystemDescription, ids: readonly string[], view: View = 'water'): number {
  const v = viewDoc(doc, view) as unknown as SystemDescription
  const out = withLens(doc, view, () => deleteObjects(v, ids))
  return size(doc) - size(applyViewDoc(doc, view, out as unknown as ViewDoc))
}

export function deleteConfirmText(n: number): string {
  return `Delete ${n} objects? You can undo this with Ctrl+Z.`
}

/** Delete the selection; asks first when confirmDeletes is on and the count exceeds N. Cancel changes nothing. */
export function deleteSelectionGuarded(): void {
  const s = useFluidStore.getState()
  const { confirmDeletes, confirmDeleteOver } = usePrefs.getState()
  if (confirmDeletes) {
    const count = deleteCount(s.doc, selectedObjectIds(s), s.view)
    if (count > confirmDeleteOver && !window.confirm(deleteConfirmText(count))) return
  }
  s.deleteSelection()
}
