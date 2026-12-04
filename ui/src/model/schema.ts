/**
 * TypeScript mirror of the version 2 JSON Schema contract in `schema/`
 * (section 14 of `docs/PLAN.md`, documented in `docs/SCHEMA.md`). The JSON
 * Schemas are the source of truth; `schema.v2.test.ts` checks every shared v2
 * fixture against them with ajv, and checks the constants below against the
 * schema enums. The v1 request types are in `schemaV1.ts`; result and issue
 * types are shared by both versions and live here.
 */

/** The current schema version of both documents. */
export type SchemaVersion = 2
export const SCHEMA_VERSION: SchemaVersion = 2

// ---------------------------------------------------------------- request

export type ComponentType = 'boiler' | 'chiller' | 'coil'
export type CoilMode = 'heating' | 'cooling'
export type PortName = 'in' | 'out'

/**
 * A point in integer grid coordinates, 1 unit = 20 px, −1,000,000…1,000,000.
 * A component's position is the centre of its 4x2-cell box; a junction's is
 * its grid point.
 */
export interface GridPoint {
  x: number
  y: number
}

/** `#rrggbb`, lowercase. Absent on an object means the theme default. */
export type Color = string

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
  /** Grid point (components: box centre). */
  position: GridPoint
}

/** The six connector layouts (PLAN 24.2). Mirrors `CONNECTOR_SIDES` in `connectors.ts`. */
export type ConnectorSides = 'left-right' | 'top-bottom' | 'top' | 'right' | 'bottom' | 'left'

/** Optional connector layout. Absent means `left-right`, not switched. */
export interface Connectors {
  sides: ConnectorSides
  /** Written only when true. */
  switched?: boolean
}

interface ComponentBase extends ObjectBase {
  /** Optional colour. The engine ignores it. */
  color?: Color
  /** Optional connector layout. Omitted for the default layout. */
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

/** A junction. No ports, no parameters, no colour. */
export type Junction = ObjectBase

/**
 * One end of a pipe. `port` is required on a component end (either port) and
 * absent on a junction end. The ends `a` and `b` have no flow meaning.
 */
export interface PipeEnd {
  id: string
  port?: PortName
}

export interface Pipe {
  id: string
  name?: string
  color?: Color
  /** An omitted end is an open end. An explicit `null` is not allowed. */
  a?: PipeEnd
  b?: PipeEnd
  /** Grid points from end `a` to end `b`, both ends included. At least 2. */
  route: GridPoint[]
}

/** The v2 request document sent to the engine. */
export interface SystemDescription {
  version: SchemaVersion
  components: Component[]
  nodes: Junction[]
  pipes: Pipe[]
}

// ---------------------------------------------------------------- result

/** The 23 v2 error codes, in schema order. */
export const ERROR_CODES = [
  'schema_violation',
  'unsupported_version',
  'empty_system',
  'duplicate_id',
  'invalid_parameter',
  'unknown_reference',
  'invalid_port',
  'invalid_pipe',
  'pipe_open_end',
  'port_unconnected',
  'port_multiple_pipes',
  'junction_dead_end',
  'direction_conflict',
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

/** `a_to_b`: water enters the pipe at end `a` and leaves at end `b`. */
export type PipeDirection = 'a_to_b' | 'b_to_a'

export interface PipeResult {
  kind: 'pipe'
  direction: PipeDirection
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
