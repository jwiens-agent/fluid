/**
 * `Palette.tsx`: click Boiler / Chiller / Coil / Junction to add one at the
 * snapped centre of the visible viewport (section 6 of `docs/PLAN.md`).
 */
import { useFluidStore } from '../store'
import type { ComponentType } from '../model/schema'
import { freePosition, viewportCenter } from './viewport'
import './canvas.css'

const ITEMS: { kind: ComponentType | 'junction'; label: string }[] = [
  { kind: 'boiler', label: 'Boiler' },
  { kind: 'chiller', label: 'Chiller' },
  { kind: 'coil', label: 'Coil' },
  { kind: 'junction', label: 'Junction' },
]

export function Palette() {
  const add = (kind: ComponentType | 'junction') => {
    const s = useFluidStore.getState()
    const c = viewportCenter()
    // Components are positioned by their top-left corner (80x40); centre them.
    const centre = kind === 'junction' ? c : { x: c.x - 40, y: c.y - 20 }
    const pos = freePosition(centre, s.nodes.map((n) => n.position))
    if (kind === 'junction') s.addJunction(pos)
    else s.addComponent(kind, pos)
  }
  return (
    <nav className="palette" aria-label="Palette">
      <h2>Add</h2>
      {ITEMS.map(({ kind, label }) => (
        <button key={kind} type="button" onClick={() => add(kind)}>
          {label}
        </button>
      ))}
    </nav>
  )
}
