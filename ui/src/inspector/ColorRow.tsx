/** `ColorRow.tsx`: the Inspector colour row, shared by the single, count and same-type views. */
import { useFluidStore } from '../store'
import { SWATCHES } from '../theme/colors'

/** Colour row: 8 swatches + Default, applied to `ids` (one undo step). */
export function ColorRow({ ids, current }: { ids: string[]; current?: string | null }) {
  const setColor = useFluidStore((s) => s.setColor)
  return (
    <div className="inspector-field" role="group" aria-label="Colour">
      <span className="inspector-label">Colour</span>
      <div className="swatch-row">
        {SWATCHES.map((sw) => (
          <button
            key={sw.name}
            type="button"
            className="swatch"
            title={sw.name}
            aria-label={sw.name}
            aria-pressed={current === sw.value}
            style={{ background: sw.value }}
            onClick={() => setColor(ids, sw.value)}
          />
        ))}
        <button
          type="button"
          className="swatch-default"
          aria-pressed={current === undefined}
          onClick={() => setColor(ids, null)}
        >
          Default
        </button>
      </div>
    </div>
  )
}
