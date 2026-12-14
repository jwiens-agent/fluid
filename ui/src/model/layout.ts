/**
 * Connector layout changes (PLAN section 27.1, SPEC R12, R26.2, 70.3.4). Pure.
 *
 * `setConnectorLayout` changes the layout of components. It never removes a
 * pipe or duct section: every route stays where it is, and the geometric pass
 * (R30) re-derives which ends are connected, so an end whose connector moved
 * away becomes an open end. Every result goes through the R-VALID gate
 * (`parseDrawing` after a JSON round trip); a refusal returns the input doc.
 */
import { reopens, settle } from './lens'
import { arrangementOf, canonicalConnectors, layoutOf } from './connectors'
import type { ConnectorSides, Layout } from './connectors'
import { makeComponent } from './ops'
import type { Component, SystemDescription } from './schema'

export type LayoutChange =
  | { switched: boolean }
  | { arrangement: 'opposite' | 'same' }
  | { sides: ConnectorSides }

export interface LayoutResult {
  doc: SystemDescription
  refused: boolean
}

export const NOTICE_LAYOUT_REFUSED = 'That change would make the drawing invalid.'

export function nextLayout(old: Layout, change: LayoutChange): Layout {
  if ('switched' in change) return { sides: old.sides, switched: change.switched }
  if ('sides' in change) return { sides: change.sides, switched: old.switched }
  if (arrangementOf(old.sides) === change.arrangement) return old
  let sides: ConnectorSides
  if (change.arrangement === 'same') sides = old.sides === 'left-right' ? 'left' : 'top'
  else sides = old.sides === 'left' || old.sides === 'right' ? 'left-right' : 'top-bottom'
  return { sides, switched: old.switched }
}

/**
 * Apply a layout change to the components among `ids`. Junctions, pipes and
 * unknown ids are ignored. Returns the same doc reference and `refused = false`
 * when nothing changes.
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
  if (layouts.size === 0) return { doc, refused: false }

  const components: Component[] = doc.components.map((c) => {
    const nw = layouts.get(c.id)
    return nw ? makeComponent({ ...c, connectors: canonicalConnectors(nw) }) : c
  })
  const next = settle({ ...doc, version: doc.version, components })
  if (!reopens(next)) return { doc, refused: true }
  return { doc: next, refused: false }
}
