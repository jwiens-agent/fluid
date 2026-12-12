/**
 * `ConnectorsGroup.tsx`: the Inspector's Connectors group (PLAN 27.2, SPEC R12).
 * It derives shared or mixed values from the components among `ids`, so the
 * multi-edit view (P3-T9) can reuse it unchanged. Every click is one
 * `setConnectorLayout` call, which is one undo step.
 */
import { useEffect, useRef } from 'react'
import { useFluidStore } from '../store'
import { viewDoc } from '../model/views'
import { arrangementOf, layoutOf, type ConnectorSides, type Layout } from '../model/connectors'
import type { LayoutChange } from '../model/layout'
import { ConnectorPicture } from './ConnectorPicture'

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

/** The sides an arrangement change produces from `sides` (same rule as the operation). */
function sidesAfterArrangement(sides: ConnectorSides, arr: 'opposite' | 'same'): ConnectorSides {
  if (arrangementOf(sides) === arr) return sides
  if (arr === 'same') return sides === 'left-right' ? 'left' : 'top'
  return sides === 'left' || sides === 'right' ? 'left-right' : 'top-bottom'
}

export function ConnectorsGroup({ ids }: { ids: readonly string[] }) {
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  const setLayout = useFluidStore((s) => s.setConnectorLayout)
  const want = new Set(ids)
  const layouts: Layout[] = viewDoc(doc, view).components.filter((c) => want.has(c.id)).map(layoutOf)
  const checkRef = useRef<HTMLInputElement>(null)

  const allSwitched = layouts.length > 0 && layouts.every((l) => l.switched)
  const noneSwitched = layouts.every((l) => !l.switched)
  const mixedSwitch = !allSwitched && !noneSwitched
  useEffect(() => {
    if (checkRef.current) checkRef.current.indeterminate = mixedSwitch
  })

  if (layouts.length === 0) return null

  const sharedSides = layouts.every((l) => l.sides === layouts[0].sides) ? layouts[0].sides : null
  const arrs = new Set(layouts.map((l) => arrangementOf(l.sides)))
  const sharedArr = arrs.size === 1 ? [...arrs][0] : null
  const switchedForPictures: boolean | null = mixedSwitch ? null : allSwitched

  const picture = (sides: ConnectorSides) => (
    <ConnectorPicture
      sides={sides}
      layout={switchedForPictures === null ? null : { sides, switched: switchedForPictures }}
    />
  )
  const apply = (change: LayoutChange) => setLayout([...ids], change)

  return (
    <div className="inspector-field connectors-group" role="group" aria-label="Connectors">
      <span className="inspector-label">Connectors</span>
      <label className="connectors-switch">
        <input
          ref={checkRef}
          type="checkbox"
          checked={allSwitched}
          onChange={() => apply({ switched: mixedSwitch ? true : !allSwitched })}
        />
        Switch in/out
      </label>
      <div className="connectors-row" role="radiogroup" aria-label="Arrangement">
        {ARRANGEMENTS.map(({ arr, label }) => {
          const checked = sharedArr === arr
          const basis = sharedSides ?? (arr === 'same' ? 'left' : 'left-right')
          return (
            <button
              key={arr}
              type="button"
              role="radio"
              className="connector-choice"
              aria-checked={checked}
              aria-label={label}
              title={label}
              onClick={() => !checked && apply({ arrangement: arr })}
            >
              {picture(sidesAfterArrangement(basis, arr))}
            </button>
          )
        })}
      </div>
      {sharedArr !== null && (
        <div className="connectors-row" role="radiogroup" aria-label="Sides">
          {(sharedArr === 'opposite' ? OPPOSITE : SAME).map(({ sides, label }) => {
            const checked = sharedSides === sides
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
      )}
    </div>
  )
}
