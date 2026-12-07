/**
 * Confirm large deletes (PLAN 47.3, SPEC P3.2-6). One guarded Delete command
 * shared by the keyboard and every Inspector Delete button.
 */
import { deleteObjects } from '../model/ops'
import type { SystemDescription } from '../model/schema'
import { usePrefs } from '../prefs/prefs'
import { selectedObjectIds, useFluidStore } from '../store'

const size = (d: SystemDescription): number => d.components.length + d.nodes.length + d.pipes.length

/** Objects a Delete of `ids` would remove, including pipes removed because they were attached. */
export function deleteCount(doc: SystemDescription, ids: readonly string[]): number {
  return size(doc) - size(deleteObjects(doc, ids))
}

export function deleteConfirmText(n: number): string {
  return `Delete ${n} objects? You can undo this with Ctrl+Z.`
}

/** Delete the selection; asks first when confirmDeletes is on and the count exceeds N. Cancel changes nothing. */
export function deleteSelectionGuarded(): void {
  const s = useFluidStore.getState()
  const { confirmDeletes, confirmDeleteOver } = usePrefs.getState()
  if (confirmDeletes) {
    const count = deleteCount(s.doc, selectedObjectIds(s))
    if (count > confirmDeleteOver && !window.confirm(deleteConfirmText(count))) return
  }
  s.deleteSelection()
}
