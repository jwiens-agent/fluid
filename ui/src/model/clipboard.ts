/**
 * Internal clipboard (SPEC R2, PLAN E14, 16.10). Holds deep copies of the
 * selected components only. Pure.
 */
import { reopens, takenIds } from './lens'
import { deleteObjects, makeComponent, withInterimAirside } from './ops'
import { nextId } from './ids'
import type { Component, GridPoint, SystemDescription } from './schema'

/**
 * Deep copies of the selected components in document order. Junctions and
 * pipes in the selection are ignored. Returns null when no component is
 * selected, so the store leaves the clipboard unchanged.
 */
export function copyComponents(doc: SystemDescription, selection: readonly string[]): Component[] | null {
  const sel = new Set(selection)
  const out = doc.components
    .filter((c) => sel.has(c.id))
    .map((c) => makeComponent(c))
  return out.length === 0 ? null : out
}

/**
 * Cut: copy the selected components and delete them with their attached
 * pipes. Returns null when no component is selected (nothing happens).
 */
export function cutComponents(
  doc: SystemDescription,
  selection: readonly string[],
): { clipboard: Component[]; doc: SystemDescription } | null {
  const clipboard = copyComponents(doc, selection)
  if (clipboard === null) return null
  return { clipboard, doc: deleteObjects(doc, clipboard.map((c) => c.id)) }
}

/**
 * Paste the clipboard so the centre of its components' bounding box lands on
 * grid point `at`: c = (round((minX+maxX)/2), round((minY+maxY)/2)), offset
 * = at − c. Each copy gets the next free id of its type (applied in order, so
 * ids increase in document order) and keeps its parameters, name and colour.
 * Copies are unconnected. Returns the new document and the new ids (the new
 * selection), or null for an empty clipboard. Also null when the result would
 * not pass `parseDrawing` (a copy would land outside ±1,000,000): the whole
 * paste is refused, nothing is clamped or shifted, and no ids are consumed.
 */
export function pasteComponents(
  doc: SystemDescription,
  clipboard: readonly Component[] | null,
  at: GridPoint,
): { doc: SystemDescription; ids: string[] } | null {
  if (clipboard === null || clipboard.length === 0) return null
  const xs = clipboard.map((c) => c.position.x)
  const ys = clipboard.map((c) => c.position.y)
  const cx = Math.round((Math.min(...xs) + Math.max(...xs)) / 2)
  const cy = Math.round((Math.min(...ys) + Math.max(...ys)) / 2)
  const dx = at.x - cx
  const dy = at.y - cy
  const used = takenIds(doc)
  const added: Component[] = []
  for (const c of clipboard) {
    const id = nextId(c.type, used)
    used.push(id)
    added.push(
      withInterimAirside(makeComponent({ ...c, airside: undefined, id, position: { x: c.position.x + dx, y: c.position.y + dy } })),
    )
  }
  const next: SystemDescription = {
    ...doc,
    version: doc.version,
    components: [...doc.components, ...added],
    nodes: doc.nodes,
    pipes: doc.pipes,
  }
  // R-VALID gate: refuse the whole paste if the result would not reopen.
  if (!reopens(next)) return null
  return { doc: next, ids: added.map((c) => c.id) }
}
