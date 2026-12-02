/**
 * `serialize`/`deserialize` between React Flow state and the
 * `SystemDescription` contract (section 6 of `docs/PLAN.md`). This one pure
 * function feeds the JSON view, localStorage and Calculate, so all three
 * always agree. Positions are snapped to the 20 px grid in both directions.
 */
import type { Edge, Node } from '@xyflow/react'
import { GRID } from './defaults'
import type { CoilParameters, SourceParameters } from './schema'
import type { Position } from './schemaV1'
import {
  SCHEMA_VERSION,
  type Component,
  type Junction,
  type Pipe,
  type SystemDescription,
} from './schemaV1'

// `type` is made required so the union is discriminated (React Flow's is optional).
export type BoilerNode = Node<{ name?: string; parameters: SourceParameters }, 'boiler'> & {
  type: 'boiler'
}
export type ChillerNode = Node<{ name?: string; parameters: SourceParameters }, 'chiller'> & {
  type: 'chiller'
}
export type CoilNode = Node<{ name?: string; parameters: CoilParameters }, 'coil'> & {
  type: 'coil'
}
export type JunctionNode = Node<{ name?: string }, 'junction'> & { type: 'junction' }
export type FluidNode = BoilerNode | ChillerNode | CoilNode | JunctionNode
export type PipeEdge = Edge<{ name?: string }>

/** Snap one coordinate to the grid (never returns -0). */
export function snap(v: number): number {
  return Math.round(v / GRID) * GRID + 0
}

export function snapPosition(p: Position): Position {
  return { x: snap(p.x), y: snap(p.y) }
}

function withName<T extends object>(o: T, name: string | undefined): T & { name?: string } {
  return name === undefined || name === '' ? o : { ...o, name }
}

export function serialize(
  nodes: readonly FluidNode[],
  edges: readonly PipeEdge[],
): SystemDescription {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const components: Component[] = []
  const junctions: Junction[] = []
  for (const n of nodes) {
    const position = snapPosition(n.position)
    if (n.type === 'coil') {
      components.push(
        withName(
          { id: n.id, type: 'coil', position, parameters: { ...n.data.parameters } },
          n.data.name,
        ),
      )
    } else if (n.type === 'boiler' || n.type === 'chiller') {
      components.push(
        withName(
          { id: n.id, type: n.type, position, parameters: { ...n.data.parameters } },
          n.data.name,
        ),
      )
    } else {
      junctions.push(withName({ id: n.id, position }, n.data.name))
    }
  }
  const pipes: Pipe[] = edges.map((e) => {
    const from = byId.get(e.source)?.type === 'junction' ? { id: e.source } : { id: e.source, port: 'out' as const }
    const to = byId.get(e.target)?.type === 'junction' ? { id: e.target } : { id: e.target, port: 'in' as const }
    return withName({ id: e.id, from, to }, e.data?.name)
  })
  return { version: SCHEMA_VERSION, components, nodes: junctions, pipes }
}

export function deserialize(doc: SystemDescription): { nodes: FluidNode[]; edges: PipeEdge[] } {
  const nodes: FluidNode[] = []
  for (const c of doc.components) {
    const base = { id: c.id, position: snapPosition(c.position) }
    const data = c.name === undefined ? {} : { name: c.name }
    if (c.type === 'coil') {
      nodes.push({ ...base, type: 'coil', data: { ...data, parameters: { ...c.parameters } } })
    } else {
      nodes.push({ ...base, type: c.type, data: { ...data, parameters: { ...c.parameters } } })
    }
  }
  for (const j of doc.nodes) {
    nodes.push({
      id: j.id,
      type: 'junction',
      position: snapPosition(j.position),
      data: j.name === undefined ? {} : { name: j.name },
    })
  }
  const edges: PipeEdge[] = doc.pipes.map((p) => ({
    id: p.id,
    source: p.from.id,
    target: p.to.id,
    sourceHandle: p.from.port ?? null,
    targetHandle: p.to.port ?? null,
    data: p.name === undefined ? {} : { name: p.name },
  }))
  return { nodes, edges }
}
