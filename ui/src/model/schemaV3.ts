/**
 * The version 3 request types, frozen for the v3 -> v4 migration (V2.1.1-T6) and for
 * `schemaV2.ts`. Nothing else should import them: the live types are in `schema.ts`.
 */
export type SchemaVersion = 3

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

export type CoilType = 'direct_load' | 'air_side'

/** A Direct load coil: the v2 coil (PLAN 59.1). */
export interface DirectLoadParameters {
  coil_type: 'direct_load'
  /** Coil load, BTU/hr. Greater than 0. */
  load_btu_hr: number
  /** Design temperature difference, F. Greater than 0. */
  dt_f: number
  mode: CoilMode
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
  mode: CoilMode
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
  mode: CoilMode
  /** BTU/hr, greater than 0. */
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

/** A coil's Airside placement and air-port layout. Required on every coil. */
export interface AirsidePlacement {
  position: GridPoint
  connectors?: Connectors
}

export interface CoilComponent extends ComponentBase {
  type: 'coil'
  airside: AirsidePlacement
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

/** The v3 request document sent to the engine. */
export interface SystemDescription {
  version: SchemaVersion
  components: Component[]
  nodes: Junction[]
  pipes: Pipe[]
  rooms: Room[]
  duct_nodes: Junction[]
  ducts: Pipe[]
}
