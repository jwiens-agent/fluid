/**
 * v1 → v2 document migration (PLAN 14.5, E6). Pure. v1 positions are pixels
 * (component = top-left, junction = centre); v2 is grid units with component
 * positions at the box centre, and every pipe gets a stored orthogonal route.
 */
import { anchorOf, defaultRoute } from './geometry'
import type { Component, Junction, Pipe, PipeEnd, SystemDescription } from './schema'
import type { SystemDescription as SystemDescriptionV1 } from './schemaV1'

const PX = 20

/** Thrown when a pipe end refers to an id that is not in the document. */
export class MigrationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MigrationError'
  }
}

function grid(px: number, offset: number): number {
  return Math.round(px / PX) + offset + 0 // `+ 0`: never write -0
}

/** Migrate a v1 document. Throws `MigrationError` on a broken reference. */
export function migrateV1(v1: SystemDescriptionV1): SystemDescription {
  const components = v1.components.map((c): Component => {
    // Key order is the model's: id, type, name, color, position, parameters.
    const out = {
      id: c.id,
      type: c.type,
      ...(c.name !== undefined ? { name: c.name } : {}),
      position: { x: grid(c.position.x, 2), y: grid(c.position.y, 1) },
      parameters: { ...c.parameters },
    }
    return out as Component
  })
  const nodes = v1.nodes.map(
    (n): Junction => ({
      id: n.id,
      ...(n.name !== undefined ? { name: n.name } : {}),
      position: { x: grid(n.position.x, 0), y: grid(n.position.y, 0) },
    }),
  )
  const partial = { components, nodes }
  const pipes = v1.pipes.map((p): Pipe => {
    const a: PipeEnd = { id: p.from.id, ...(p.from.port ? { port: p.from.port } : {}) }
    const b: PipeEnd = { id: p.to.id, ...(p.to.port ? { port: p.to.port } : {}) }
    const pa = anchorOf(partial, a)
    const pb = anchorOf(partial, b)
    if (!pa) throw new MigrationError(`Pipe ${p.id}'s start ${p.from.id} cannot be placed: no such connector or junction.`)
    if (!pb) throw new MigrationError(`Pipe ${p.id}'s end ${p.to.id} cannot be placed: no such connector or junction.`)
    return {
      id: p.id,
      ...(p.name !== undefined ? { name: p.name } : {}),
      a,
      b,
      route: defaultRoute(pa, pb),
    }
  })
  return { version: 2, components, nodes, pipes }
}
