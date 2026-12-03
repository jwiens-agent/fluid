/**
 * `PipeLayer.tsx`: every pipe as SVG in flow px (PLAN 16.1, 16.8), drawn
 * inside React Flow's `<ViewportPortal>`. The SVG root has
 * `pointer-events: none`. One stroke `<path>` per pipe follows its route; the
 * stroke is the pipe's colour or the theme's `--pipe-default`. Selection and
 * issues are halos drawn under the stroke. After Calculate each pipe carries
 * the v1 result label at the midpoint of its longest segment.
 *
 * Each straight segment has a transparent hit path (P2-T13, the only part
 * that takes pointer events) and the active segment of a selected pipe gets
 * a thicker halo. P2-T14 adds the crossing breaks, open-end caps and arrowheads.
 */
import { memo, useMemo } from 'react'
import { GRID } from '../model/defaults'
import { crossings, segments } from '../model/geometry'
import type { SegmentRef } from '../model/routing'
import type { GridPoint, Pipe, SystemDescription } from '../model/schema'
import { pipeLabel } from '../results/format'
import { OPEN_END_MESSAGE, issueClass, issueTooltip, issuesFor, openEnds } from '../results/issues'
import { selectShownDoc, useFluidStore, type Gesture } from '../store'
import { movedSegmentIndex } from './select/segmentGestures'

const px = (p: GridPoint): string => `${p.x * GRID} ${p.y * GRID}`

/** SVG path data of a route, in flow px. */
export function routePath(route: readonly GridPoint[]): string {
  return route.map((p, i) => `${i === 0 ? 'M' : 'L'}${px(p)}`).join(' ')
}

/** Length of the line break drawn in the vertical pipe at a crossing (E13), flow px. */
export const CROSSING_GAP = 12

/** Crossing y positions (flow px) per pipe id and vertical segment index. */
export type GapMap = Map<string, Map<number, number[]>>

export function gapMap(doc: Pick<SystemDescription, 'nodes' | 'pipes'>): GapMap {
  const out: GapMap = new Map()
  for (const c of crossings(doc)) {
    const bySeg = out.get(c.vertical.pipeId) ?? new Map<number, number[]>()
    const ys = bySeg.get(c.vertical.segment) ?? []
    ys.push(c.point.y * GRID)
    bySeg.set(c.vertical.segment, ys)
    out.set(c.vertical.pipeId, bySeg)
  }
  return out
}

/**
 * Stroke path of a route with a `CROSSING_GAP` px break in each crossed
 * vertical segment (PLAN 16.8): the segment is drawn as two pieces.
 */
export function strokePath(route: readonly GridPoint[], gaps: Map<number, number[]> | undefined): string {
  if (!gaps || gaps.size === 0) return routePath(route)
  const half = CROSSING_GAP / 2
  let d = ''
  segments(route).forEach((s) => {
    if (s.index === 0) d += `M${px(s.from)}`
    const ys = gaps.get(s.index)
    if (ys) {
      const x = s.from.x * GRID
      const dir = s.to.y >= s.from.y ? 1 : -1
      for (const y of [...ys].sort((a, b) => dir * (a - b))) {
        d += ` L${x} ${y - dir * half} M${x} ${y + dir * half}`
      }
    }
    d += ` L${px(s.to)}`
  })
  return d
}

/** Arrowhead polygon (flow px) at `at`, pointing along the unit vector (dx, dy). */
function arrowPoints(at: { x: number; y: number }, dx: number, dy: number): string {
  const L = 7
  const W = 4.5
  const tip = { x: at.x + dx * L, y: at.y + dy * L }
  const base = { x: at.x - dx * L, y: at.y - dy * L }
  return `${tip.x},${tip.y} ${base.x - dy * W},${base.y + dx * W} ${base.x + dy * W},${base.y - dx * W}`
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
  /** Index of the highlighted segment, or null. */
  active: number | null
  /** Crossing breaks in this pipe's vertical segments. */
  gaps?: Map<number, number[]>
}

const PipeView = memo(function PipeView({ pipe, selected, active, gaps }: PipeViewProps) {
  const calc = useFluidStore((s) => s.result)
  const issues = useMemo(() => issuesFor(calc, pipe.id), [calc, pipe.id])
  const outline = issueClass(issues)
  const tooltip = issueTooltip(issues)
  const result = calc?.results[pipe.id]
  const d = routePath(pipe.route)
  const stroke = pipe.color ?? 'var(--pipe-default)'
  const at = result ? labelPoint(pipe.route) : null
  const ends = useMemo(() => openEnds({ pipes: [pipe] }), [pipe])
  // Direction of the longest segment as drawn (a to b); flipped when the engine says b_to_a.
  const flow = useMemo(() => {
    if (!result || result.kind !== 'pipe') return null
    const segs = segments(pipe.route)
    const len = (s: { from: GridPoint; to: GridPoint }) => Math.abs(s.to.x - s.from.x) + Math.abs(s.to.y - s.from.y)
    let best = segs[0]
    for (const s of segs) if (len(s) > len(best)) best = s
    if (!best) return null
    const sign = result.direction === 'a_to_b' ? 1 : -1
    return {
      dx: sign * Math.sign(best.to.x - best.from.x),
      dy: sign * Math.sign(best.to.y - best.from.y),
      horizontal: best.horizontal,
    }
  }, [result, pipe.route])
  return (
    <g data-pipe-id={pipe.id} data-testid={`pipe-${pipe.id}`}>
      {tooltip && <title>{tooltip}</title>}
      {outline && <path className={`pipe-issue ${outline}`} d={d} />}
      {selected && <path className="pipe-halo-outer" d={d} />}
      {selected && <path className="pipe-halo" d={d} />}
      {selected && active !== null && pipe.route[active + 1] && (
        <path
          className="pipe-halo-active"
          data-testid={`pipe-active-${pipe.id}`}
          d={`M${px(pipe.route[active])} L${px(pipe.route[active + 1])}`}
          style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 10, strokeLinecap: 'square' }}
        />
      )}
      <path className="pipe-path" d={strokePath(pipe.route, gaps)} style={{ stroke }} data-color={pipe.color ?? ''} />
      {segments(pipe.route).map((s) => (
        <path
          key={s.index}
          className="pipe-hit"
          d={`M${px(s.from)} L${px(s.to)}`}
          data-pipe-id={pipe.id}
          data-segment={s.index}
        />
      ))}
      {ends.map((o) => (
        <g key={o.end} className="pipe-open-end" data-testid={`open-end-${pipe.id}-${o.end}`} data-end={o.end}>
          <title>{OPEN_END_MESSAGE}</title>
          <circle
            cx={o.point.x * GRID}
            cy={o.point.y * GRID}
            r={5}
            style={{ fill: 'none', stroke: 'var(--error)', strokeWidth: 2 }}
          />
        </g>
      ))}
      {flow && at && (
        <polygon
          className="pipe-arrow"
          data-testid={`pipe-arrow-${pipe.id}`}
          data-direction={result?.kind === 'pipe' ? result.direction : ''}
          points={arrowPoints(at, flow.dx, flow.dy)}
          style={{ fill: stroke, stroke: 'var(--label-halo)', strokeWidth: 1, pointerEvents: 'none' }}
        />
      )}
      {result && at && (
        <text
          className="pipe-label"
          x={flow && !flow.horizontal ? at.x + 12 : at.x}
          y={flow && flow.horizontal ? at.y - 12 : at.y}
          textAnchor={flow && !flow.horizontal ? 'start' : 'middle'}
          dominantBaseline="central"
        >
          {result.kind === 'pipe' ? pipeLabel(result) : ''}
        </text>
      )}
    </g>
  )
})

/**
 * Index of the highlighted segment of `shown` (the route as drawn). While a
 * segment drag runs, the route may have a jog or merged runs, so the
 * highlight follows the dragged segment found in the previewed route.
 */
export function activeSegmentIndex(
  shown: Pipe,
  original: Pipe | undefined,
  active: SegmentRef | null,
  gesture: Gesture | null,
): number | null {
  if (!active || active.pipeId !== shown.id) return null
  if (gesture?.kind !== 'segment' || gesture.ref.pipeId !== shown.id) return active.index
  const a = original?.route[gesture.ref.index]
  const b = original?.route[gesture.ref.index + 1]
  if (!a || !b) return null
  const horizontal = a.y === b.y
  const lo = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y)
  const hi = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y)
  const moved = movedSegmentIndex(shown.route, horizontal, (horizontal ? a.y : a.x) + gesture.offset, lo, hi)
  if (moved >= 0) return moved
  // A refused offset previews the unchanged route.
  const same = movedSegmentIndex(shown.route, horizontal, horizontal ? a.y : a.x, lo, hi)
  return same >= 0 ? same : null
}

export function PipeLayer() {
  const doc: SystemDescription = useFluidStore(selectShownDoc)
  const original = useFluidStore((s) => s.doc)
  const selection = useFluidStore((s) => s.selection)
  const activeSegment = useFluidStore((s) => s.activeSegment)
  const gesture = useFluidStore((s) => s.gesture)
  const selected = useMemo(() => new Set(selection), [selection])
  const gaps = useMemo(() => gapMap(doc), [doc])
  return (
    <svg className="pipe-layer" data-testid="pipe-layer" width={1} height={1} overflow="visible">
      {doc.pipes.map((p) => (
        <PipeView
          key={p.id}
          pipe={p}
          selected={selected.has(p.id)}
          gaps={gaps.get(p.id)}
          active={activeSegmentIndex(p, original.pipes.find((q) => q.id === p.id), activeSegment, gesture)}
        />
      ))}
    </svg>
  )
}
