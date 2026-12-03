/**
 * `Palette.tsx`: Boiler / Chiller / Coil / Junction / Pipe (PLAN 16.11). A
 * component or Junction starts pointer placement (the ghost follows the
 * pointer; one click places it); Pipe toggles the Pipe tool. The active
 * tool's button is highlighted with `aria-pressed`.
 */
import { useFluidStore } from '../store'
import { choosePaletteItem, pressedItem, type PaletteItem } from './place/placeTool'
import './canvas.css'

const ITEMS: { kind: PaletteItem; label: string }[] = [
  { kind: 'boiler', label: 'Boiler' },
  { kind: 'chiller', label: 'Chiller' },
  { kind: 'coil', label: 'Coil' },
  { kind: 'junction', label: 'Junction' },
  { kind: 'pipe', label: 'Pipe' },
]

export function Palette() {
  const pressed = useFluidStore((s) => pressedItem(s.tool))
  return (
    <nav className="palette" aria-label="Palette">
      <h2>Add</h2>
      {ITEMS.map(({ kind, label }) => (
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
