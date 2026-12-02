/**
 * Selection rules (SPEC R3, PLAN 16.3, E11). Pure. A selection is a list of
 * unique ids of components, junctions and pipes, in insertion order.
 */
import { componentBox, pointInRect, type Rect } from './geometry'
import type { GridPoint, SystemDescription } from './schema'

/** Modifier keys of a click. Ctrl and Cmd are equivalent on every platform. */
export interface ClickModifiers {
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}

/** `selection` plus `ids` that are not yet in it, in order, without duplicates. */
export function addToSelection(selection: readonly string[], ids: readonly string[]): string[] {
  const out = [...selection]
  const seen = new Set(out)
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

/** `selection` without `id`. */
export function removeFromSelection(selection: readonly string[], id: string): string[] {
  return selection.filter((s) => s !== id)
}

/**
 * The selection after a click. `hit` is the id of the object (or pipe, for a
 * segment) under the pointer, or null for empty canvas.
 * - empty canvas: clear;
 * - Shift: remove the object (Shift wins if Ctrl/Cmd is also held);
 * - Ctrl/Cmd: add the object;
 * - plain: select only the object.
 */
export function clickSelection(selection: readonly string[], hit: string | null, mods: ClickModifiers = {}): string[] {
  if (hit === null) return []
  if (mods.shiftKey) return removeFromSelection(selection, hit)
  if (mods.ctrlKey || mods.metaKey) return addToSelection(selection, [hit])
  return [hit]
}

/** Drop ids that no longer exist in `doc` (after delete, undo or redo). */
export function pruneSelection(selection: readonly string[], doc: SystemDescription): string[] {
  const ids = new Set<string>([
    ...doc.components.map((c) => c.id),
    ...doc.nodes.map((n) => n.id),
    ...doc.pipes.map((p) => p.id),
  ])
  return selection.filter((s) => ids.has(s))
}

/** The rectangle between two corners given in any order. Fractional values allowed. */
export function boxRect(from: GridPoint, to: GridPoint): Rect {
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    w: Math.abs(to.x - from.x),
    h: Math.abs(to.y - from.y),
  }
}

/**
 * Ids of everything FULLY inside the box (edges count as inside), in document
 * order (components, junctions, pipes): a component's whole 4×2 box, a
 * junction's point, every route point of a pipe. A box with zero width or
 * height selects nothing.
 */
export function objectsInBox(doc: SystemDescription, from: GridPoint, to: GridPoint): string[] {
  const r = boxRect(from, to)
  if (r.w === 0 || r.h === 0) return []
  const out: string[] = []
  for (const c of doc.components) {
    const b = componentBox(c)
    if (pointInRect(r, { x: b.x, y: b.y }) && pointInRect(r, { x: b.x + b.w, y: b.y + b.h })) out.push(c.id)
  }
  for (const n of doc.nodes) if (pointInRect(r, n.position)) out.push(n.id)
  for (const p of doc.pipes) if (p.route.every((q) => pointInRect(r, q))) out.push(p.id)
  return out
}

/**
 * The selection after a box drag. Replaces the selection, or adds to it when
 * `additive` (Ctrl/Cmd held at drag start).
 */
export function boxSelect(
  doc: SystemDescription,
  selection: readonly string[],
  from: GridPoint,
  to: GridPoint,
  additive: boolean,
): string[] {
  const inside = objectsInBox(doc, from, to)
  return additive ? addToSelection(selection, inside) : inside
}
