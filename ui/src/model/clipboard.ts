/**
 * Internal clipboard (SPEC R2, R29, PLAN 70.5.3). Holds deep copies of the
 * selected objects of one view: components, then junctions, then whole pipes
 * (rooms, duct junctions and ducts in the Airside view), then the coils
 * selected in the view's "Coils (n)" tab, which have no place. Pure.
 */
import { canonicalConnectors, DEFAULT_LAYOUT } from './connectors'
import { hasConnectors } from './kinds'
import { idKind, reopens, takenIds } from './lens'
import { deleteInView, deleteObjects, layoutWhenPlaced, makeComponent, makeJunction, makePipe } from './ops'
import { nextId } from './ids'
import type { CoilComponent, Component, GridPoint, Junction, Pipe, PipeEnd, SystemDescription } from './schema'
import { unplacedCoils, viewDoc, type Placed, type RoomComponent, type View, type ViewComponent } from './views'

/** A copied coil that was selected in the "Coils (n)" tab: the whole coil without a place in either view. */
export type TabCoil = Omit<CoilComponent, 'position' | 'airside'> & { position?: undefined; airside?: undefined }

/** A copied object that has a place in the view it was copied in. */
type CanvasObject = Placed<Component> | Placed<RoomComponent> | Junction | Pipe

/** One copied object. Its shape tells the kinds apart: a pipe has a `route`, a component has a `type`. */
export type ClipObject = CanvasObject | TabCoil

/** What a paste accepts: a clipboard, or plain components (`copyComponents`). */
type Pasteable = ClipObject | Component

const isPipe = (o: Pasteable): o is Pipe => 'route' in o
const isComponent = (o: Pasteable): o is Component | Placed<RoomComponent> | TabCoil => 'type' in o
const isTabCoil = (o: Pasteable): o is TabCoil => isComponent(o) && o.position === undefined
const isCanvasObject = (o: Pasteable): o is CanvasObject => !isTabCoil(o)
const isPlaced = (c: ViewComponent): c is Placed<ViewComponent> => c.position !== undefined

/** Deep copies of the selected objects of a view document: components, junctions and pipes, each in document order. */
function copyObjects(
  doc: { components: readonly ViewComponent[]; nodes: readonly Junction[]; pipes: readonly Pipe[] },
  selection: readonly string[],
): CanvasObject[] {
  const sel = new Set(selection)
  const picked = <T extends { id: string }>(items: readonly T[]): T[] => items.filter((o) => sel.has(o.id))
  return [
    ...picked(doc.components).filter(isPlaced).map((c) => structuredClone(c)),
    ...picked(doc.nodes).map((j) => makeJunction(j)),
    ...picked(doc.pipes).map((p) => makePipe(p)),
  ]
}

/** A deep copy of an unplaced coil, without its place in the other view. */
function tabCoil({ id, type, name, color, connectors, parameters }: CoilComponent): TabCoil {
  return structuredClone({
    id,
    type,
    ...(name === undefined ? {} : { name }),
    ...(color === undefined ? {} : { color }),
    ...(connectors === undefined ? {} : { connectors }),
    parameters,
  })
}

/**
 * Copy `selection` as seen from `view`, on the FULL document (R29.1): the
 * shown objects (components, junctions, pipes), then the coils selected in the
 * view's "Coils (n)" tab, each in document order. Pipe ends keep their
 * references, so a paste can tell which ends were on copied objects. Null when
 * there is nothing to take, so the store leaves the clipboard unchanged.
 */
export function copyInView(doc: SystemDescription, view: View, selection: readonly string[]): ClipObject[] | null {
  const waiting = unplacedCoils(doc, view).filter((c) => selection.includes(c.id))
  const out = [...copyObjects(viewDoc(doc, view), selection), ...waiting.map(tabCoil)]
  return out.length === 0 ? null : out
}

/**
 * Cut `selection` as seen from `view`, on the FULL document: what `copyInView`
 * takes, and the document `deleteInView` gives (R29.3). Null when there is
 * nothing to take.
 */
export function cutInView(
  doc: SystemDescription,
  view: View,
  selection: readonly string[],
): { clipboard: ClipObject[]; doc: SystemDescription } | null {
  const clipboard = copyInView(doc, view, selection)
  return clipboard === null ? null : { clipboard, doc: deleteInView(doc, view, selection) }
}

/**
 * Copy from one view document, typed as components for callers that only copy
 * those. The store uses `copyInView`.
 *
 * The return type is narrower than the content, which can also hold junctions
 * and pipes. This is the only place that asserts it.
 */
export function copyComponents(doc: SystemDescription, selection: readonly string[]): Component[] | null {
  const out = copyObjects(doc, selection)
  return out.length === 0 ? null : (out as Component[])
}

/** Copy plus Delete on one view document. The store uses `cutInView`. */
export function cutComponents(
  doc: SystemDescription,
  selection: readonly string[],
): { clipboard: ClipObject[]; doc: SystemDescription } | null {
  const clipboard = copyObjects(doc, selection)
  if (clipboard.length === 0) return null
  return { clipboard, doc: deleteObjects(doc, clipboard.map((o) => o.id)) }
}

/**
 * True when an object copied in view `from` belongs in view `to`. A component
 * belongs where its kind has connectors (so a Direct load coil is not an
 * Airside object, R25.2); junctions and pipes stay in their own view.
 */
function belongs(o: Pasteable, from: View, to: View): boolean {
  return isComponent(o) ? hasConnectors(o, to) : from === to
}

/** Tab coils pasted with canvas objects go this far right of them; further tab coils go this far below each other. */
const TAB_COIL_GAP = 6
const TAB_COIL_STEP = 3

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
 * Tab coils have no place, so they never take part in that centre. Pasted
 * alone, the first one lands on `at`. Pasted with canvas objects, it lands
 * right of their top right corner. Each further one lands below the last.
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
  clipboard: readonly Pasteable[] | null,
  at: GridPoint,
  from: View = 'water',
  to: View = from,
): { doc: SystemDescription; ids: string[]; skipped: number } | null {
  if (clipboard === null || clipboard.length === 0) return null
  const pasted = clipboard.filter((o) => belongs(o, from, to))
  const skipped = clipboard.length - pasted.length
  if (pasted.length === 0) return { doc, ids: [], skipped }
  const objects = pasted.filter(isCanvasObject)
  const tabCoils = pasted.filter(isTabCoil)

  const points = objects.flatMap((o) => (isPipe(o) ? o.route : [o.position]))
  const dx = at.x - middle(points.map((p) => p.x))
  const dy = at.y - middle(points.map((p) => p.y))
  const shift = (p: GridPoint): GridPoint => ({ x: p.x + dx, y: p.y + dy })

  let firstCoil = at
  if (objects.length > 0) {
    const right = points.reduce((x, p) => Math.max(x, p.x), -Infinity)
    const top = points.reduce((y, p) => Math.min(y, p.y), Infinity)
    firstCoil = { x: right + dx + TAB_COIL_GAP, y: top + dy }
  }

  // Every new id first, so a pipe can refer to any copy.
  const used = takenIds(doc)
  const newId = new Map<string, string>()
  for (const o of [...objects, ...tabCoils]) {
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
    else if (isComponent(o)) {
      // A view document lists its rooms as components (60.1), so a room is written like one.
      const c = o as Placed<Component>
      components.push(makeComponent({ ...c, airside: undefined, id, position: shift(c.position) }))
    } else nodes.push(makeJunction({ ...o, id, position: shift(o.position) }))
  }
  tabCoils.forEach((o, k) => {
    const connectors = canonicalConnectors(layoutWhenPlaced(o, to, DEFAULT_LAYOUT))
    const position = { x: firstCoil.x, y: firstCoil.y + TAB_COIL_STEP * k }
    components.push(makeComponent({ ...o, id: newId.get(o.id)!, connectors, position }))
  })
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
