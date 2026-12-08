/**
 * Connector layout changes (PLAN section 27.1, SPEC R12). Pure.
 *
 * `setConnectorLayout` changes the layout of components, swaps pipe ends when
 * the roles are switched, and cuts the end section of every pipe attached to a
 * connector that moved. Every result goes through the R-VALID gate
 * (`parseDrawing` after a JSON round trip); a refusal returns the input doc.
 */
import { parseDrawing } from './checkDrawing'
import { arrangementOf, canonicalConnectors, layoutOf, spotOffset } from './connectors'
import type { ConnectorSides, Layout } from './connectors'
import { makeComponent, makePipe } from './ops'
import type { Component, GridPoint, PipeEnd, PortName, SystemDescription } from './schema'

export type LayoutChange =
  | { switched: boolean }
  | { arrangement: 'opposite' | 'same' }
  | { sides: ConnectorSides }

export interface LayoutResult {
  doc: SystemDescription
  /** Pipe segments removed by cutting. */
  removed: number
  refused: boolean
}

export const NOTICE_LAYOUT_REFUSED = 'That change would make the drawing invalid.'

/** The message for `removed` cut segments, or null when nothing was cut. */
export function layoutNotice(removed: number): string | null {
  if (removed <= 0) return null
  return removed === 1
    ? 'Connector layout changed: 1 pipe section removed.'
    : `Connector layout changed: ${removed} pipe sections removed.`
}

export function nextLayout(old: Layout, change: LayoutChange): Layout {
  if ('switched' in change) return { sides: old.sides, switched: change.switched }
  if ('sides' in change) return { sides: change.sides, switched: old.switched }
  if (arrangementOf(old.sides) === change.arrangement) return old
  let sides: ConnectorSides
  if (change.arrangement === 'same') sides = old.sides === 'left-right' ? 'left' : 'top'
  else sides = old.sides === 'left' || old.sides === 'right' ? 'left-right' : 'top-bottom'
  return { sides, switched: old.switched }
}

const other = (p: PortName): PortName => (p === 'in' ? 'out' : 'in')

/**
 * Apply a layout change to the components among `ids`. Junctions, pipes and
 * unknown ids are ignored. Returns the same doc reference, `removed = 0` and
 * `refused = false` when nothing changes.
 */
export function setConnectorLayout(
  doc: SystemDescription,
  ids: readonly string[],
  change: LayoutChange,
): LayoutResult {
  const wanted = new Set(ids)
  const layouts = new Map<string, Layout>() // id -> new layout, changed components only
  for (const c of doc.components) {
    if (!wanted.has(c.id)) continue
    const old = layoutOf(c)
    const nw = nextLayout(old, change)
    if (nw.sides !== old.sides || nw.switched !== old.switched) layouts.set(c.id, nw)
  }
  if (layouts.size === 0) return { doc, removed: 0, refused: false }

  const moved = new Set<string>() // "id:port" of connectors whose spot changed
  const swapped = new Set<string>() // component ids whose roles switched
  for (const c of doc.components) {
    const nw = layouts.get(c.id)
    if (!nw) continue
    const old = layoutOf(c)
    if (nw.switched !== old.switched) swapped.add(c.id)
    if (nw.sides !== old.sides) {
      for (const p of ['in', 'out'] as const) {
        const a = spotOffset(old, p)
        const b = spotOffset(nw, p)
        if (a.dx !== b.dx || a.dy !== b.dy) moved.add(`${c.id}:${p}`)
      }
    }
  }

  let removed = 0
  const pipes: SystemDescription['pipes'] = []
  let pipesChanged = false
  for (const pipe of doc.pipes) {
    const isMoved = (e: PipeEnd | undefined): boolean =>
      e !== undefined && e.port !== undefined && moved.has(`${e.id}:${e.port}`)
    const swap = (e: PipeEnd | undefined): PipeEnd | undefined =>
      e !== undefined && e.port !== undefined && swapped.has(e.id) ? { id: e.id, port: other(e.port) } : e

    const cutA = isMoved(pipe.a)
    const cutB = isMoved(pipe.b)
    const na = swap(pipe.a)
    const nb = swap(pipe.b)
    if (!cutA && !cutB && na === pipe.a && nb === pipe.b) {
      pipes.push(pipe)
      continue
    }
    pipesChanged = true
    const n = pipe.route.length - 1
    const cuts = (cutA ? 1 : 0) + (cutB ? 1 : 0)
    if (cuts > 0 && n <= cuts) {
      removed += n
      continue // the whole pipe goes
    }
    let route: GridPoint[] = pipe.route
    removed += cuts
    if (cutA) route = route.slice(1)
    if (cutB) route = route.slice(0, -1)
    pipes.push(makePipe({ ...pipe, a: cutA ? undefined : na, b: cutB ? undefined : nb, route }))
  }

  const components: Component[] = doc.components.map((c) => {
    const nw = layouts.get(c.id)
    return nw ? makeComponent({ ...c, connectors: canonicalConnectors(nw) }) : c
  })
  const next: SystemDescription = {
    ...doc,
    version: doc.version,
    components,
    nodes: doc.nodes,
    pipes: pipesChanged ? pipes : doc.pipes,
  }
  if (!parseDrawing(JSON.parse(JSON.stringify(next))).ok) return { doc, removed: 0, refused: true }
  return { doc: next, removed, refused: false }
}
