/**
 * `CoilsTab.tsx`: the side panel's "Coils (n)" tab (SPEC R25.4, PLAN 70.1.4). It lists the coils that are
 * not placed in the shown view. A row is dragged onto the canvas to place the coil (`startCoilDrag`), or
 * clicked to select it; the Inspector below the list then shows its fields. Delete works on a row and in
 * the Inspector.
 */
import { useEffect, useRef } from 'react'
import { startCoilDrag } from '../canvas/place/placeTool'
import { deleteSelectionGuarded } from '../canvas/deleteGuard'
import { Inspector } from '../inspector/Inspector'
import type { CoilComponent } from '../model/schema'
import { unplacedCoils } from '../model/views'
import { useFluidStore } from '../store'
import './coils.css'

/** The coils waiting in the shown view's tab. */
function useUnplacedCoils(): CoilComponent[] {
  return useFluidStore((s) => unplacedCoils(s.doc, s.view))
}

/** The tab's label, "Coils (n)". */
export function CoilsTabLabel() {
  return <>{`Coils (${useUnplacedCoils().length})`}</>
}

export function CoilsTab() {
  const coils = useUnplacedCoils()
  const selection = useFluidStore((s) => s.selection)
  const select = useFluidStore((s) => s.select)
  const endDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => endDrag.current?.(), [])

  if (coils.length === 0) return <p className="coils-empty">Every coil is placed in this view.</p>

  const onPointerDown = (coil: CoilComponent, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    // Touch captures the pointer on the row; the canvas must get the moves.
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    endDrag.current?.()
    endDrag.current = startCoilDrag(coil, e)
  }
  const onKeyDown = (id: string, e: React.KeyboardEvent) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    e.preventDefault()
    select(id)
    deleteSelectionGuarded()
  }

  return (
    <div className="coils-tab">
      <p className="coils-hint">Drag a coil onto the canvas to place it in this view.</p>
      <ul className="coils-list" aria-label="Unplaced coils">
        {coils.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="coil-row"
              aria-pressed={selection.includes(c.id)}
              onPointerDown={(e) => onPointerDown(c, e)}
              onClick={() => select(c.id)}
              onKeyDown={(e) => onKeyDown(c.id, e)}
            >
              <span className="coil-row-id">{c.id}</span>
              {c.name !== undefined && <span className="coil-row-name">{c.name}</span>}
            </button>
          </li>
        ))}
      </ul>
      {selection.length === 1 && coils.some((c) => c.id === selection[0]) && <Inspector />}
    </div>
  )
}
