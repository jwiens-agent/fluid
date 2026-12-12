/**
 * `Palette.tsx`: Water view: Boiler / Chiller / Coil / Junction / Pipe (PLAN 16.11);
 * Airside view: Room / Coil / Duct junction / Duct (PLAN 60.1, V2.1.1-T1). A
 * component or Junction starts pointer placement (the ghost follows the
 * pointer; one click places it); Pipe toggles the Pipe tool. The active
 * tool's button is highlighted with `aria-pressed`.
 */
import { useFluidStore } from '../store'
import { kindsForView } from '../model/kinds'
import type { View } from '../model/views'
import { choosePaletteItem, pressedItem, type PaletteItem } from './place/placeTool'
import './canvas.css'

type Item = { kind: PaletteItem; label: string }

/** The palette of a view: its component kinds (from the registry), then the junction and the pipe or duct. */
function itemsFor(view: View): Item[] {
  const kinds: Item[] = kindsForView(view).map((k) => ({ kind: k.id, label: k.label }))
  return view === 'airside'
    ? [...kinds, { kind: 'junction', label: 'Duct junction' }, { kind: 'pipe', label: 'Duct' }]
    : [...kinds, { kind: 'junction', label: 'Junction' }, { kind: 'pipe', label: 'Pipe' }]
}

export function Palette() {
  const pressed = useFluidStore((s) => pressedItem(s.tool))
  const view = useFluidStore((s) => s.view)
  const items = itemsFor(view)
  return (
    <nav className="palette" aria-label="Palette">
      <h2>Add</h2>
      {items.map(({ kind, label }) => (
        <button
          key={kind}
          type="button"
          aria-pressed={pressed === kind}
          className={pressed === kind ? 'active' : undefined}
          onClick={() => choosePaletteItem(kind)}
        >
          {label}
        </button>
      ))}
    </nav>
  )
}
