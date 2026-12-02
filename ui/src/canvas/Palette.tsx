/**
 * `Palette.tsx`: click Boiler / Chiller / Coil / Junction to add one at the
 * centre of the visible viewport (PLAN 16.2). P2-T9 keeps the v1 "add at
 * viewport centre" behaviour through `addObject`; P2-T11 replaces it with
 * pointer placement and the Pipe tool.
 */
import type { ComponentType } from '../model/schema'
import { useFluidStore } from '../store'
import { freeGridPoint, viewportCentreGrid } from './viewport'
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
    const taken = [...s.doc.components, ...s.doc.nodes].map((o) => o.position)
    s.addObject(kind, freeGridPoint(viewportCentreGrid(), taken))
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
