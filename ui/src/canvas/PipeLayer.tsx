/**
 * `PipeLayer.tsx`: every pipe as SVG in flow px (PLAN 16.1, 16.8), drawn
 * inside React Flow's `<ViewportPortal>`. The SVG root has
 * `pointer-events: none`. One stroke `<path>` per pipe follows its route; the
 * stroke is the pipe's colour or the theme's `--pipe-default`. Selection and
 * issues are halos drawn under the stroke. After Calculate each pipe carries
 * the v1 result label at the midpoint of its longest segment.
 *
 * P2-T13 adds the segment hit paths here and P2-T14 the crossings, open-end
 * caps and arrowheads.
 */
import { memo, useMemo } from 'react'
import { GRID } from '../model/defaults'
import { segments } from '../model/geometry'
import type { GridPoint, Pipe, SystemDescription } from '../model/schema'
import { pipeLabel } from '../results/format'
import { issueClass, issueTooltip, issuesFor } from '../results/issues'
import { selectShownDoc, useFluidStore } from '../store'

const px = (p: GridPoint): string => `${p.x * GRID} ${p.y * GRID}`

/** SVG path data of a route, in flow px. */
export function routePath(route: readonly GridPoint[]): string {
  return route.map((p, i) => `${i === 0 ? 'M' : 'L'}${px(p)}`).join(' ')
}

/** Midpoint (flow px) of the longest segment of a route; the first one wins ties. */
export function labelPoint(route: readonly GridPoint[]): { x: number; y: number } {
  const len = (s: { from: GridPoint; to: GridPoint }) => Math.abs(s.to.x - s.from.x) + Math.abs(s.to.y - s.from.y)
  const all = segments(route)
  let best = all[0]
  for (const s of all) if (len(s) > len(best)) best = s
  return { x: ((best.from.x + best.to.x) / 2) * GRID, y: ((best.from.y + best.to.y) / 2) * GRID }
}

interface PipeViewProps {
  pipe: Pipe
  selected: boolean
}

const PipeView = memo(function PipeView({ pipe, selected }: PipeViewProps) {
  const calc = useFluidStore((s) => s.result)
  const issues = useMemo(() => issuesFor(calc, pipe.id), [calc, pipe.id])
  const outline = issueClass(issues)
  const tooltip = issueTooltip(issues)
  const result = calc?.results[pipe.id]
  const d = routePath(pipe.route)
  const stroke = pipe.color ?? 'var(--pipe-default)'
  const at = result ? labelPoint(pipe.route) : null
  return (
    <g data-pipe-id={pipe.id} data-testid={`pipe-${pipe.id}`}>
      {tooltip && <title>{tooltip}</title>}
      {outline && <path className={`pipe-issue ${outline}`} d={d} />}
      {selected && <path className="pipe-halo-outer" d={d} />}
      {selected && <path className="pipe-halo" d={d} />}
      <path className="pipe-path" d={d} style={{ stroke }} data-color={pipe.color ?? ''} />
      {segments(pipe.route).map((s) => (
        <path
          key={s.index}
          className="pipe-hit"
          d={`M${px(s.from)} L${px(s.to)}`}
          data-pipe-id={pipe.id}
          data-segment={s.index}
        />
      ))}
      {result && at && (
        <text className="pipe-label" x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central">
          {result.kind === 'pipe' ? pipeLabel(result) : ''}
        </text>
      )}
    </g>
  )
})

export function PipeLayer() {
  const doc: SystemDescription = useFluidStore(selectShownDoc)
  const selection = useFluidStore((s) => s.selection)
  const selected = useMemo(() => new Set(selection), [selection])
  return (
    <svg className="pipe-layer" data-testid="pipe-layer" width={1} height={1} overflow="visible">
      {doc.pipes.map((p) => (
        <PipeView key={p.id} pipe={p} selected={selected.has(p.id)} />
      ))}
    </svg>
  )
}
