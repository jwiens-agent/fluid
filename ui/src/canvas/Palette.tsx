/**
 * `Palette.tsx`: Water view: Boiler / Chiller / Coil / Junction / Pipe (PLAN 16.11);
 * Airside view: Room / Coil / Duct junction / Duct (PLAN 60.1, V2.1.1-T1). A
 * component or Junction starts pointer placement (the ghost follows the
 * pointer; one click places it); Pipe toggles the Pipe tool. The active
 * tool's button is highlighted with `aria-pressed`.
 */
import { useFluidStore } from '../store'
import { choosePaletteItem, pressedItem, type PaletteItem } from './place/placeTool'
import './canvas.css'

type Item = { kind: PaletteItem; label: string }

const WATER_ITEMS: Item[] = [
  { kind: 'boiler', label: 'Boiler' },
  { kind: 'chiller', label: 'Chiller' },
  { kind: 'coil', label: 'Coil' },
  { kind: 'junction', label: 'Junction' },
  { kind: 'pipe', label: 'Pipe' },
]

const AIRSIDE_ITEMS: Item[] = [
  { kind: 'room', label: 'Room' },
  { kind: 'coil', label: 'Coil' },
  { kind: 'junction', label: 'Duct junction' },
  { kind: 'pipe', label: 'Duct' },
]

export function Palette() {
  const pressed = useFluidStore((s) => pressedItem(s.tool))
  const view = useFluidStore((s) => s.view)
  const items = view === 'airside' ? AIRSIDE_ITEMS : WATER_ITEMS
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
