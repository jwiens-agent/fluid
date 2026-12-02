/**
 * Version 1 request types, moved unchanged from the original `schema.ts`.
 * The v1 UI still builds and sends this shape; the v2 types live in
 * `schema.ts`. v1 is described by `schema/system-description.v1.schema.json`
 * (`docs/SCHEMA.md`, "Version 1"). Result and issue types are shared and
 * come from `schema.ts`. Phase 2 (P2-T5) migrates v1 documents to v2.
 */
import type { CoilParameters, SourceParameters } from './schema'

/** A canvas point in pixels. */
export interface Position {
  x: number
  y: number
}

/** The schema version of a v1 request. */
export type SchemaVersion = 1
export const SCHEMA_VERSION: SchemaVersion = 1

interface ObjectBase {
  /** `^[A-Za-z][A-Za-z0-9_-]{0,63}$`, unique across components, nodes and pipes. */
  id: string
  /** Optional display label, up to 64 characters. */
  name?: string
  /** Canvas position in pixels. */
  position: Position
}

export interface BoilerComponent extends ObjectBase {
  type: 'boiler'
  parameters: SourceParameters
}

export interface ChillerComponent extends ObjectBase {
  type: 'chiller'
  parameters: SourceParameters
}

export interface CoilComponent extends ObjectBase {
  type: 'coil'
  parameters: CoilParameters
}

export type Component = BoilerComponent | ChillerComponent | CoilComponent

/** A junction. No ports, no parameters. */
export type Junction = ObjectBase

/** Where a pipe starts: a component `out` port, or a junction (no port). */
export interface FromEndpoint {
  id: string
  port?: 'out'
}

/** Where a pipe ends: a component `in` port, or a junction (no port). */
export interface ToEndpoint {
  id: string
  port?: 'in'
}

export interface Pipe {
  id: string
  name?: string
  from: FromEndpoint
  to: ToEndpoint
}

/** The v1 request document sent to the engine. */
export interface SystemDescription {
  version: SchemaVersion
  components: Component[]
  nodes: Junction[]
  pipes: Pipe[]
}
