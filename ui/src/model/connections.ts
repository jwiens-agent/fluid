/**
 * Connection rules for `isValidConnection` (section 6 of `docs/PLAN.md`):
 * source must be a component `out` or a junction; target must be a
 * component `in` or a junction; no self-connections; a component port with
 * an existing pipe rejects a second one; no duplicate pipe between the same
 * endpoints. Pure: no React Flow runtime needed.
 *
 * Junction handles are not checked (a junction has no ports); any handle id,
 * or none, is accepted for a junction.
 */
export interface ConnNode {
  id: string
  type?: string
}

export interface ConnEdge {
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

export interface ConnCandidate {
  source: string | null
  target: string | null
  sourceHandle?: string | null
  targetHandle?: string | null
}

export function isValidConnection(
  c: ConnCandidate,
  nodes: readonly ConnNode[],
  edges: readonly ConnEdge[],
): boolean {
  if (!c.source || !c.target) return false
  if (c.source === c.target) return false
  const src = nodes.find((n) => n.id === c.source)
  const dst = nodes.find((n) => n.id === c.target)
  if (!src || !dst) return false

  const sh = c.sourceHandle ?? null
  const th = c.targetHandle ?? null
  const srcIsJ = src.type === 'junction'
  const dstIsJ = dst.type === 'junction'
  if (!srcIsJ && sh !== 'out') return false
  if (!dstIsJ && th !== 'in') return false

  for (const e of edges) {
    const esh = e.sourceHandle ?? null
    const eth = e.targetHandle ?? null
    // A component port takes at most one pipe.
    if (!srcIsJ && e.source === c.source && esh === sh) return false
    if (!dstIsJ && e.target === c.target && eth === th) return false
    // No duplicate pipe between the same directed endpoints. Handles are
    // visual only at junctions, so compare node ids; component handles are
    // already fixed by direction (out/in).
    if (e.source === c.source && e.target === c.target) return false
  }
  return true
}
