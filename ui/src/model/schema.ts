/**
 * TypeScript mirror of the version 4 JSON Schema contract in `schema/`
 * (section 14 of `docs/PLAN.md`, documented in `docs/SCHEMA.md`). The JSON
 * Schemas are the source of truth; `schema.v2.test.ts` checks every shared v2
 * fixture against them with ajv, and checks the constants below against the
 * schema enums. The v1 request types are in `schemaV1.ts`; result and issue
 * types are shared by both versions and live here.
 */

/** The current schema version of both documents. */
export type SchemaVersion = 4
export const SCHEMA_VERSION: SchemaVersion = 4

// ---------------------------------------------------------------- request

export type ComponentType = 'boiler' | 'chiller' | 'coil'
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

export type CoilType = 'direct_load' | 'air_side'

/** A Direct load coil: the v2 coil (PLAN 59.1). */
export interface DirectLoadParameters {
  coil_type: 'direct_load'
  /** Signed coil load, BTU/hr: positive = heat added to the fluid (a cooling load), negative = heat removed. Not 0. */
  load_btu_hr: number
  /** Design temperature difference, F. Greater than 0. */
  dt_f: number
}

export type CoilConfiguration =
  | 'parallel_flow'
  | 'counter_flow'
  | 'cross_flow_unmixed'
  | 'cross_flow_water_mixed_air_unmixed'
  | 'cross_flow_water_unmixed_air_mixed'

/** The rating point of an Air side coil (PLAN 57.2). */
export interface NominalCondition {
  capacity_btu_hr: number
  water_gpm: number
  air_cfm: number
  entering_water_temp_f: number
  entering_air_temp_f: number
}

/** An Air side coil (PLAN 57.2). Every field is required except `max_water_gpm`. */
export interface AirSideParameters {
  coil_type: 'air_side'
  /** Air temperature, F, −99.67…302. */
  leaving_air_temp_f: number
  nominal: NominalCondition
  configuration: CoilConfiguration
  r_nominal: number
  n_w: number
  n_a: number
  /**
   * Optional maximum water flow, GPM, greater than 0. Absent means
   * 2 × `nominal.water_gpm` (57.5). Never written with the default value.
   */
  max_water_gpm?: number
}

export type CoilParameters = DirectLoadParameters | AirSideParameters

/** How a room gets its air flow (PLAN 67, R21.2). Absent in a file means `calculated`. */
export const AIRFLOW_MODES = ['calculated', 'user', 'transfer'] as const
export type AirflowMode = (typeof AIRFLOW_MODES)[number]

/** A room's parameters (PLAN 59.1, 67.4.1). */
export interface RoomParameters {
  /**
   * Signed load, BTU/hr, any number: positive = heat gained by the room, which warms the air (a
   * cooling load); negative = heat lost (a heating load).
   */
  load_btu_hr: number
  /** Air temperature, F, −99.67…302. */
  setpoint_f: number
  /** Absent means `calculated`. The app removes the field when the mode is Calculated. */
  airflow_mode?: AirflowMode
  /**
   * CFM at the room's supply-air temperature, greater than 0. Used only when
   * `airflow_mode` is `user`. The app removes it on every mode change.
   */
  airflow_cfm?: number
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

/** A coil's Airside placement and air-port layout. */
export interface AirsidePlacement {
  position: GridPoint
  connectors?: Connectors
}

export interface CoilComponent extends Omit<ComponentBase, 'position'> {
  type: 'coil'
  /** Water view placement, optional (v4, L73): absent on a coil not yet placed in the Water view. */
  position?: GridPoint
  /** Optional (v4): absent on a Direct load coil, and on an Air side coil not yet placed in the Airside view. */
  airside?: AirsidePlacement
  parameters: CoilParameters
}

/** A room: the Airside load. It has no `type`; the `rooms` array says what it is. */
export interface Room extends ComponentBase {
  parameters: RoomParameters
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

/** The v4 request document sent to the engine. */
export interface SystemDescription {
  version: SchemaVersion
  components: Component[]
  nodes: Junction[]
  pipes: Pipe[]
  rooms: Room[]
  duct_nodes: Junction[]
  ducts: Pipe[]
}

// ---------------------------------------------------------------- result

/** The 29 v3 error codes, in schema order (the 23 of v2, then the six of PLAN 59.3). */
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
  'setpoint_wrong_side',
  'room_dt_too_small',
  'coil_capacity_exceeded',
  'coil_water_temp_unusable',
  'coil_no_air_flow',
  'airside_coils_in_series',
] as const

export const WARNING_CODES = [
  'mode_conflict',
  'source_load_reversed',
  'series_dt_adjusted',
  'room_setpoint_missed',
] as const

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

/** The Air side block of an Air side coil result (PLAN 58.5). */
export interface AirSideResult {
  air_mass_flow_lb_hr: number
  air_cfm: number
  entering_air_temp_f: number
  leaving_air_temp_f: number
  water_dt_f: number
  effectiveness: number
  ua_btu_hr_f: number
}

export interface ComponentResult {
  kind: ComponentType
  mass_flow_lb_hr: number
  gpm: number
  /** A source's return temperature. */
  inlet_temp_f: number
  outlet_temp_f: number
  load_btu_hr: number
  /** Present if and only if the coil is an Air side coil. */
  air_side?: AirSideResult
}

export interface RoomResult {
  kind: 'room'
  mass_flow_lb_hr: number
  cfm: number
  supply_temp_f: number
  return_temp_f: number
  load_btu_hr: number
  /** The effective airflow mode. `return_temp_f` is the resulting room temperature in `user` and `transfer`. */
  airflow_mode: AirflowMode
}

export interface DuctJunctionResult {
  kind: 'duct_junction'
  mass_flow_lb_hr: number
  temp_f: number
}

export interface DuctResult {
  kind: 'duct'
  direction: PipeDirection
  mass_flow_lb_hr: number
  cfm: number
  temp_f: number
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

/**
 * What the Water view reads. The Airside kinds (`room`, `duct_junction`,
 * `duct`) are in `AirObjectResult`; V2.1-T12 widens `CalculationResult.results`
 * to `AnyObjectResult` together with the result text code.
 */
export type ObjectResult = ComponentResult | JunctionResult | PipeResult

export type AirObjectResult = RoomResult | DuctJunctionResult | DuctResult

/** Every result kind of the v4 result schema. */
export type AnyObjectResult = ObjectResult | AirObjectResult

/** The response document. The body of every API response has this shape. */
export interface CalculationResult {
  version: SchemaVersion
  status: 'ok' | 'invalid'
  /** Keyed by object id. Empty when status is `invalid`. */
  results: Record<string, AnyObjectResult>
  errors: Issue<ErrorCode>[]
  warnings: Issue<WarningCode>[]
}
