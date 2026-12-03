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
import { crossings, segments, type Segment } from '../model/geometry'
import type { SegmentRef } from '../model/routing'
import type { GridPoint, Pipe, SystemDescription } from '../model/schema'
import { pipeLabel } from '../results/format'
import { OPEN_END_MESSAGE, issueClass, issuesFor, openEnds } from '../results/issues'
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

/** Crossing positions (flow px along the segment axis) per pipe id and segment index, in either role. */
export type MarkMap = Map<string, Map<number, number[]>>

/** Half the arrowhead length, flow px: the arrow extends this far each side of its centre. */
const ARROW_HALF = 7

/** Crossings on each segment of each pipe, as a coordinate along that segment (vertical: y, horizontal: x). */
export function markMap(doc: Pick<SystemDescription, 'nodes' | 'pipes'>): MarkMap {
  const out: MarkMap = new Map()
  const add = (pipeId: string, seg: number, at: number) => {
    const bySeg = out.get(pipeId) ?? new Map<number, number[]>()
    const list = bySeg.get(seg) ?? []
    list.push(at)
    bySeg.set(seg, list)
    out.set(pipeId, bySeg)
  }
  for (const c of crossings(doc)) {
    add(c.vertical.pipeId, c.vertical.segment, c.point.y * GRID)
    add(c.horizontal.pipeId, c.horizontal.segment, c.point.x * GRID)
  }
  return out
}

export function gapMap(doc: Pick<SystemDescription, 'nodes' | 'pipes'>): GapMap {
  const out: GapMap = new Map()
  for (const c of crossings(doc)) {
    const bySeg = out.get(c.vertical.pipeId) ?? new Map<number, number[]>()
    const ys = bySeg.get(c.vertical.segment) ?? []
    const y = c.point.y * GRID
    if (!ys.includes(y)) ys.push(y) // coincident horizontal runs give one break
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

const segLen = (s: { from: GridPoint; to: GridPoint }) => Math.abs(s.to.x - s.from.x) + Math.abs(s.to.y - s.from.y)

/** Midpoint (flow px) of the longest segment of a route; the first one wins ties. */
export function labelPoint(route: readonly GridPoint[]): { x: number; y: number } {
  const all = segments(route)
  let best = all[0]
  for (const s of all) if (segLen(s) > segLen(best)) best = s
  return { x: ((best.from.x + best.to.x) / 2) * GRID, y: ((best.from.y + best.to.y) / 2) * GRID }
}

/** Where the arrow and result label of a pipe sit: a point (flow px) on a segment of the route. */
export interface ArrowSpot {
  x: number
  y: number
  segment: Segment
}

/**
 * Arrow position: the midpoint of the longest segment (PLAN 16.8), unless a
 * crossing break lies within `ARROW_HALF + CROSSING_GAP / 2` of it. The
 * nonconnection cue (P2-7) wins: the arrow slides along the same segment to
 * the nearest clear position, else the next-longest segment is tried, else
 * the midpoint of the longest is kept.
 */
export function arrowSpot(route: readonly GridPoint[], marks: Map<number, number[]> | undefined): ArrowSpot | null {
  const ordered = segments(route)
    .filter((s) => segLen(s) > 0)
    .sort((a, b) => segLen(b) - segLen(a)) // stable: the first wins ties
  if (ordered.length === 0) return null
  const clearance = ARROW_HALF + CROSSING_GAP / 2
  const at = (s: Segment, t: number): ArrowSpot =>
    s.horizontal ? { x: t, y: s.from.y * GRID, segment: s } : { x: s.from.x * GRID, y: t, segment: s }
  const bounds = (s: Segment) => {
    const a = (s.horizontal ? s.from.x : s.from.y) * GRID
    const b = (s.horizontal ? s.to.x : s.to.y) * GRID
    return { lo: Math.min(a, b) + ARROW_HALF, hi: Math.max(a, b) - ARROW_HALF, mid: (a + b) / 2 }
  }
  for (const s of ordered) {
    const { lo, hi, mid } = bounds(s)
    const cs = marks?.get(s.index) ?? []
    const clear = (t: number) => t >= lo && t <= hi && cs.every((c) => Math.abs(t - c) >= clearance)
    if (clear(mid)) return at(s, mid)
    const cands = cs.flatMap((c) => [c - clearance, c + clearance]).filter(clear)
    if (cands.length) return at(s, cands.reduce((m, t) => (Math.abs(t - mid) < Math.abs(m - mid) ? t : m)))
  }
  return at(ordered[0], bounds(ordered[0]).mid)
}

interface PipeViewProps {
  pipe: Pipe
  selected: boolean
  /** Index of the highlighted segment, or null. */
  active: number | null
  /** Crossing breaks in this pipe's vertical segments. */
  gaps?: Map<number, number[]>
  /** Crossings on each segment of this pipe, either role (keeps the arrow clear of them). */
  marks?: Map<number, number[]>
}

/** Visible overlays use butt caps so the whole `CROSSING_GAP` stays open at a break. */
const BUTT = { strokeLinecap: 'butt' } as const

const PipeView = memo(function PipeView({ pipe, selected, active, gaps, marks }: PipeViewProps) {
  const calc = useFluidStore((s) => s.result)
  const issues = useMemo(() => issuesFor(calc, pipe.id), [calc, pipe.id])
  const outline = issueClass(issues)
  const result = calc?.results[pipe.id]
  const ends = useMemo(() => openEnds({ pipes: [pipe] }), [pipe])
  // One tooltip on the pipe group, which the hit paths descend from: the open-end message
  // first, then the engine's issues (its pipe_open_end is the same fact, so it is not repeated).
  const tooltip = useMemo(() => {
    const engine = [...issues.errors, ...issues.warnings]
      .filter((i) => !(ends.length > 0 && i.code === 'pipe_open_end'))
      .map((i) => i.message)
    const all = [...(ends.length > 0 ? [OPEN_END_MESSAGE] : []), ...engine]
    return all.length ? all.join('\n') : undefined
  }, [issues, ends])
  const gapped = strokePath(pipe.route, gaps)
  const stroke = pipe.color ?? 'var(--pipe-default)'
  const spot = useMemo(() => (result ? arrowSpot(pipe.route, marks) : null), [result, pipe.route, marks])
  const at = spot
  // Direction along the segment the arrow sits on, as drawn (a to b); flipped when the engine says b_to_a.
  const flow = useMemo(() => {
    if (!result || result.kind !== 'pipe' || !spot) return null
    const best = spot.segment
    const sign = result.direction === 'a_to_b' ? 1 : -1
    return {
      dx: sign * Math.sign(best.to.x - best.from.x),
      dy: sign * Math.sign(best.to.y - best.from.y),
      horizontal: best.horizontal,
    }
  }, [result, spot])
  const activeGaps = active !== null ? gaps?.get(active) : undefined
  return (
    <g data-pipe-id={pipe.id} data-testid={`pipe-${pipe.id}`}>
      {tooltip && <title>{tooltip}</title>}
      {outline && <path className={`pipe-issue ${outline}`} d={gapped} style={BUTT} />}
      {selected && <path className="pipe-halo-outer" d={gapped} style={BUTT} />}
      {selected && <path className="pipe-halo" d={gapped} style={BUTT} />}
      {selected && active !== null && pipe.route[active + 1] && (
        <path
          className="pipe-halo-active"
          data-testid={`pipe-active-${pipe.id}`}
          d={strokePath(
            [pipe.route[active], pipe.route[active + 1]],
            activeGaps ? new Map([[0, activeGaps]]) : undefined,
          )}
          style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 10, strokeLinecap: 'butt' }}
        />
      )}
      <path className="pipe-path" d={strokePath(pipe.route, gaps)} style={{ stroke }} data-color={pipe.color ?? ''} />
      {segments(pipe.route).map((s, _i, all) => {
        // A square cap on the hit path of a segment that ends in an open end makes the whole
        // cap hoverable (a butt cap stops at the end point, the cap's centre).
        const capped = ends.some((o) => (o.end === 'a' && s.index === 0) || (o.end === 'b' && s.index === all.length - 1))
        return (
          <path
            key={s.index}
            className="pipe-hit"
            d={`M${px(s.from)} L${px(s.to)}`}
            data-pipe-id={pipe.id}
            data-segment={s.index}
            style={capped ? { strokeLinecap: 'square' } : undefined}
          />
        )
      })}
      {ends.map((o) => (
        <g key={o.end} className="pipe-open-end" data-testid={`open-end-${pipe.id}-${o.end}`} data-end={o.end}>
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
  const marks = useMemo(() => markMap(doc), [doc])
  return (
    <svg className="pipe-layer" data-testid="pipe-layer" width={1} height={1} overflow="visible">
      {doc.pipes.map((p) => (
        <PipeView
          key={p.id}
          pipe={p}
          selected={selected.has(p.id)}
          gaps={gaps.get(p.id)}
          marks={marks.get(p.id)}
          active={activeSegmentIndex(p, original.pipes.find((q) => q.id === p.id), activeSegment, gesture)}
        />
      ))}
    </svg>
  )
}
