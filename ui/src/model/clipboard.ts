/**
 * Internal clipboard (SPEC R2, R29, PLAN 70.5.3). Holds deep copies of the
 * selected objects of one view: components, then junctions, then whole pipes
 * (rooms, duct junctions and ducts in the Airside view). Pure.
 */
import { hasConnectors } from './kinds'
import { idKind, reopens, takenIds } from './lens'
import { deleteObjects, makeComponent, makeJunction, makePipe } from './ops'
import { nextId } from './ids'
import type { Component, GridPoint, Junction, Pipe, PipeEnd, SystemDescription } from './schema'
import type { View } from './views'

/** One copied object. Its shape tells the kinds apart: a pipe has a `route`, a component has a `type`. */
export type ClipObject = Component | Junction | Pipe

const isPipe = (o: ClipObject): o is Pipe => 'route' in o
const isComponent = (o: ClipObject): o is Component => 'type' in o

/**
 * Deep copies of the selected objects: components, junctions and pipes, each
 * in document order. Pipe ends keep their references, so a paste can tell
 * which ends were on copied objects. Returns null when nothing is selected,
 * so the store leaves the clipboard unchanged.
 *
 * The return type is narrower than the content: callers that copy components
 * only read them as `Component`. Treat a mixed clipboard as `ClipObject[]`, as
 * the store and `pasteComponents` do.
 */
export function copyComponents(doc: SystemDescription, selection: readonly string[]): Component[] | null {
  const sel = new Set(selection)
  const picked = <T extends { id: string }>(items: readonly T[]): T[] => items.filter((o) => sel.has(o.id))
  const out: ClipObject[] = [
    ...picked(doc.components).map((c) => makeComponent(c)),
    ...picked(doc.nodes).map((j) => makeJunction(j)),
    ...picked(doc.pipes).map((p) => makePipe(p)),
  ]
  return out.length === 0 ? null : (out as Component[])
}

/** Cut is copy plus Delete (R29.3). Returns null when nothing is selected (nothing happens). */
export function cutComponents(
  doc: SystemDescription,
  selection: readonly string[],
): { clipboard: ClipObject[]; doc: SystemDescription } | null {
  const clipboard = copyComponents(doc, selection)
  if (clipboard === null) return null
  return { clipboard, doc: deleteObjects(doc, clipboard.map((o) => o.id)) }
}

/**
 * True when an object copied in view `from` belongs in view `to`. A component
 * belongs where its kind has connectors (so a Direct load coil is not an
 * Airside object, R25.2); junctions and pipes stay in their own view.
 */
function belongs(o: ClipObject, from: View, to: View): boolean {
  return isComponent(o) ? hasConnectors(o, to) : from === to
}

/** Middle of the smallest and largest value, rounded to the grid. */
function middle(values: readonly number[]): number {
  let min = Infinity
  let max = -Infinity
  for (const v of values) {
    min = Math.min(min, v)
    max = Math.max(max, v)
  }
  return Math.round((min + max) / 2)
}

/**
 * Paste the clipboard, copied in view `from`, into `doc`, the view document of
 * view `to`. Objects that do not belong in `to` are left out and counted in
 * `skipped`. The centre of the bounding box of the rest (component centres,
 * junctions and route points) lands on grid point `at`.
 *
 * Each copy gets the next free id of its kind, in clipboard order. A pipe end
 * on a copied object goes to that object's copy; an end on anything else loses
 * its reference and keeps its point. The caller's geometric pass (70.3) then
 * connects an end that landed on a connector; the remapped references matter
 * there, because they break the tie on a point several connectors share.
 *
 * A coil gets its place in `to` only: its `airside` block is dropped, and the
 * lens stores the new position for the view (R25.4).
 *
 * Returns the new document and the new ids (the new selection); `doc` itself
 * and no ids when everything was skipped. Null for an empty clipboard, and
 * when the result would not pass `parseDrawing` (a copy would land outside
 * ±1,000,000): the whole paste is refused and no ids are consumed.
 */
export function pasteComponents(
  doc: SystemDescription,
  clipboard: readonly ClipObject[] | null,
  at: GridPoint,
  from: View = 'water',
  to: View = from,
): { doc: SystemDescription; ids: string[]; skipped: number } | null {
  if (clipboard === null || clipboard.length === 0) return null
  const objects = clipboard.filter((o) => belongs(o, from, to))
  const skipped = clipboard.length - objects.length
  if (objects.length === 0) return { doc, ids: [], skipped }

  const points = objects.flatMap((o) => (isPipe(o) ? o.route : [o.position]))
  const dx = at.x - middle(points.map((p) => p.x))
  const dy = at.y - middle(points.map((p) => p.y))
  const shift = (p: GridPoint): GridPoint => ({ x: p.x + dx, y: p.y + dy })

  // Every new id first, so a pipe can refer to any copy.
  const used = takenIds(doc)
  const newId = new Map<string, string>()
  for (const o of objects) {
    const id = nextId(isPipe(o) ? idKind('pipe') : isComponent(o) ? o.type : idKind('junction'), used)
    used.push(id)
    newId.set(o.id, id)
  }
  const end = (e: PipeEnd | undefined): PipeEnd | undefined => {
    const id = e && newId.get(e.id)
    return id === undefined ? undefined : ({ ...e, id } as PipeEnd)
  }

  const components: Component[] = []
  const nodes: Junction[] = []
  const pipes: Pipe[] = []
  for (const o of objects) {
    const id = newId.get(o.id)!
    if (isPipe(o)) pipes.push(makePipe({ ...o, id, a: end(o.a), b: end(o.b), route: o.route.map(shift) }))
    else if (isComponent(o)) components.push(makeComponent({ ...o, airside: undefined, id, position: shift(o.position) }))
    else nodes.push(makeJunction({ ...o, id, position: shift(o.position) }))
  }
  const next: SystemDescription = {
    ...doc,
    version: doc.version,
    components: components.length > 0 ? [...doc.components, ...components] : doc.components,
    nodes: nodes.length > 0 ? [...doc.nodes, ...nodes] : doc.nodes,
    pipes: pipes.length > 0 ? [...doc.pipes, ...pipes] : doc.pipes,
  }
  // R-VALID gate: refuse the whole paste if the result would not reopen.
  if (!reopens(next)) return null
  return { doc: next, ids: [...newId.values()], skipped }
}
