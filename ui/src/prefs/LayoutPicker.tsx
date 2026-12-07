/** R12 connector-layout controls for one `Layout` value (PLAN 45.4). Same rule as the Inspector. */
import { arrangementOf } from '../model/connectors'
import type { ConnectorSides, Layout } from '../model/connectors'
import { nextLayout } from '../model/layout'
import type { LayoutChange } from '../model/layout'
import { ConnectorPicture } from '../inspector/ConnectorPicture'

const OPPOSITE: { sides: ConnectorSides; label: string }[] = [
  { sides: 'left-right', label: 'Horizontal' },
  { sides: 'top-bottom', label: 'Vertical' },
]
const SAME: { sides: ConnectorSides; label: string }[] = [
  { sides: 'top', label: 'Top' },
  { sides: 'right', label: 'Right' },
  { sides: 'bottom', label: 'Bottom' },
  { sides: 'left', label: 'Left' },
]
const ARRANGEMENTS = [
  { arr: 'opposite', label: 'Opposite sides' },
  { arr: 'same', label: 'Same side' },
] as const

export function LayoutPicker({ value, onChange }: { value: Layout; onChange: (next: Layout) => void }) {
  const apply = (change: LayoutChange) => onChange(nextLayout(value, change))
  const arr = arrangementOf(value.sides)
  const picture = (sides: ConnectorSides) => (
    <ConnectorPicture sides={sides} layout={{ sides, switched: value.switched }} />
  )
  return (
    <div className="layout-picker">
      <label className="prefs-row">
        <input
          type="checkbox"
          checked={value.switched}
          onChange={() => apply({ switched: !value.switched })}
        />
        Switch in/out
      </label>
      <div className="connectors-row" role="radiogroup" aria-label="Arrangement">
        {ARRANGEMENTS.map(({ arr: a, label }) => {
          const checked = arr === a
          const basis = checked ? value.sides : nextLayout(value, { arrangement: a }).sides
          return (
            <button
              key={a}
              type="button"
              role="radio"
              className="connector-choice"
              aria-checked={checked}
              aria-label={label}
              title={label}
              onClick={() => !checked && apply({ arrangement: a })}
            >
              {picture(basis)}
            </button>
          )
        })}
      </div>
      <div className="connectors-row" role="radiogroup" aria-label="Sides">
        {(arr === 'opposite' ? OPPOSITE : SAME).map(({ sides, label }) => {
          const checked = value.sides === sides
          return (
            <button
              key={sides}
              type="button"
              role="radio"
              className="connector-choice"
              aria-checked={checked}
              aria-label={label}
              title={label}
              onClick={() => !checked && apply({ sides })}
            >
              {picture(sides)}
            </button>
          )
        })}
      </div>
    </div>
  )
}
