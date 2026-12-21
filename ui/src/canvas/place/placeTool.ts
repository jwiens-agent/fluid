/**
 * Pointer placement (PLAN 16.11): the ghost follows `pointer`; a click places
 * the object with `addObject` at the clicked grid point; Esc cancels. A coil
 * dragged from the "Coils (n)" tab (70.1.4) uses the same tool and ghost, and
 * is placed by the release. Also the palette's tool-switching rules. Owned by
 * P2-T11.
 */
import type { KindId } from '../../model/kinds'
import type { GridPoint } from '../../model/schema'
import { usePrefs } from '../../prefs/prefs'
import { useFluidStore, type Tool } from '../../store'
import type { PointerHandlers } from '../gestureTypes'

export type PlaceObject = KindId | 'junction'
/** A palette button: a component, the junction, or the Pipe tool. */
export type PaletteItem = PlaceObject | 'pipe'

/**
 * The tool after choosing `item` with `current` active:
 *  - a component/junction → place that object (choosing the one already being
 *    placed cancels it); this also turns the Pipe tool off;
 *  - Pipe → toggles the Pipe tool; it cancels a pending placement.
 */
export function toolAfterChoosing(current: Tool, item: PaletteItem): Tool {
  if (item === 'pipe') return current.kind === 'pipe' ? { kind: 'select' } : { kind: 'pipe', draft: null }
  if (current.kind === 'place' && current.object === item) return { kind: 'select' }
  return { kind: 'place', object: item }
}

/** Apply a palette choice to the store. */
export function choosePaletteItem(item: PaletteItem): void {
  const s = useFluidStore.getState()
  s.setTool(toolAfterChoosing(s.tool, item))
}

/** Which palette button is highlighted for `tool` (null: none, also while a coil is dragged from its tab). */
export function pressedItem(tool: Tool): PaletteItem | null {
  if (tool.kind === 'place') return tool.coilId === undefined ? tool.object : null
  if (tool.kind === 'pipe') return 'pipe'
  return null
}

/** Esc while placing: cancel, place nothing. True when a placement was pending. */
export function cancelPlacement(): boolean {
  const s = useFluidStore.getState()
  if (s.tool.kind !== 'place') return false
  s.setTool({ kind: 'select' })
  return true
}

/** Place what the place tool holds at `at`: a new object, or the coil dragged from its tab. */
function placeAt(tool: Extract<Tool, { kind: 'place' }>, at: GridPoint): boolean {
  const s = useFluidStore.getState()
  const layout = usePrefs.getState().defaultLayout
  return tool.coilId === undefined ? s.addObject(tool.object, at, layout) !== '' : s.placeCoil(tool.coilId, at, layout)
}

/** A press on a tab row becomes a drag once it has moved this many px; less is a click. */
const DRAG_SLOP_PX = 4

/**
 * Press on a row of the "Coils (n)" tab (70.1.4). Once the pointer has moved, the place tool holds the
 * coil: the canvas keeps the store's `pointer` up to date and the ghost follows it. The release places
 * the coil when it is over the canvas. A release anywhere else, Escape, a cancelled pointer or a window
 * that loses the focus cancels. Returns a function that stops listening.
 */
export function startCoilDrag(
  dragged: { id: string; type: KindId },
  press: { clientX: number; clientY: number; pointerId: number },
): () => void {
  const held = () => {
    const { tool } = useFluidStore.getState()
    return tool.kind === 'place' && tool.coilId === dragged.id ? tool : null
  }
  let dragging = false
  const mine = (ev: PointerEvent) => ev.pointerId === undefined || ev.pointerId === press.pointerId
  const onMove = (ev: PointerEvent) => {
    if (dragging || !mine(ev)) return
    if (Math.hypot(ev.clientX - press.clientX, ev.clientY - press.clientY) < DRAG_SLOP_PX) return
    dragging = true
    useFluidStore.getState().setTool({ kind: 'place', object: dragged.type, coilId: dragged.id })
  }
  const onUp = (ev: PointerEvent) => {
    if (!mine(ev)) return
    stop()
    const tool = held()
    if (tool === null) return
    const at = useFluidStore.getState().pointer
    const overCanvas = ev.target instanceof Element && ev.target.closest('.canvas') !== null
    if (overCanvas && at !== null) placeAt(tool, at)
    cancelPlacement()
  }
  const onCancel = () => {
    stop()
    if (held() !== null) cancelPlacement()
  }
  const stop = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('blur', onCancel)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('blur', onCancel)
  return onCancel
}

export const placeTool: PointerHandlers = {
  // One click places at the grid point under the pointer (one history entry;
  // `addObject` selects the new object). Then the tool returns to select.
  // A refused placement (outside the drawing area) keeps the ghost and shows
  // the store's notice.
  pointerDown: (_hit, p) => {
    const { tool } = useFluidStore.getState()
    if (tool.kind !== 'place' || p.button !== 0) return false
    if (placeAt(tool, p.grid)) useFluidStore.getState().setTool({ kind: 'select' })
    return true
  },
  pointerMove: () => {},
  pointerUp: () => {},
}
