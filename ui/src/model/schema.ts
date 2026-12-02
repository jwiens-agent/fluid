/**
 * TypeScript mirror of the JSON Schema contract in `schema/` (section 2 of
 * `docs/PLAN.md`, documented in `docs/SCHEMA.md`). The JSON Schemas are the
 * source of truth; `schema.test.ts` checks every shared fixture against them
 * with ajv, and checks the constants below against the schema enums.
 */

/** The only schema version of both documents. */
export type SchemaVersion = 1
export const SCHEMA_VERSION: SchemaVersion = 1

// ---------------------------------------------------------------- request

export type ComponentType = 'boiler' | 'chiller' | 'coil'
export type CoilMode = 'heating' | 'cooling'
export type PortName = 'in' | 'out'

export interface Position {
  x: number
  y: number
}

export interface SourceParameters {
  /** Supply water temperature, F. 32 to 250. */
  supply_temp_f: number
}

export interface CoilParameters {
  /** Coil load, BTU/hr. Greater than 0. */
  load_btu_hr: number
  /** Design temperature difference, F. Greater than 0. */
  dt_f: number
  mode: CoilMode
}

interface ObjectBase {
  /** `^[A-Za-z][A-Za-z0-9_-]{0,63}$`, unique across components, nodes and pipes. */
  id: string
  /** Optional display label, up to 64 characters. */
  name?: string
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

/** The request document sent to the engine. */
export interface SystemDescription {
  version: SchemaVersion
  components: Component[]
  nodes: Junction[]
  pipes: Pipe[]
}

// ---------------------------------------------------------------- result

export const ERROR_CODES = [
  'schema_violation',
  'unsupported_version',
  'empty_system',
  'duplicate_id',
  'invalid_parameter',
  'unknown_reference',
  'invalid_port',
  'invalid_pipe',
  'port_unconnected',
  'port_multiple_pipes',
  'node_no_inlet',
  'node_no_outlet',
  'no_source',
  'flow_undetermined',
  'flow_conflict',
  'reverse_flow',
  'zero_flow',
  'temperature_out_of_range',
  'not_converged',
  'internal_error',
] as const

export const WARNING_CODES = ['mode_conflict', 'source_load_reversed', 'series_dt_adjusted'] as const

export type ErrorCode = (typeof ERROR_CODES)[number]
export type WarningCode = (typeof WARNING_CODES)[number]
export type IssueCode = ErrorCode | WarningCode

export interface Issue<C extends IssueCode = IssueCode> {
  code: C
  /** One plain-English sentence naming the object and what to fix. Show verbatim. */
  message: string
  /** Object to highlight, or null for a system-level issue. */
  object_id: string | null
  /** Dotted path within that object (for example `parameters.dt_f`), or null. */
  field: string | null
  related_ids: string[]
}

export interface ComponentResult {
  kind: ComponentType
  mass_flow_lb_hr: number
  gpm: number
  /** A source's return temperature. */
  inlet_temp_f: number
  outlet_temp_f: number
  load_btu_hr: number
}

export interface JunctionResult {
  kind: 'junction'
  mass_flow_lb_hr: number
  temp_f: number
}

export interface PipeResult {
  kind: 'pipe'
  mass_flow_lb_hr: number
  gpm: number
  temp_f: number
}

export type ObjectResult = ComponentResult | JunctionResult | PipeResult

/** The response document. The body of every API response has this shape. */
export interface CalculationResult {
  version: SchemaVersion
  status: 'ok' | 'invalid'
  /** Keyed by object id. Empty when status is `invalid`. */
  results: Record<string, ObjectResult>
  errors: Issue<ErrorCode>[]
  warnings: Issue<WarningCode>[]
}
