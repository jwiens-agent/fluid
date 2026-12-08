/**
 * Pointer placement (PLAN 16.11): the ghost follows `pointer`; a click places
 * the object with `addObject` at the clicked grid point; Esc cancels. Also the
 * palette's tool-switching rules. Owned by P2-T11.
 */
import type { ComponentType } from '../../model/schema'
import { usePrefs } from '../../prefs/prefs'
import { useFluidStore, type Tool } from '../../store'
import type { PointerHandlers } from '../gestureTypes'

export type PlaceObject = ComponentType | 'junction' | 'room'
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

/** Which palette button is highlighted for `tool` (null: none). */
export function pressedItem(tool: Tool): PaletteItem | null {
  if (tool.kind === 'place') return tool.object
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

export const placeTool: PointerHandlers = {
  // One click places at the grid point under the pointer (one history entry;
  // `addObject` selects the new object). Then the tool returns to select.
  // A refused placement (outside the drawing area) keeps the ghost and shows
  // the store's notice.
  pointerDown: (_hit, p) => {
    const s = useFluidStore.getState()
    if (s.tool.kind !== 'place' || p.button !== 0) return false
    const id = s.addObject(s.tool.object, p.grid, usePrefs.getState().defaultLayout)
    if (id !== '') useFluidStore.getState().setTool({ kind: 'select' })
    return true
  },
  pointerMove: () => {},
  pointerUp: () => {},
}
