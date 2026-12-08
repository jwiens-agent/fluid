/**
 * `ViewSwitch.tsx`: the Water / Airside switch in the toolbar (PLAN 60.1,
 * SPEC R20.1). Two buttons with `aria-pressed`; no keyboard shortcut.
 */
import { useFluidStore, type View } from '../store'
import './viewSwitch.css'

const VIEWS: { view: View; label: string }[] = [
  { view: 'water', label: 'Water' },
  { view: 'airside', label: 'Airside' },
]

export function ViewSwitch() {
  const view = useFluidStore((s) => s.view)
  const setView = useFluidStore((s) => s.setView)
  return (
    <div className="view-switch" role="group" aria-label="View">
      {VIEWS.map(({ view: v, label }) => (
        <button
          key={v}
          type="button"
          className={view === v ? 'active' : undefined}
          aria-pressed={view === v}
          onClick={() => setView(v)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
