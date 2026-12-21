/**
 * Selection rules (SPEC R3, PLAN 16.3, E11). Pure. A selection is a list of
 * unique ids of components, junctions and pipes, in insertion order.
 */
import { componentBox, pointInRect, type Rect } from './geometry'
import type { SegmentRef } from './routing'
import type { GridPoint, SystemDescription } from './schema'
import type { ViewDoc } from './views'

/** What the selection rules read: a view document (or a full one). */
type ViewShape = Pick<ViewDoc, 'components' | 'nodes' | 'pipes'> &
  Partial<Pick<SystemDescription, 'version' | 'rooms' | 'duct_nodes' | 'ducts'>>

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

/**
 * Drop ids that no longer exist in `doc` (after delete, undo or redo). `unplaced`: the coils of the
 * view's "Coils (n)" tab, which can be selected although the view document does not hold them.
 */
export function pruneSelection(
  selection: readonly string[],
  doc: SystemDescription,
  unplaced: readonly { id: string }[] = [],
): string[] {
  const ids = new Set<string>([
    ...doc.components.map((c) => c.id),
    ...doc.nodes.map((n) => n.id),
    ...doc.pipes.map((p) => p.id),
    ...unplaced.map((c) => c.id),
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

/** The two box kinds (L88): a drag to the right is a window, a drag to the left a crossing. */
export type BoxKind = 'window' | 'crossing'

/** The kind of a box dragged from `from` to `to`: right-to-left (`to.x < from.x`) is a crossing, anything else a window. */
export function boxKind(from: GridPoint, to: GridPoint): BoxKind {
  return to.x < from.x ? 'crossing' : 'window'
}

/** True when the closed rectangle `r` touches the axis-aligned segment `a`-`b` (routes are orthogonal). */
function segmentTouches(r: Rect, a: GridPoint, b: GridPoint): boolean {
  return (
    Math.max(a.x, b.x) >= r.x &&
    Math.min(a.x, b.x) <= r.x + r.w &&
    Math.max(a.y, b.y) >= r.y &&
    Math.min(a.y, b.y) <= r.y + r.h
  )
}

/**
 * Ids selected by the box, in document order (components, junctions, pipes).
 * Edges count as inside; a box with zero width or height selects nothing.
 *  - window (L88, the default): only what is FULLY inside: a component's
 *    whole 4×2 box, a junction's point, every route point of a pipe or duct;
 *  - crossing: everything the box touches: a component's box overlapping it,
 *    a junction's point in it, any segment of a pipe or duct touching it.
 * A pipe or duct is always selected whole.
 */
export function objectsInBox(doc: ViewShape, from: GridPoint, to: GridPoint, kind: BoxKind = 'window'): string[] {
  const r = boxRect(from, to)
  if (r.w === 0 || r.h === 0) return []
  const crossing = kind === 'crossing'
  const out: string[] = []
  for (const c of doc.components) {
    const b = componentBox(c)
    const hit = crossing
      ? b.x <= r.x + r.w && b.x + b.w >= r.x && b.y <= r.y + r.h && b.y + b.h >= r.y
      : pointInRect(r, { x: b.x, y: b.y }) && pointInRect(r, { x: b.x + b.w, y: b.y + b.h })
    if (hit) out.push(c.id)
  }
  for (const n of doc.nodes) if (pointInRect(r, n.position)) out.push(n.id)
  for (const p of doc.pipes) {
    const hit = crossing
      ? p.route.some((q, i) => (i === 0 ? pointInRect(r, q) : segmentTouches(r, p.route[i - 1], q)))
      : p.route.every((q) => pointInRect(r, q))
    if (hit) out.push(p.id)
  }
  return out
}

/**
 * The selection after a box drag. Replaces the selection, or adds to it when
 * `additive` (Ctrl/Cmd held at drag start). The box kind follows the drag
 * direction (L88).
 */
export function boxSelect(
  doc: ViewShape,
  selection: readonly string[],
  from: GridPoint,
  to: GridPoint,
  additive: boolean,
): string[] {
  const inside = objectsInBox(doc, from, to, boxKind(from, to))
  return additive ? addToSelection(selection, inside) : inside
}

/** True when two refs name the same segment. */
export function sameSegment(a: SegmentRef, b: SegmentRef): boolean {
  return a.pipeId === b.pipeId && a.index === b.index
}

/** `segments` plus the `refs` not yet in it, in order, without duplicates. */
export function addSegments(segments: readonly SegmentRef[], refs: readonly SegmentRef[]): SegmentRef[] {
  const out = [...segments]
  for (const r of refs) if (!out.some((s) => sameSegment(s, r))) out.push({ pipeId: r.pipeId, index: r.index })
  return out
}

/** `segments` without `ref`. */
export function removeSegment(segments: readonly SegmentRef[], ref: SegmentRef): SegmentRef[] {
  return segments.filter((s) => !sameSegment(s, ref))
}

/**
 * Shift-click on any segment of a pipe or duct (70.5.2, R28.1): remove the whole
 * route. Its id leaves `selection` and every segment ref with that `pipeId`
 * leaves `segments`, whichever leg was hit. Other routes' refs stay.
 */
export function shiftRemoveSegment(
  selection: readonly string[],
  segments: readonly SegmentRef[],
  ref: SegmentRef,
): { selection: string[]; segments: SegmentRef[] } {
  return { selection: removeFromSelection(selection, ref.pipeId), segments: segments.filter((s) => s.pipeId !== ref.pipeId) }
}

/**
 * After a document edit that is not a move (25.5), undo, redo or load: keep a
 * ref only if its pipe exists in both documents with an equal route (same
 * reference or deep-equal). Anything else is dropped.
 */
export function keepSegments(
  segments: readonly SegmentRef[],
  prevDoc: SystemDescription,
  nextDoc: SystemDescription,
): SegmentRef[] {
  return segments.filter((r) => {
    const before = prevDoc.pipes.find((p) => p.id === r.pipeId)
    const after = nextDoc.pipes.find((p) => p.id === r.pipeId)
    if (!before || !after) return false
    const a = before.route
    const b = after.route
    return a === b || (a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y))
  })
}

/** `selection` followed by the pipe ids of `segments` not already in it, without duplicates (25.1). */
export function selectedObjectIds(selection: readonly string[], segments: readonly SegmentRef[]): string[] {
  return addToSelection(selection, segments.map((s) => s.pipeId))
}
