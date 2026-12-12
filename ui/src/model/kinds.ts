/**
 * `kinds.ts`: the component kind registry (V2.1.1-T5, PLAN 70.2, SPEC R26.1). One entry per
 * component type: `boiler`, `chiller`, `coil`, `room`. The shared code (the node, the connector
 * markers, the Connectors group, the layout and selection code, the placement tool, the palette,
 * the Inspector and the multi-edit view) reads this registry and never tests a type literal.
 * `kinds.source.test.ts` checks that. A new type is one new entry here.
 *
 * Every kind gets the same box, connectors (R11 markers, R12 layouts), selection, colour and
 * multi-edit from the shared base. A kind adds only its own fields (`Fields`) and its engine role.
 */
import type { ComponentType as ReactComponent } from 'react'
import { defaultParameters, defaultRoomParameters } from './defaults'
import { ID_PREFIX, type IdKind } from './ids'
import type { PortName } from './schema'
import type { View } from './views'
import {
  CoilFields,
  CoilMultiFields,
  RoomFields,
  RoomMultiFields,
  SupplyFields,
  SupplyMultiFields,
  type FieldsProps,
  type MultiFieldsProps,
} from '../inspector/kindFields'

/** The four kinds. A `Component.type` in the full document, or in a view document (a room). */
export type KindId = 'boiler' | 'chiller' | 'coil' | 'room'

/** The default parameters of a new component of a kind (L86). */
export type KindParameters = ReturnType<typeof defaultParameters> | ReturnType<typeof defaultRoomParameters>

const BOTH_PORTS: readonly PortName[] = ['in', 'out']
const NO_PORTS: readonly PortName[] = []

export interface Kind {
  readonly id: KindId
  /** Its name in the palette, e.g. "Boiler". */
  readonly label: string
  /** Its name in the plural, for the multi-edit title ("3 boilers selected"). */
  readonly plural: string
  /** The text of the node's type label. Rooms read "Room"; the others keep the type word. */
  readonly typeText: string
  /** The id prefix (`B`, `CH`, `C`, `R`), from the one id table in `ids.ts`. */
  readonly prefix: string
  /** The views it can be placed in. */
  readonly views: readonly View[]
  /**
   * The ports it has in `view`. A coil has its water ports in the Water view and its air ports in
   * the Airside view, and only when Air side; a Direct load coil has none there (R25.2). `c` is
   * the component (a coil needs its parameters); without it a coil is taken as Air side.
   */
  connectors(view: View, c?: { parameters?: unknown }): readonly PortName[]
  /** The parameters of a new component. */
  defaults(): KindParameters
  /** The note on the node where it has no connectors in the shown view (a Direct load coil in Airside). */
  readonly noConnectorsNote?: string
  /** The engine role, as a tag for the reviewer (PLAN 70.2). Not used by code. */
  readonly role: string
  /** The Inspector field group of one component. A getter: see `lazy` below. */
  readonly Fields: ReactComponent<FieldsProps>
  /** The Inspector field group of several components of this kind (R13). */
  readonly MultiFields: ReactComponent<MultiFieldsProps>
}

/**
 * `Fields` and `MultiFields` are read through getters. `kindFields.tsx` reaches the store, the
 * store reaches `ops.ts`, and `ops.ts` reads this registry, so the import is a cycle. A getter is
 * read at render time, when every module has loaded, whichever file was imported first.
 */
function kind(
  base: Omit<Kind, 'Fields' | 'MultiFields' | 'prefix'> & { prefix: IdKind },
  fields: () => { Fields: Kind['Fields']; MultiFields: Kind['MultiFields'] },
): Kind {
  return {
    ...base,
    prefix: ID_PREFIX[base.prefix],
    get Fields() {
      return fields().Fields
    },
    get MultiFields() {
      return fields().MultiFields
    },
  }
}

const supplyFields = () => ({ Fields: SupplyFields, MultiFields: SupplyMultiFields })

export const KINDS: Readonly<Record<KindId, Kind>> = {
  boiler: kind(
    {
      id: 'boiler',
      label: 'Boiler',
      plural: 'boilers',
      typeText: 'boiler',
      prefix: 'boiler',
      views: ['water'],
      connectors: (view) => (view === 'water' ? BOTH_PORTS : NO_PORTS),
      defaults: () => defaultParameters('boiler'),
      role: 'source',
    },
    supplyFields,
  ),
  chiller: kind(
    {
      id: 'chiller',
      label: 'Chiller',
      plural: 'chillers',
      typeText: 'chiller',
      prefix: 'chiller',
      views: ['water'],
      connectors: (view) => (view === 'water' ? BOTH_PORTS : NO_PORTS),
      defaults: () => defaultParameters('chiller'),
      role: 'source',
    },
    supplyFields,
  ),
  coil: kind(
    {
      id: 'coil',
      label: 'Coil',
      plural: 'coils',
      typeText: 'coil',
      prefix: 'coil',
      views: ['water', 'airside'],
      connectors: (view, c) => (view === 'water' || c === undefined || isAirSideCoil(c) ? BOTH_PORTS : NO_PORTS),
      defaults: () => defaultParameters('coil'),
      noConnectorsNote: 'Direct load',
      role: 'load (Direct load) or heat exchanger (Air side)',
    },
    () => ({ Fields: CoilFields, MultiFields: CoilMultiFields }),
  ),
  room: kind(
    {
      id: 'room',
      label: 'Room',
      plural: 'rooms',
      typeText: 'Room',
      prefix: 'room',
      views: ['airside'],
      connectors: (view) => (view === 'airside' ? BOTH_PORTS : NO_PORTS),
      defaults: () => defaultRoomParameters(),
      role: 'room (air load)',
    },
    () => ({ Fields: RoomFields, MultiFields: RoomMultiFields }),
  ),
}

/** The kinds in registry order. */
export const KIND_LIST: readonly Kind[] = [KINDS.boiler, KINDS.chiller, KINDS.coil, KINDS.room]

/** The order of the kinds' palette buttons in each view. */
const PALETTE_ORDER: Readonly<Record<View, readonly KindId[]>> = {
  water: ['boiler', 'chiller', 'coil'],
  airside: ['room', 'coil'],
}

/** The kinds placeable in `view`, in palette order. */
export function kindsForView(view: View): readonly Kind[] {
  return PALETTE_ORDER[view].map((id) => KINDS[id])
}

/** The registry entry of a component (`c.type` is one of the four ids). */
export function kindOf(c: { type: string }): Kind {
  return KINDS[c.type as KindId]
}

/** True for a type string that is a kind (used for placement objects, which also include the junction). */
export function isKindId(x: string): x is KindId {
  return Object.prototype.hasOwnProperty.call(KINDS, x)
}

/** The ports of `c` in `view` (none: the component has no connectors there). */
export function portsOf(c: { type: string; parameters?: unknown }, view: View): readonly PortName[] {
  return kindOf(c).connectors(view, c)
}

/** True when `c` has connectors in `view`: it gets markers, a Connectors group and layout changes. */
export function hasConnectors(c: { type: string; parameters?: unknown }, view: View): boolean {
  return portsOf(c, view).length > 0
}

// --- Coil sub-types. These belong to the coil kind (the Coil type switch is its own field), so
// they live here and not in the shared code.

/** True when `c` is a coil. */
export function isCoil<C extends { type: string }>(c: C): c is C & { type: 'coil' } {
  return c.type === KINDS.coil.id
}

/** True when `c` is an Air side coil. */
export function isAirSideCoil(c: { parameters?: unknown }): boolean {
  return (c.parameters as { coil_type?: string } | undefined)?.coil_type === 'air_side'
}

/** True when `c` is a coil and its `coil_type` is `type`. */
export function isCoilOfType(c: { type: string; parameters?: unknown }, type: 'air_side' | 'direct_load'): boolean {
  return isCoil(c) && (c.parameters as { coil_type?: string } | undefined)?.coil_type === type
}

/** True when `c` is a room. */
export function isRoom(c: { type: string }): boolean {
  return c.type === KINDS.room.id
}

