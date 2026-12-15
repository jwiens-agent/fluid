/**
 * Version 2 request types, kept for migration (PLAN 59.5, V2.1-T8). A v2
 * document is opened by `migrate.ts` (v2 → v3); nothing else builds or sends
 * this shape any more. v2 is described by
 * `schema/system-description.v2.schema.json`. The shapes that did not change
 * in v3 (points, connectors, junctions, pipes, source parameters) come from
 * `schema.ts`.
 */
import type { Color, Connectors, GridPoint, Junction, Pipe, SourceParameters } from './schema'
import type { CoilMode } from './schemaV3'

/** The schema version of a v2 request. */
export type SchemaVersion = 2
export const SCHEMA_VERSION: SchemaVersion = 2

export interface CoilParameters {
  /** Coil load, BTU/hr. Greater than 0. */
  load_btu_hr: number
  /** Design temperature difference, F. Greater than 0. */
  dt_f: number
  mode: CoilMode
}

interface ComponentBase {
  id: string
  name?: string
  position: GridPoint
  color?: Color
  connectors?: Connectors
}

export interface BoilerComponent extends ComponentBase {
  type: 'boiler'
  parameters: SourceParameters
}

export interface ChillerComponent extends ComponentBase {
  type: 'chiller'
  parameters: SourceParameters
}

export interface CoilComponent extends ComponentBase {
  type: 'coil'
  parameters: CoilParameters
}

export type Component = BoilerComponent | ChillerComponent | CoilComponent

/** The v2 request document. */
export interface SystemDescription {
  version: SchemaVersion
  components: Component[]
  nodes: Junction[]
  pipes: Pipe[]
}
