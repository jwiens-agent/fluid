# System description schema and result contract (version 2)

This is the human-readable description of the contract between the UI and the
calculation engine. **Version 2 is the water-only contract; version 3 (section 8) adds the Airside drawing and is the newest request version.** Version 1 is
described briefly in section 7, with its mapping to version 2. The
machine-readable source of truth is:

| File | What |
|---|---|
| [`schema/system-description.v2.schema.json`](../schema/system-description.v2.schema.json) | The request: a `SystemDescription` (JSON Schema draft 2020-12) |
| [`schema/calculation-result.v2.schema.json`](../schema/calculation-result.v2.schema.json) | The response: a `CalculationResult` |
| `schema/examples/v2/valid/*.json` | Requests that pass the schema and calculate to `status: "ok"` |
| `schema/examples/v2/engine-invalid/*.json` | Requests that pass the schema, but the engine returns `status: "invalid"` with a specific code (section 6) |
| `schema/examples/v2/invalid/*.json` | Requests that fail the schema |
| `schema/examples/v2/results/*.json` | Sample responses that must pass the result schema |

The version 1 files (`schema/*.v1.schema.json`, `schema/examples/valid`,
`invalid`, `results`) stay where they are and remain valid for v1 documents.

Both sides test against these files: TypeScript (`ui/src/model/schema.v2.test.ts`
for v2, `ui/src/model/schema.test.ts` for v1, using `ajv`) and, from P2-T2 on,
Rust (`engine/tests/contract.rs`). The TS types are in `ui/src/model/schema.ts`
(v2, plus the result and issue types) and `ui/src/model/schemaV1.ts` (the v1
request types). If you change one, change them all.

Status of the engine: since P2-T3 the engine solves direction-free. It accepts
version 2 (and converts version 1 on parse), finds the flow direction of every
pipe (document checks, topology checks, then a mass balance on the undirected
streams), runs the unchanged v1 numerics on the oriented system, and always
answers with version 2. A pipe may be drawn either way round: `direction` says
which way the water runs. The calculation stops at the first stage that finds
an error and reports every error of that stage. One cascade is suppressed: a component port with no pipe (`port_unconnected`) or a junction with fewer than two pipes (`junction_dead_end`) is not reported when it is connected, through pipes, to a pipe with an open end, because it is usually the other side of that open end. This document is the contract.

Units are US customary. The unit is part of every numeric field name: `_f`,
`_btu_hr`, `_lb_hr`, `gpm`. Water only.

---

## 1. Request: `SystemDescription`

```json
{
  "version": 2,
  "components": [
    { "id": "B1", "type": "boiler", "name": "Boiler 1", "color": "#e5484d",
      "position": { "x": 5, "y": 10 },
      "parameters": { "supply_temp_f": 180 } },
    { "id": "C1", "type": "coil",
      "position": { "x": 20, "y": 10 },
      "parameters": { "load_btu_hr": 60000, "dt_f": 20, "mode": "heating" } }
  ],
  "nodes": [ { "id": "J1", "position": { "x": 12, "y": 10 } } ],
  "pipes": [
    { "id": "P1", "a": { "id": "B1", "port": "out" }, "b": { "id": "J1" },
      "route": [ { "x": 7, "y": 10 }, { "x": 12, "y": 10 } ] },
    { "id": "P2", "a": { "id": "C1", "port": "in" }, "b": { "id": "J1" },
      "route": [ { "x": 18, "y": 10 }, { "x": 12, "y": 10 } ] },
    { "id": "P3", "a": { "id": "J1" }, "color": "#0090ff",
      "route": [ { "x": 12, "y": 10 }, { "x": 12, "y": 14 }, { "x": 15, "y": 14 } ] }
  ]
}
```

(`P3` has an open end: `b` is omitted.)

### 1.1 Top level

| Field | Type | Required | Meaning |
|---|---|---|---|
| `version` | integer, must be `2` | yes | Schema version. The engine also accepts `1` (section 7); any other value gives `unsupported_version`. Parsed as a signed 64-bit integer (see 1.8). |
| `components` | array of component | yes | Boilers, chillers, coils. May be empty in the schema; an empty list gives `empty_system`. |
| `nodes` | array of junction | yes | Junctions (pipe nodes). May be empty. |
| `pipes` | array of pipe | yes | Pipes. May be empty. A pipe has no flow direction in the request. |

No other fields are allowed anywhere (`additionalProperties: false` on every
object). An unknown field is a structural error.

### 1.2 Ids, names and colours

| Field | Rule |
|---|---|
| `id` | String matching `^[A-Za-z][A-Za-z0-9_-]{0,63}$`. Unique across components, nodes and pipes together (the schema cannot express cross-array uniqueness; the engine reports `duplicate_id`). The UI generates `B<n>` boiler, `CH<n>` chiller, `C<n>` coil, `J<n>` junction, `P<n>` pipe, with `n` = 1 + the highest number in use for that prefix. The engine checks the pattern when it parses the document (V2.1-T14), for object ids and for the ids in pipe ends. An id that does not match is one `schema_violation` (HTTP 422), see 1.8. |
| `name` | Optional display label, at most 64 characters. Allowed on components, junctions and pipes. The engine ignores it. |
| `color` | Optional, `^#[0-9a-f]{6}$` (lowercase `#rrggbb`). Allowed on components and pipes, **not** on junctions. Absent means the theme default. The engine ignores it (it checks only that it is a string; the schema checks the pattern). |

### 1.3 Geometry: grid coordinates

Every geometry value is an **integer grid coordinate**. One grid unit is 20 px
on screen. The engine ignores all geometry.

`position` is `{ "x": integer, "y": integer }`, each within -1,000,000 to
1,000,000 (schema). It is required on components and nodes (not on pipes). The
fields `x` (to the right) and `y` (downwards) are both required, and nothing
else is allowed in a position. The engine parses positions and route points with
the same integral-number rule as
`version` (1.8): `3.0` is `3`, while `3.5` is a `schema_violation`.

- **Component:** `position` is the **centre** of its 4x2-cell box. The box
  spans x-2 to x+2 and y-1 to y+1 (80x40 px). Ports sit on grid points: by
  default `in` at (x-2, y) and `out` at (x+2, y). The optional `connectors`
  field (1.4) moves them.
- **Junction:** `position` is its grid point, and also its anchor.

### 1.4 Components

Every component has `id`, `type`, optional `name`, optional `color`, optional
`connectors`, `position` and `parameters`. The `type` selects the allowed `parameters`:

| `type` | `parameters` field | Type | Rule |
|---|---|---|---|
| `boiler` | `supply_temp_f` | number | 32 to 250 inclusive (the water property range). Supply water temperature, F. |
| `chiller` | `supply_temp_f` | number | 32 to 250 inclusive. Chilled water supply temperature, F. |
| `coil` | `load_btu_hr` | number | Greater than 0 (`exclusiveMinimum`). Coil load, BTU/hr. |
| `coil` | `dt_f` | number | Greater than 0 (`exclusiveMinimum`). Design temperature difference, F. |
| `coil` | `mode` | `"heating"` or `"cooling"` | Heating: outlet = inlet - dT. Cooling: outlet = inlet + dT. |

All `parameters` fields are required, and no other parameter is allowed. An
unknown `type` is a structural error.

**Ports.** Every component has exactly two ports, `in` and `out`. For a boiler
or chiller, `out` is supply and `in` is return. Each component port takes
exactly one pipe. Branching happens only at junctions.

**Connector layout (`connectors`).** Optional, on boilers, chillers and coils
only. A junction or a pipe with `connectors` is a schema error, and so is
`"connectors": null` (omit it instead). It is an object with a required
`sides` and an optional boolean `switched`, and no other key:

| `sides` | first spot (offset from centre, side) | second spot (offset, side) |
|---|---|---|
| `left-right` (default) | (-2, 0), left | (+2, 0), right |
| `top-bottom` | (0, -1), top | (0, +1), bottom |
| `top` | (-1, -1), top | (+1, -1), top |
| `bottom` | (-1, +1), bottom | (+1, +1), bottom |
| `left` | (-2, -1), left | (-2, +1), left |
| `right` | (+2, -1), right | (+2, +1), right |

"First" is the left or upper spot of the pair. Without `switched`, `in` is the
first spot and `out` the second. With `"switched": true`, `in` is the second and
`out` the first. The side of a spot is its outward normal. All 12 spots are
distinct grid points on the box edge, so every change of `sides` moves both
connectors.

Absent `connectors` means `{"sides":"left-right"}`, not switched: the Phase 2
layout. **Canonical form, written by the UI:** `connectors` is omitted when the
layout is the default, and `switched` is written only when `true`. The key
order is `id, type, name, color, connectors, position, parameters`, and inside
`connectors` it is `sides, switched`. A hand-written file may spell out a
default, such as `{"sides":"left-right","switched":false}`. It is valid and
loads as is, and the next layout edit of that component writes the canonical
form. The engine ignores `connectors`. `version` stays 2.

### 1.5 Nodes (junctions)

A junction has `id`, optional `name` and `position`. It has no ports, no
parameters and no colour. A pipe end that refers to a junction has no `port`
field.

### 1.6 Pipes

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | id | yes | Unique id. |
| `name` | string | no | Display label. |
| `color` | colour | no | Optional colour (1.2). |
| `a` | pipe end | no | One end of the pipe. Omitted means an **open end**. |
| `b` | pipe end | no | The other end. Omitted means an **open end**. |
| `route` | array of position, at least 2 | yes | The pipe's path in grid points, from end `a` to end `b`, both ends included. |

The ends `a` and `b` have **no flow meaning**: the engine finds the flow
direction (result field `direction`, section 2.2).

A pipe end is `{ "id": string, "port"?: "in" | "out" }`:

- On a **component** end, `port` is required, and it may be either port.
  `{ a: C1.in, b: J1 }` and `{ a: J1, b: C1.in }` mean the same thing.
- On a **junction** end, `port` must be absent.
- The schema cannot check those two rules (it does not know what the id refers
  to); the engine reports a violation as `invalid_port` (field `a` or `b`).
- An omitted `a` or `b` is an open end. The engine reports it as
  `pipe_open_end`. An explicit `null` is a `schema_violation` (omitted is not
  `null`, 1.8).

### 1.7 Route geometry invariants (G1 to G3)

`route` is a polyline with at least 2 points (the schema checks the count). The
**UI** additionally keeps these invariants, which neither the schema nor the
engine checks:

| # | Invariant |
|---|---|
| **G1** | Consecutive points differ in exactly one coordinate: every segment is horizontal or vertical and has non-zero length. |
| **G2** | The route is normalized: no two consecutive segments are both horizontal or both vertical. This rules out a straight run through a redundant point, such as (0,0)→(1,0)→(3,0), and a route that doubles back on itself, such as (0,0)→(3,0)→(1,0). Normalizing keeps both end points and repeatedly removes repeated points and the middle point of each such pair of segments, so these examples become (0,0)→(3,0) and (0,0)→(1,0). If only one point is left (both ends at the same place), the route becomes the `defaultRoute` detour (section 7, rule 5). The UI always writes normalized routes, and normalizes a hand-edited file on open. Normalizing never changes `a`, `b` or the end points, so the calculation is unchanged. The only drawing it can remove is a stub where the route doubles back over itself. |
| **G3** | `route[0]` equals the anchor of end `a` when `a` is connected, and `route[last]` equals the anchor of end `b` when `b` is connected. (Anchor: a component port is its spot in the table of 1.4, which is `in` = (x-2, y) and `out` = (x+2, y) when `connectors` is absent; junction = its `position`.) |

An open end has no anchor, so G3 does not apply to it. The tests in
`ui/src/model/schema.v2.test.ts` check G1 to G3 for every `valid` and
`engine-invalid` fixture.

Because the engine ignores geometry, a document that breaks G1 to G3 can still
calculate. Two of the `invalid` fixtures (`route-one-point.json` and
`bad-color.json`) fail the schema only on UI-only data, so the engine may
calculate them.

### 1.8 Two kinds of invalid input

| Kind | Examples | What the engine does |
|---|---|---|
| **Structural** | Not JSON; trailing text or a second JSON value after the document; a JSON array where an object is required; an explicit `null` for `name`, `port`, `a` or `b`; a missing or mistyped field; an unknown field (including a v1 `from`/`to` in a v2 document); an unknown `type`; a port name other than `in`/`out`; an object id or end id that does not match the id pattern (1.2); a non-integral or out-of-range `version` or coordinate | `parse_system` rejects the whole document with **one** system-level `schema_violation` issue. The message includes the JSON path. HTTP 422. |
| **Value** | A number out of range (`dt_f` 0, negative load, supply 300 F); bad references; bad ports; open ends; bad topology; `version` 3 or -1 | The document parses. Validation returns per-object issues. HTTP 200 with `status: "invalid"`. |

The JSON Schema also encodes the value constraints (`exclusiveMinimum`,
`minimum`/`maximum`, the colour pattern, `version` const 2). That is for
documentation and for the UI's tests. The schema is therefore *stricter* than
the parser: for example `dt_f: 0` fails the schema but parses, and the engine
reports it as `invalid_parameter` on that coil. The schema's coordinate range
and colour pattern are likewise UI-only checks. The id pattern is not UI-only:
results are keyed by id, so the engine enforces it (1.2).

**The id rule and its message (V2.1-T14).** An id is 1 to 64 ASCII characters:
a letter, then letters, digits, `_` or `-`. A trailing newline, a non-ASCII
letter and a 65th character are all refused. Only the first bad id, in document
order, is reported. The bad id appears only in the message (quoted with Rust
escapes, cut to its first 64 characters with `... (N characters)` when longer);
it is never an `object_id`, a `related_ids` entry or a result key. For a
component the path stops at `components[N]`, as for every component field. Example,
`ac5-parallel-coils.json` with coil `C1` renamed `1C1`:

```
The system description is not valid at `components[1]`: invalid id "1C1": an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens at line 30 column 4. Fix that field and try again.
```

Parser rules that match the schema:

- **One document.** After the document only whitespace may follow. Trailing text
  or a second JSON value is one `schema_violation` at the document root (`.`).
  A JSON syntax error carries the closest JSON path, or `.` when none is known.
- **Objects only.** Every object-shaped type (the document, `position`,
  `parameters`, components, junctions, pipes, pipe ends, route points) must be a
  JSON object. An array (a positional encoding such as `[5, 10]`) is a
  `schema_violation`.
- **Omitted is not `null`.** `name`, `color`, `port`, `a` and `b` may be left
  out. An explicit `null` is a `schema_violation`.
- **Integral numbers.** `version` is a signed 64-bit integer (`i64`) and
  coordinates are parsed by the same rule. Any JSON number with an integral
  value that fits in `i64` is accepted, so `1.0` is `1` and `3.0` is `3`. A
  fraction (`1.5`, `3.5`), a string (`"2"`) or an integral value outside the
  `i64` range is a `schema_violation`. The value is read as a double, the same
  as in JavaScript and Ajv, so a spelling that rounds to an integer is that
  integer. A non-1, non-2 integer such as `3` or `-1` parses and then gives
  `unsupported_version` from validation.

---

## 2. Response: `CalculationResult`

```json
{
  "version": 2,
  "status": "ok",
  "results": {
    "B1": { "kind": "boiler", "mass_flow_lb_hr": 8151.102, "gpm": 16.7734,
            "inlet_temp_f": 164.6938, "outlet_temp_f": 180.0, "load_btu_hr": 125000.0 },
    "J1": { "kind": "junction", "mass_flow_lb_hr": 8151.102, "temp_f": 180.0 },
    "P1": { "kind": "pipe", "direction": "a_to_b", "mass_flow_lb_hr": 8151.102,
            "gpm": 16.7734, "temp_f": 180.0 }
  },
  "errors": [],
  "warnings": []
}
```

The body of every API response has this shape, including 422 and 413 (a single
`schema_violation`), so the UI has one code path for every outcome.

### 2.1 Top level

| Field | Type | Meaning |
|---|---|---|
| `version` | integer, always `2` | Schema version. Always `2`, for both v1 and v2 requests. |
| `status` | `"ok"` or `"invalid"` | `"ok"` if and only if `errors` is empty. |
| `results` | object keyed by object id | On success: one entry for every component, junction and pipe. With `"invalid"` it is `{}`: no partial numbers are ever returned next to errors. |
| `errors` | array of issue | Empty when `status` is `"ok"`, non-empty when `"invalid"`. Only error codes (section 3). |
| `warnings` | array of issue | Never block results. Only warning codes (section 3). |

Every key of `results` matches the id pattern, because the engine refuses any
other id (1.2).

The result schema enforces: `ok` implies `errors` is empty; `invalid` implies
`results` is `{}` and `errors` is non-empty.

`GET /api/v1/health` returns `"schema_version": 2`. The URL path `/api/v1/` is
the API version and does not change.

### 2.2 Result entries (`results[id]`)

`kind` selects the shape. Numbers are raw `f64`; all rounding is display
formatting in the UI.

**`boiler`, `chiller`, `coil`** (components):

| Field | Unit | Meaning |
|---|---|---|
| `mass_flow_lb_hr` | lb/hr | Mass flow through the component. |
| `gpm` | GPM | Volumetric flow. **GPM basis:** coil, at the coil *inlet* temperature; boiler or chiller, at the *supply* temperature (its outlet). |
| `inlet_temp_f` | F | Inlet temperature. For a source this is the return temperature. |
| `outlet_temp_f` | F | Outlet temperature. |
| `load_btu_hr` | BTU/hr | Coil: the input load. Boiler: heat added, m·(h_out − h_in). Chiller: heat removed, m·(h_in − h_out). A source is positive when it does its normal job. |

**`junction`:**

| Field | Unit | Meaning |
|---|---|---|
| `mass_flow_lb_hr` | lb/hr | Total throughput. |
| `temp_f` | F | Mixed outlet temperature (mass-flow-weighted enthalpy of the inlets; diverging leaves temperature unchanged). |

**`pipe`:**

| Field | Unit | Meaning |
|---|---|---|
| `direction` | `"a_to_b"` or `"b_to_a"` | **Required.** `"a_to_b"` when water enters the pipe at end `a` and leaves at end `b`, otherwise `"b_to_a"`. For a v1 request, `a` is the v1 `from`. |
| `mass_flow_lb_hr` | lb/hr | Mass flow. |
| `gpm` | GPM | Volumetric flow at the pipe temperature. |
| `temp_f` | F | Water temperature in the pipe. |

---

## 3. Issues (error model)

```json
{ "code": "invalid_parameter",
  "message": "Coil C2: design dT must be greater than 0 F (got 0).",
  "object_id": "C2", "field": "parameters.dt_f", "related_ids": [] }
```

| Field | Type | Meaning |
|---|---|---|
| `code` | string, closed enum | See the table below. Adding a code is a contract change. |
| `message` | string | One plain-English sentence that names the object and says what to fix. The UI shows it verbatim. |
| `object_id` | string or `null` | The object the UI highlights, or `null` for a system-level issue. |
| `field` | string or `null` | Dotted path within that object (for example `parameters.dt_f`, `ports.in`, `a`), or `null`. |
| `related_ids` | array of string | Other objects involved (for example the two components of a direction conflict). Always present, possibly empty. |

All five keys are always present in the JSON (nulls are written, not omitted).

| Code | Severity | Attached to | Raised when |
|---|---|---|---|
| `schema_violation` | error | system | Body is not JSON, or structurally not a v1 or v2 description (HTTP 422) |
| `unsupported_version` | error | system | `version` is not 1 or 2 |
| `empty_system` | error | system | No components |
| `duplicate_id` | error | each duplicate | An id is used more than once |
| `invalid_parameter` | error | component | Non-finite value, load ≤ 0, dT ≤ 0, supply temperature outside 32–250 F |
| `unknown_reference` | error | pipe (`field`: `a`/`b`) | End id does not exist |
| `invalid_port` | error | pipe (`field`: `a`/`b`) | A component end has no `port`, or a junction end has one |
| `invalid_pipe` | error | pipe | Both ends are the same object |
| `pipe_open_end` | error | pipe (`field`: `a`/`b`) | An end is open. Message: "Pipe P7 has an open end; connect it to a connector, a junction or another pipe, or delete it." |
| `port_unconnected` | error | component (`field`: `ports.in`/`ports.out`) | A component port has no pipe |
| `port_multiple_pipes` | error | component (`related_ids`: the pipes) | A component port has more than one pipe |
| `junction_dead_end` | error | junction (`related_ids`: its pipes) | The junction has fewer than two pipes |
| `direction_conflict` | error | each pipe of the stretch between two components whose ports disagree (`related_ids`: those two components) | For example, a pipe (or a chain through two-pipe junctions) joining two `out` ports or two `in` ports |
| `node_no_inlet` / `node_no_outlet` | error | junction (`related_ids`: its pipes) | A branching junction where every attached stream is pushed out of it / into it by component ports, so it cannot balance (a junction that only receives flow) |
| `no_source` | error | every object in a connected part of the drawing that contains no boiler or chiller | Connectivity, not direction |
| `flow_undetermined` | error | each pipe of an undetermined stream | Flow split not fixed by any coil (parallel sources, bypass, decoupler) |
| `flow_conflict` | error | the junctions/coils involved | Series coils needing different flows (beyond tolerance), or a junction mass balance that coil flows make impossible |
| `reverse_flow` | error | each link of a stream whose flow no component fixes (`related_ids`: its components) | The real flows need flow to run backwards through a component whose stream has nothing that fixes its flow (a boiler, chiller, coil air outlet or Transfer room); judged on real flows only |
| `zero_flow` | error | pipe | Solved flow is zero (dead branch) |
| `temperature_out_of_range` | error | object producing it | A computed temperature falls outside 32–250 F |
| `not_converged` | error | system | Outer iteration did not converge in 50 iterations |
| `internal_error` | error | system | A defensive check failed. A bug, never expected. |
| `mode_conflict` | warning | coil | Heating coil with no boiler upstream, or cooling coil with no chiller upstream |
| `source_load_reversed` | warning | source | Boiler removing heat or chiller adding heat (for example two sources in series) |
| `series_dt_adjusted` | warning | coil | Coil in series whose flow was set by an upstream coil; the message gives the actual dT when it differs from the input by more than 0.01 F |

That is **23 error codes and 3 warning codes, 26 in all**. Version 1 had 20
error codes and 3 warnings: v2 adds `pipe_open_end`, `junction_dead_end` and
`direction_conflict`, and redefines `unsupported_version`, `invalid_port`,
`unknown_reference`, `node_no_inlet`, `node_no_outlet`, `no_source` and
`reverse_flow` for undirected pipes (the rows above are the v2 meanings). In the
result schema, `errors[].code` accepts only the error codes and
`warnings[].code` only the warning codes.

Messages follow one rule: one plain-English sentence that names the object and
says what to fix.

`calculate` validates the system, finds the flow directions, iterates the flow
and temperature solves until the coil flows settle (relative change < 1e-10, at
most 50 iterations, otherwise `not_converged`), and returns the results of
section 2 with any warnings. Any error gives `status: "invalid"` with empty
`results`.

---

## 4. Tolerances

Constants used by the engine (defined in `solve.rs` / `flow.rs` / `water.rs`;
listed here because they are part of the contract):

| Constant | Value |
|---|---|
| Temperature validity range | 32 to 250 F |
| Water property reference pressure | 50 psia |
| Series coil flow agreement | 0.5 % relative |
| `series_dt_adjusted` reporting threshold | actual dT differs from input by more than 0.01 F |
| Zero-flow threshold | 1e-9 × max(1, largest coil flow) lb/hr |
| Pivot threshold (linear solves) | 1e-9 |
| Outer iteration convergence | max relative coil-flow change < 1e-10; 50 iterations max |
| T(h) Newton inversion | 1e-9 F; 50 iterations max |
| Request size limit (API) | 1 MB |

---

## 5. Unit conversion constants

The engine works internally in SI for the property equations and converts at
the edges (`engine/src/units.rs`):

| Quantity | Constant |
|---|---|
| T[K] | (T[F] − 32) × 5/9 + 273.15 |
| enthalpy | 1 BTU/lb = 2.326 kJ/kg (International Table) |
| heat capacity | 1 BTU/(lb·F) = 4.1868 kJ/(kg·K) |
| density | 1 kg/m³ = 0.062427960576145 lb/ft³ |
| volume | 1 ft³ = 7.480519480519 US gal |
| pressure | 1 psia = 0.00689475729 MPa |
| volumetric flow | GPM = m[lb/hr] / ρ[lb/ft³] × 7.480519480519 / 60 |

---

## 6. Fixtures (version 2)

All v2 fixtures are in `schema/examples/v2/`. The six `valid` files that share a
name with a v1 fixture are that v1 fixture migrated by the rules in section 7.

### 6.1 `v2/valid/`: pass the schema and calculate to `status: "ok"`

| Fixture | What it is |
|---|---|
| `v2/valid/single-loop.json` | One boiler, one coil, two pipes, no junctions |
| `v2/valid/ac5-parallel-coils.json` | The acceptance case: boiler 180 F, three heating coils in parallel (60,000 BTU/hr dT 20; 40,000 dT 15; 25,000 dT 10) with supply and return junctions |
| `v2/valid/chiller-parallel.json` | Chiller 44 F, two cooling coils in parallel (120,000 dT 12; 60,000 dT 10) |
| `v2/valid/series-coils.json` | Boiler and two coils in series with consistent flows |
| `v2/valid/two-loops.json` | An independent boiler loop and chiller loop on one canvas |
| `v2/valid/boiler-chiller-series.json` | A boiler and a chiller in series in one loop with a cooling coil |
| `v2/valid/ac5-backwards.json` | AC5 with every pipe's `a`/`b` swapped and its route reversed. Same physical drawing, so the engine gives the same flows, with every `direction` equal to `b_to_a` |
| `v2/valid/ac5-bent.json` | AC5 with multi-bend routes and colours on some components and pipes |

### 6.2 `v2/engine-invalid/`: pass the schema, engine returns `invalid`

| Fixture | Expected code | What it is |
|---|---|---|
| `v2/engine-invalid/open-end.json` | `pipe_open_end` | A boiler and a coil in a loop, but pipe P2 has no `b` |
| `v2/engine-invalid/two-out-ports.json` | `direction_conflict` | P1 joins the `out` port of boiler B1 to the `out` port of coil C1 |
| `v2/engine-invalid/junction-only-receives.json` | `node_no_outlet` | Junction J1 has three pipes, and all three bring flow in (three `out` ports). The return junction J2 has the mirror problem, so `node_no_inlet` is also reported for it |
| `v2/engine-invalid/junction-dead-end.json` | `junction_dead_end` | A working loop plus junction J2, which has only one pipe |
| `v2/engine-invalid/parallel-sources-header.json` | `flow_undetermined` | Two boilers in parallel feeding one coil through headers: the split between the boilers is not fixed by any coil |
| `v2/engine-invalid/no-source.json` | `no_source` | Two coils in a loop with no boiler or chiller |

The expected code must be present in `errors`. The engine may report further
issues for the same document when they are real (the table notes the one known
case).

### 6.3 `v2/invalid/`: fail the schema

| Fixture | What is wrong |
|---|---|
| `v2/invalid/fractional-position.json` | A component `position.x` is `7.5`, not an integer |
| `v2/invalid/route-one-point.json` | A `route` has one point (needs at least 2). UI-only data, so the engine may still calculate it |
| `v2/invalid/bad-color.json` | A pipe `color` is `"red"`, not `#rrggbb`. UI-only data, so the engine may still calculate it |
| `v2/invalid/color-on-junction.json` | A junction has a `color` (not allowed) |
| `v2/invalid/null-end.json` | A pipe has `"b": null` (omit the end instead) |
| `v2/invalid/v1-from-field.json` | A v2 document whose pipe still has a v1 `from` field |
| `v2/invalid/unknown-field.json` | A boiler has an extra parameter `flow_gpm` |
| `v2/invalid/bad-version-string.json` | `version` is the string `"2"` |

As in v1, the engine never returns `status: "ok"` for these, with the two
exceptions named above.

### 6.4 `v2/results/`: pass the result schema

| Fixture | What it is |
|---|---|
| `v2/results/ac5.result.json` | The AC5 result using the independent IAPWS-95 reference values (PLAN section 5), rounded to 3 decimals for flows and 4 for the rest, with `direction` on every pipe (all `a_to_b`) |
| `v2/results/invalid.result.json` | An `invalid` result with the new codes `pipe_open_end`, `direction_conflict` and `junction_dead_end` and empty `results` |

---

### 6.5 `v2/connectors/`: connector layouts

Kept apart from the sets above, which stay unchanged (the engine contract test
counts the files in `v2/valid` and `v2/invalid`).

| Fixture | Schema | `parseDrawing` | Engine |
|---|---|---|---|
| `v2/connectors/valid/ac5-layouts.json` | valid | accepts, unchanged | `ok`, result byte-identical to `v2/valid/ac5-parallel-coils.json`. Same ids, parameters and pipe ends as AC5, with B1 `top-bottom` switched, C1 `top`, C2 `right` switched, C3 `left-right` switched, and routes redrawn for the table in 1.4 |
| `v2/connectors/valid/all-layouts.json` | valid | accepts, unchanged | `invalid` with exactly 24 `pipe_open_end` errors. 12 coils, one per `sides` x `switched`, each port with an open stub pipe 2 cells straight out along its side |
| `v2/connectors/geometry-invalid/default-anchor-with-layout.json` | valid | refuses, naming the pipe and the expected point (G3) | `ok`, as AC5: the engine ignores geometry. C1 has `{"sides":"top"}` while its pipes still start at the Phase 2 anchors |
| `v2/connectors/invalid/bad-sides.json` | invalid | refuses | `schema_violation`: `"sides": "diagonal"` |
| `v2/connectors/invalid/null-connectors.json` | invalid | refuses | `schema_violation`: `"connectors": null` |
| `v2/connectors/invalid/unknown-connectors-field.json` | invalid | refuses | `schema_violation`: `{"sides":"top","flip":true}` |
| `v2/connectors/invalid/switched-string.json` | invalid | refuses | `schema_violation`: `"switched": "yes"` |
| `v2/connectors/invalid/connectors-on-junction.json` | invalid | refuses | `schema_violation`: a junction has `connectors` |
| `v2/connectors/invalid/connectors-on-pipe.json` | invalid | refuses | `schema_violation`: a pipe has `connectors` |

The engine columns are what the engine does once it reads the field (task
P3-T2). Until then the engine rejects the field, as unknown, in every file that
has one.

---

## 7. Version 1

Version 1 documents have directed pipes (`from`, `to`), pixel positions and no
routes or colours. The v1 files are `schema/system-description.v1.schema.json`,
`schema/calculation-result.v1.schema.json` and the fixtures in
`schema/examples/valid`, `invalid` and `results`. They stay valid for v1
documents, and the v1 TS request types are in `ui/src/model/schemaV1.ts`.
The ids of v1 components, nodes and pipes and the ids in `from`/`to` follow the
same rule (1.2), and give the same `schema_violation`.

How v1 maps to v2:

| Where | What happens |
|---|---|
| Engine | A `version: 1` request is converted on parse (`from` becomes `a`, `to` becomes `b`, geometry is dropped) and solved direction-free. The result is always version 2 (`a` is the v1 `from`). |
| UI, localStorage | The v1 key `fluid.drawing.v1` is migrated when `fluid.drawing.v2` is absent. The v1 key is never written or deleted. |
| UI, Open file | A file with `version: 1` is migrated, validated, confirmed, then loaded. |

**UI migration rules** (implemented in `ui/src/model/migrate.ts` by P2-T5; the
v2 `valid` fixtures were written to these rules):

1. `version` becomes 2. Ids, names, parameters and component order are kept.
2. Component (v1 `position` = top-left in px): `x = round(px.x / 20) + 2`, `y = round(px.y / 20) + 1`.
3. Junction (v1 `position` = centre in px): `x = round(px.x / 20)`, `y = round(px.y / 20)`.
4. Pipe: `a` = v1 `from`, `b` = v1 `to` (ids and ports copied), `route = defaultRoute(anchor(a), anchor(b))`.
5. `defaultRoute(p, q)`:
   - If p and q share x or y: `[p, q]`.
   - Otherwise: `normalize([p, (m, p.y), (m, q.y), q])` with `m = floor((p.x + q.x) / 2)`. This mirrors the v1 step edge.
   - If `p == q`: the fixed detour `[p, (p.x+1, p.y), (p.x+1, p.y+1), (p.x, p.y+1), p]`, which keeps G1.
6. No `color`. Never write `-0`.

A v1 document with a broken reference (a pipe end whose id is not in the
document) cannot be anchored. It is refused as a corrupted or invalid drawing,
in the same way as a schema-invalid one.

The v1 contract details that differ from v2: `version` const 1; each pipe has
required `from` (component `out` port or junction) and `to` (component `in` port
or junction); `position` is any number (pixels); there are no `route` or
`color` fields; the error enum has 20 codes (no `pipe_open_end`,
`junction_dead_end` or `direction_conflict`); pipe results have no `direction`;
and the result `version` is 1.

## 8. Version 3

Version 3 adds the Airside drawing next to the water drawing. The v1 and v2
text above stays as history and is still the contract for v1 and v2 requests.
Plan references are to `docs/PLAN.md` section 59 (V2.1-T4).

Files: `schema/system-description.v3.schema.json` (request),
`schema/calculation-result.v3.schema.json` (result), `schema/examples/v3/`
(fixtures). Rust: `engine/src/drawing.rs` (`Drawing`, `parse_drawing`,
`Drawing::from_v2`), `engine/src/result.rs` (codes and result kinds).

### 8.1 Request

```json
{
  "version": 3,
  "components": [ ... ], "nodes": [ ... ], "pipes": [ ... ],
  "rooms": [ ... ], "duct_nodes": [ ... ], "ducts": [ ... ]
}
```

- **Top level.** `version` is 3. `components`, `nodes` and `pipes` are the v2
  water network, except for the coil changes below. `rooms`, `duct_nodes` and
  `ducts` are **required** arrays (possibly empty). Unknown fields are refused,
  as in v2.
- **Ids** are unique across all six arrays (`duplicate_id`). The prefixes `R`
  (rooms), `DJ` (duct junctions) and `D` (ducts) are a UI convention, not a
  schema rule. Every id, and every id in a pipe or duct end, must match the
  pattern of 1.2. The engine refuses one that does not with one
  `schema_violation` (HTTP 422, `version: 3` envelope).
- **Coil.** The v2 coil plus:
  - `airside: { position: GridPoint, connectors?: Connectors }`, **required**
    on every coil: its Airside placement and air-port layout;
  - `parameters`, one of two closed shapes selected by `coil_type`:
    - `"direct_load"`: `load_btu_hr` (> 0), `dt_f` (> 0), `mode`. The v2 fields
      and rules, plus `coil_type`.
    - `"air_side"`: every field below is required **except** `max_water_gpm`.

    | Field | Rule |
    |---|---|
    | `mode` | `heating` or `cooling` |
    | `leaving_air_temp_f` | −99.67…302 F |
    | `nominal.capacity_btu_hr`, `nominal.water_gpm`, `nominal.air_cfm` | each > 0 |
    | `nominal.entering_water_temp_f` | 32…250 F |
    | `nominal.entering_air_temp_f` | −99.67…302 F |
    | `configuration` | `parallel_flow`, `counter_flow`, `cross_flow_unmixed`, `cross_flow_water_mixed_air_unmixed`, `cross_flow_water_unmixed_air_mixed` |
    | `r_nominal`, `n_w`, `n_a` | 0 < value ≤ 1 |
    | `max_water_gpm` (**optional**) | number > 0; `null` is invalid |

- **Maximum water flow (`max_water_gpm`).** An optional absolute flow in GPM,
  on the same basis as `nominal.water_gpm`. Absent means the default of
  2 × `nominal.water_gpm`: the UI never writes the default into the file, so a
  coil that never set it keeps following its nominal flow. The schema checks
  `> 0` (0, a negative number and `null` are refused). The engine adds the
  rule JSON Schema cannot express: `max_water_gpm ≥ nominal.water_gpm`
  (`invalid_parameter`, field `parameters.max_water_gpm`, "Coil C1: its maximum
  water flow of 8.00 GPM is below its nominal water flow of 10.00 GPM. Enter at
  least the nominal flow, or clear the field to use 2 × nominal."). Equal is
  allowed. In the engine the field is `Option<f64>`: omitted is `None`, `null`
  is a `schema_violation`.
- **Direction rule (engine).** In heating, `nominal.entering_water_temp_f` must
  be above `nominal.entering_air_temp_f`; in cooling, below
  (`invalid_parameter`, field `parameters.nominal`).
- **Room** (`rooms[]`): `id`, optional `name`, `color` and `connectors`,
  `position`, and `parameters { mode, load_btu_hr (> 0), setpoint_f (−99.67…302),
  airflow_mode?, airflow_cfm? }`.
  It has no `type` field: the array says what it is. Ports: `in` is supply air,
  `out` is return air.

  | Field | Rule |
  |---|---|
  | `airflow_mode` (**optional**) | `"calculated"`, `"user"` or `"transfer"`; `null` is invalid. Absent means `"calculated"` (the room needs the flow that brings its return air to its setpoint). `"user"`: the room's flow is `airflow_cfm`. `"transfer"`: the room fixes no flow and takes the flow of its duct stream. The app removes the field when the mode is Calculated. |
  | `airflow_cfm` (**optional**) | number > 0; `null` is invalid. CFM at the room's supply-air temperature. Used only when `airflow_mode` is `"user"`. On a Calculated or Transfer room the engine checks that it is > 0 and otherwise ignores it. The app removes it on every mode change, so the field starts empty when a room is switched to User airflow. |

  The room `parameters` object stays closed. The schema has no `if`/`then`:
  "user mode without `airflow_cfm`" is the engine's `invalid_parameter` (field
  `parameters.airflow_cfm`), so a drawing that has just been switched to User
  airflow still passes the app's schema check.
  These fields were added to version 3 before v2 Phase 1 shipped. Files without
  them are unchanged (PLAN 67.4.5).
- **Duct junction** (`duct_nodes[]`): the v2 junction shape.
- **Duct** (`ducts[]`): the v2 pipe shape (`id`, optional `name` and `color`,
  optional `a`/`b` ends, `route`), with the same route invariants G1 to G3.
- **Ends.** A pipe end may name only a boiler, chiller, coil or water junction.
  A duct end may name only a room, an Air side coil or a duct junction. A wrong-network
  end is `invalid_port` (the id exists but has no port on that network). Port
  names stay `in` and `out` on both networks; the array the pipe or duct is in
  says which network is meant.

### 8.2 Result

`version` is 3 for a v3 request. The status, issue and top-level rules are
those of section 2. `results[id]` adds:

| `kind` | Fields |
|---|---|
| `coil` | the v2 fields; plus `air_side` if and only if it is an Air side coil |
| `room` | `mass_flow_lb_hr`, `cfm` (at supply temperature, the flow of its duct stream), `supply_temp_f`, `return_temp_f` (the room's actual outlet air temperature in every mode; the resulting room temperature in User airflow and Transfer modes), `load_btu_hr`, `airflow_mode` (the effective mode, always present) |
| `duct_junction` | `mass_flow_lb_hr`, `temp_f` |
| `duct` | `direction` (`a_to_b`/`b_to_a`), `mass_flow_lb_hr`, `cfm` (at the duct temperature), `temp_f` |

`air_side` holds `air_mass_flow_lb_hr`, `air_cfm`, `entering_air_temp_f`,
`leaving_air_temp_f`, `water_dt_f`, `effectiveness` and `ua_btu_hr_f`. Every
number is a raw `f64` in IP units. The air solve (V2.1-T6) computes the `room`,
`duct_junction` and `duct` values; they reach a response when the water stage
(V2.1-T7) lets a drawing with Air side coils succeed (see 8.5).

### 8.3 Issue codes: seven new codes (33 codes in all: 29 errors, 4 warnings)

| Code | Attached to | Raised when |
|---|---|---|
| `setpoint_wrong_side` | room (`parameters.setpoint_f`) or Air side coil (`parameters.leaving_air_temp_f`) | room: the supply air is not below (cooling) or above (heating) the setpoint, or, for a Calculated room after Transfer rooms, no airflow brings its return air to the setpoint (the lead-in form); coil: the leaving-air setpoint is not below (cooling) or above (heating) the entering air |
| `room_dt_too_small` | room | \|T_room − T_supply\| < 0.1 F (for a Calculated room after Transfer rooms: the setpoint is within 0.1 F of the air before them) |
| `coil_capacity_exceeded` | Air side coil | the setpoint cannot be reached even at the coil's maximum water flow (`max_water_gpm`, or 2 × the nominal water flow when absent) |
| `coil_water_temp_unusable` | Air side coil (`related_ids`: upstream sources) | the entering water is not warmer (heating) or colder (cooling) than the setpoint |
| `coil_no_air_flow` | Air side coil (`related_ids`: the ducts involved) | no duct on either air port, or no room on its air loop |
| `airside_coils_in_series` | each Air side coil of the stream (`related_ids`: the others) | two or more Air side coils share one water stream |
| `room_setpoint_missed` (**warning**) | any room: User airflow room (`parameters.airflow_cfm`), Transfer room or Calculated follower (`parameters.airflow_mode`; a follower's `related_ids` is its governor) | the resulting room temperature misses the setpoint by more than 0.5 F (0.28 K). The numbers are still shown |

Two existing codes also have a new use (no new code): `flow_conflict` on every
room involved when flow-setting rooms in one duct stream need flows more than
0.5 CFM apart (field `parameters.airflow_mode` on a Calculated room,
`parameters.airflow_cfm` on a User airflow room), and `flow_undetermined` on
each Transfer room of a duct stream whose flow no Calculated or User airflow
room sets (field `parameters.airflow_mode`, `related_ids` the ducts of the
stream). `invalid_parameter` also covers `airflow_cfm` ≤ 0 or not finite, and
User airflow with no `airflow_cfm` (field `parameters.airflow_cfm`).

Six are errors and `room_setpoint_missed` is a warning. All seven are in the v3
result schema only. The v2 result schema and its 26 codes (23 errors and 3
warnings) are unchanged, because a v1 or v2 request can never raise a new code.
`IssueCode::ALL` lists 33 codes; the contract test checks that the v3 enums
equal `ALL` and the v2 enums equal `ALL` minus the seven `V3_ONLY` codes.
V2.1-T6 and V2.1-T15 raise the room and air codes; V2.1-T7 raises the water
ones. Messages (PLAN 58 and 67; wording marked *T6/T7* is not fixed yet):

| Code | Message |
|---|---|
| `setpoint_wrong_side` | Room only (an Air side coil's direction follows its temperatures, V2.1.1-T3): "Room R2: it is set to cooling at 72.0 F, but the supply air reaching it is 75.0 F, which is warmer than the room. Its supply air is the return air of Room R1 (rooms in series), so set this room to Transfer or User airflow, or change the setpoints." Lead-in form: "Room R2: it is set to cooling at 75.0 F, but no airflow can bring it there. The air is 55.0 F before Room R1 (Transfer, upstream of it), and together with this room they cool the air by a net 6000 BTU/hr. Set this room to User airflow, or change the loads or setpoints." |
| `room_dt_too_small` | "Room R2: its setpoint of 72.05 F is within 0.1 F of the supply air reaching it (72.00 F), so it would need an enormous air flow. …" Its temperature difference is introduced by `within `. |
| `coil_capacity_exceeded` | "Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) it can only heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise the supply water temperature, increase the nominal capacity or the maximum water flow, or lower the setpoint." Cooling: "… cool the air to X F, above its Y F leaving air temperature." With `max_water_gpm` set, the flow reads e.g. "15.00 GPM (set on the coil)". |
| `coil_water_temp_unusable` | "Coil C2: the entering water (58.0 F) cannot move the air towards the setpoint (55.0 F). Lower the chilled water temperature or raise the leaving air temperature." |
| `coil_no_air_flow` | *T6* |
| `airside_coils_in_series` | "Coil C2: it is in series with Air side coil C1 on the water side. Air side coils in series are not supported yet; put them in parallel." |
| `room_setpoint_missed` | "Room R2: with its airflow of 1313.0 CFM it reaches 76.3 F, not its 75.0 F setpoint. To reach the setpoint, raise its airflow or lower the supply air temperature." Transfer: "Room R2: in Transfer mode it takes 1312.6 CFM from its duct stream and reaches 76.3 F, not its 75.0 F setpoint. To reach the setpoint, raise the airflow of its duct stream or lower the supply air temperature." Calculated follower (a room that carries the flow another room sets and misses its own setpoint, RC-V18): "Room R2: it carries 9.8 CFM, the flow Room R1 sets, and reaches 92.8 F, not its 92.0 F setpoint. To reach the setpoint, raise the airflow of its duct stream or lower the supply air temperature." |
| `reverse_flow` | The same text for every component of a stream whose flow nothing fixes (RC-V17, a room that asks for more air than reaches it): "Duct D6: the real flows need 1248.549 lb/hr to run backwards through Room R3 (out port to in port). At duct junction DJ2, where this duct's stream starts, the other ducts take 6242.744 lb/hr out but bring only 4994.195 lb/hr in, and the difference can only come back through this stream. Reverse flow through a component is not allowed: lower the flow taken out at DJ2, or give DJ2 another supply." The template is `{Link} {id}: the real flows need {flow:.3} lb/hr to run backwards through {components} (out port to in port). At {junction} {J}, where this {link}'s stream starts, the other {link}s take {out:.3} lb/hr out but bring only {in:.3} lb/hr in, and the difference can only come back through this stream. Reverse flow through a component is not allowed: lower the flow taken out at {J}, or give {J} another supply.` One issue per link of the stream, in link-id order, no field, `related_ids` the components of the stream. In water it reads "Pipe P1: the real flows need … lb/hr to run backwards through Boiler B1 (out port to in port). At junction J2, …" |

### 8.3.1 Rooms in series (transfer air) and airflow mode

Owner decisions of 2026-12-08 (SPEC R19.3, R21.2–R21.6; PLAN 67). Rooms may sit
in series on one duct stream (transfer air): a room's supply air is the
return air of the room before it. Each room has an **airflow mode**:

| Mode | The room's flow | Return air |
|---|---|---|
| `calculated` (default) | m = Q / (cp · \|T_set − T_in\|): the flow that brings the return air to the setpoint | the setpoint when the room sets its stream's flow; when it follows another flow-setting room (flows matched within 0.5 CFM), its actual return, which may miss the setpoint (warning above 0.5 F) |
| `user` | m = `airflow_cfm` × ρ(T_in) × 60, with T_in the room's supply-air temperature | the resulting room temperature, T_in ± Q / (m · cp) |
| `transfer` | none: it takes the flow of its duct stream, from the other rooms in it | the resulting room temperature |

- **Governor and followers.** The first Calculated or User airflow room of a
  stream in flow order is its **governor** and fixes the stream's flow. Every
  later one is a **follower** and carries that flow. A Transfer room is neither:
  it carries the stream's flow wherever it sits. Rooms in parallel branches each
  govern their own branch.
- **Match rule.** After the iteration has settled, each follower's own demand is
  evaluated at its real supply temperature and compared with the stream flow,
  both as CFM at the follower's supply-air temperature. They match when they
  differ by at most **0.5 CFM**. A mismatch is a `flow_conflict` on the governor
  (naming the followers) and on each follower (naming the governor), with the
  flow that would match, for example: "Room R2: it is in series with Room R1
  (transfer air), so both carry the same air. Room R1 sets 5875.5 lb/hr, which is
  1312.6 CFM at this room's 72.0 F supply air, but this room needs 5549.1 lb/hr to
  hold its 75.0 F setpoint. Flows in series must match: set this room to
  Transfer, or to User airflow at 1312.6 CFM, or give the difference another
  path, such as a bypass duct." Within 0.5 CFM the stream carries the governor's
  flow, so a User airflow follower may report a `cfm` up to 0.5 CFM away from
  what was typed.
- **Lead-in.** Transfer rooms just upstream of a Calculated governor are solved
  with it in one energy balance, m = (q_governor + Σ q_transfer) / (h(T_set) −
  h(T_e)), with T_e the air temperature before the first of them. The two lead-in
  errors are the `setpoint_wrong_side` and `room_dt_too_small` forms above.
- **A stream no room sets.** A Transfer room on a duct stream whose flow nothing
  sets (a closed duct loop, or a branch, whose rooms are all Transfer) is a
  `flow_undetermined` on each such room: "Room R1: it is in Transfer mode, so it
  takes the air of its duct stream, but no room in Calculated or User airflow mode
  sets the flow of that stream. Set this room, or another room in series with it,
  to Calculated or User airflow." The other `flow_undetermined` issues of the same
  calculation are dropped while it is reported. A Transfer room whose flow the
  junction balance fixes (for example on a common return) is not an error.
- **The setpoint warning.** Any room whose resulting temperature misses its
  setpoint by more than **0.5 F** gets the `room_setpoint_missed` warning; the
  numbers are still shown. In practice that is a User airflow room, a Transfer
  room or a Calculated follower (its flow matched the governor's within 0.5
  CFM, so its return can miss its setpoint, RC-V18); a Calculated governor
  never misses.
- **Reverse flow.** A stream whose flow no component fixes (a boiler, chiller,
  coil air outlet or Transfer room on it) must carry its flow in the drawn
  sense. This is judged on the real flows, never on the first guess, and the
  one `reverse_flow` text above names the components and the junction balance
  that forces the flow backwards (RC-V17; RC-V16 is the same drawing with a
  lighter room, which is forward and solves).
- **Water is untouched.** Direct load coils in series keep the v1 rule (0.5 % on
  every pass, the v1 `flow_conflict` text and `series_dt_adjusted`).
- **Room result.** `airflow_mode` is the effective mode and `cfm` is the stream
  flow at the room's supply temperature.

### 8.4 Versions on each side

| | v1 request | v2 request | v3 request | v4 request |
|---|---|---|---|---|
| engine | accepted (converted), result `version: 2`, unchanged | accepted, result `version: 2`, unchanged | accepted, result `version: 3`, unchanged | accepted (section 9), result `version: 4` |
| `GET /api/v1/health` `schema_version` | 4 (the newest request version accepted; it was 3) | | | |

Any other `version` (for example 5) is `unsupported_version`: "This engine
understands system description versions 1, 2, 3 and 4, but the document says
version 5. Set `version` to 4."

This holds for any well-formed body that the version 2, 3 or 4 types
can read: a v2-shaped document gets it in a `version: 2` envelope (with any
other validation issues, as before), a v3-shaped one in a `version: 3`
envelope, and a v4-shaped one (no `mode`) in a `version: 4` envelope, with no
other issue. A body that none can read stays one
`schema_violation` (HTTP 422); so does a body with an id that does not match
the pattern, whatever its version (a version 5 body then gets the `version: 2`
envelope). The first kind is, for example, a v1-shaped document (with
`from`/`to`) labelled 5.

### 8.5 Calculation of a version 3 drawing

- A v3 document with **no Airside object** (no room, no duct, no duct junction,
  and every coil `direct_load`) calculates through today's water path. The
  result is the v2 result with `version: 3`: same status, issues and numbers,
  bit for bit.
- A v3 document with **any room, duct, duct junction or Air side coil** is
  calculated in the stages of `docs/PLAN.md` 58.1, with no interim error
  (V2.1-T7 removed it):
  1. across the drawings: `duplicate_id` across the six arrays, and
     `invalid_port` for a wrong-network end, for example "Duct D3 ends at coil
     C2, which is a Direct load coil and has no air ports." (field `a` or `b`);
  2. the structure of both networks, reported together: the `invalid_parameter`
     field rules of 8.1 for Air side coils and rooms, `port_unconnected`,
     `port_multiple_pipes`, `no_source`, `direction_conflict`, ... (worded for
     rooms and ducts on the air network), and `airside_coils_in_series` on each
     of two or more Air side coils that share one water stream (field `null`,
     `related_ids` the others);
  3. the **air solve**: `setpoint_wrong_side` and `room_dt_too_small` on a
     room, `coil_no_air_flow`, `flow_conflict` and `temperature_out_of_range`
     (air range -99.67 to 302 F). An Air side coil has no wrong-side check: it
     cools when its leaving-air setpoint is below its entering air, heats when
     above, and is off (no water flow) when they are equal within 1e-9 F;
  4. the **coil rating**: a nominal capacity that the coil's configuration
     cannot give at its nominal flows is an `invalid_parameter` on
     `parameters.nominal.capacity_btu_hr` ("... at most 181,910 BTU/hr");
  5. the **water solve**, coupled to the air solve. Each Air side coil is a
     load whose water flow is the flow that gives the heat its air needs, at
     the water temperature entering it. At convergence a coil that cannot
     reach its setpoint is `coil_capacity_exceeded` (field
     `parameters.leaving_air_temp_f`; the message quotes the limit as "20.00
     GPM (2 × nominal)" or "15.00 GPM (set on the coil)") or
     `coil_water_temp_unusable` (`related_ids` the upstream sources). When
     mixed water feeds back into Air side coils and the flows do not settle in
     50 iterations, `not_converged` names the Air side coil with the largest
     change: "Coil C1: its water flow did not settle after 50 iterations. ...".
- When every stage passes the result is `ok`. `results` holds the water
  objects (an Air side coil with its `air_side` block, 8.2) and the air objects
  (rooms, duct junctions, ducts). `warnings` are the air warnings
  (`room_setpoint_missed`, in room-id order) followed by the water warnings
  (`mode_conflict`, `source_load_reversed`, ...). Any error gives `invalid` with
  empty `results`.

### 8.6 Migration v2 → v3 (`Drawing::from_v2`; the UI uses the same rule)

1. `version: 3`.
2. Every coil gets `parameters.coil_type: "direct_load"` (its other parameters
   are unchanged) and `airside: { position: <its water position> }`, with no air
   `connectors`.
3. `rooms`, `duct_nodes` and `ducts` are added as `[]`.
4. Nothing else changes: same ids, order, names, colours, connectors and routes.

The contract test checks that for every v1 and v2 request fixture that parses,
the water-only v3 path (`from_v2`, then calculate) gives the same status, the
same issues and bit-identical values as the v1/v2 path, in a `version: 3`
envelope, and the same text as the golden files with `version` changed.

### 8.7 Fixtures (`schema/examples/v3/`)

| Directory | Meaning |
|---|---|
| `valid/` | pass the schema. `water-only.json` and `ac5-parallel-coils.json` (migrated v2) calculate to `ok`; `rc-s.json` (RC-S: two Air side coils, three rooms, one chiller; the coupled reference case) and `rc-s-max-water.json` (the same with `max_water_gpm: 20` on C1) calculate to `ok`; `rc-r1.json` (one cooling room), `rc-r2.json` (one heating room) and `rc-n.json` (two cooling rooms on one coil, with duct junctions) are the air-network reference cases RC-R1, RC-R2 and RC-N and calculate to `ok` too; `rc-k-110.json` (RC-K at the 110 F setpoint: coil C on a 170 F boiler, a 96,000 BTU/hr heating room at 65 F, ratio 1.485318567 of the nominal water flow) and `rc-k-max-15.json` (the same with `max_water_gpm: 15`, same numbers) are the maximum-water-flow cases |
| `engine-invalid/` | pass the schema; the engine reports an error: `max_water_gpm` below nominal, water on the wrong side of the air, a duplicate id across networks, a duct end on a chiller, a pipe end on a room, no source, and (V2.1-T7) `rc-k-capacity-exceeded.json` (RC-K at the 120 F setpoint: `coil_capacity_exceeded`, "20.00 GPM (2 × nominal)", "116.1 F"), `rc-k-max-14-5.json` (the 110 F setpoint with `max_water_gpm: 14.5`: `coil_capacity_exceeded`, "14.50 GPM (set on the coil)"), `rc-k-max-9-99.json` (`max_water_gpm` 9.99 below the 10 GPM nominal: `invalid_parameter`), `coil-water-temp-unusable.json` (a 58 F chiller for a 55 F setpoint: `coil_water_temp_unusable`) and `airside-coils-in-series.json` (RC-S's two coils on one stream: `airside_coils_in_series` on both) |
| `invalid/` | fail the schema: missing `rooms`/`duct_nodes`/`ducts`, a coil without `airside`, an unknown or missing `coil_type`, `max_water_gpm` 0, −1 and `null`, a room with a `type`, a duct with a bad port, and so on. `max-water-gpm-null.json` and similar are structural (`schema_violation`); `max-water-gpm-zero.json` and similar parse and are reported per object |
| `results/` | pass the result schema: `water-only.result.json` (the real engine result), `rc-s.result.json` (the real result for `rc-s.json`: every object, the Air side coils with their `air_side` block), `rc-v1-series-pair.result.json`, `rc-v4-setpoint-miss.result.json` (with its `room_setpoint_missed` warning) and `rc-v9-series-transfer.result.json` (the real results of the three series cases), `air-kinds-shape.result.json` (shape example for the new kinds; the numbers are illustrative, not engine output) |

| Fixture | What is wrong |
|---|---|
| `v3/invalid/duct-route-one-point.json` | A duct `route` has one point (needs at least 2). UI-only data, so the engine may still calculate it (architect ruling on PR #89: the engine never reads a route, as for `v2/invalid/route-one-point.json`) |

The air errors of V2.1-T6 (`setpoint_wrong_side`, `room_dt_too_small`,
`coil_no_air_flow`) are tested by changing the valid fixtures in memory
(`engine/tests/airside_network.rs`), so no fixture is added to `engine-invalid/`
for them. The water-stage codes have their own fixtures (above); the other
field and cross-field rules of 57.2 are tested by changing `rc-s.json` in
memory (`engine/tests/coupled.rs`).

**Rooms in series and airflow modes (V2.1-T15).** The reference cases of
PLAN 67.6 (hand-worked values in `docs/reference/series_rooms_ref.out.txt`):

| Directory | Files |
|---|---|
| `valid/` | `rc-v1-series-pair.json` (a Calculated room then a matching User airflow room), `rc-v4-setpoint-miss.json` (the `room_setpoint_missed` warning), `rc-v5-parallel-user.json` (a User airflow room in a branch), `rc-v8-series-calculated-match.json` (two Calculated rooms that match at their real inlets), `rc-v9-series-transfer.json` (a Transfer room after the governor), `rc-v10-transfer-lead-in.json` (a Transfer room before a Calculated governor), `rc-v13-transfer-return-main.json` (a Transfer room on the common return), `rc-v16-transfer-branch-forward.json` (a Transfer branch whose flow the junction balance sets, forward and `ok`), `rc-v20-equal-room-loads.json` (two rooms of equal load on a split return: the orientation proxies are the seed flows, so it solves, with one `room_setpoint_missed` warning on R3). Each calculates to `ok` (V2.1-T7); `engine/tests/coupled.rs` checks the 67.6 values through `calculate_json` |
| `engine-invalid/` | `rc-v2-series-calculated-mismatch.json` and `rc-v3-series-user-mismatch.json` (`flow_conflict` on both rooms), `room-user-airflow-missing.json` (`invalid_parameter`), `rc-v11-transfer-lead-in-wrong-side.json` (`setpoint_wrong_side`, lead-in form), `rc-v12-all-transfer-ring.json` and `rc-v14-transfer-branch.json` (`flow_undetermined` on the Transfer rooms), `rc-v17-room-pulls-air-backwards.json` (`reverse_flow` on D6 and D7) |
| `invalid/` | `room-airflow-cfm-zero.json` (parses; the engine reports it), `room-airflow-cfm-null.json`, `room-airflow-mode-null.json`, `room-airflow-mode-unknown.json` (`"auto"`) (structural) |

`results/air-kinds-shape.result.json` now carries `"airflow_mode": "calculated"` on its room. The end-to-end
result fixtures for RC-V1, RC-V4 and RC-V9 are in `results/` (V2.1-T7).

## 9. Version 4

Version 4 (V2.1.1-T4, `docs/PLAN.md` 70.1) is the version 3 drawing with two
changes: a coil may be absent from a view, and loads are signed so there is no
`mode`. Schemas: `schema/system-description.v4.schema.json` and
`schema/calculation-result.v4.schema.json` (the v3 result schema with
`version: 4`). A v4 request gets a `version: 4` envelope. Everything else
(rooms, ducts, ports, the result shape and issue codes) is as in section 8.
The code list is unchanged; only some message texts changed.

### 9.1 Fields that differ from version 3

| Field | v3 | v4 |
|---|---|---|
| `version` | `3` | `4` |
| `mode` (coil parameters, room parameters) | `cooling` or `heating`, required | **removed**; any `mode` is a `schema_violation` naming it |
| Direct load coil `parameters.load_btu_hr` | number > 0 | signed number, **not 0** (schema `not: {const: 0}`; the engine agrees: `invalid_parameter`) |
| Room `parameters.load_btu_hr` | number > 0 | signed number; 0 is schema-valid but the engine refuses it for a Calculated room (`invalid_parameter` on `parameters.load_btu_hr`) |
| Coil `position` | required | optional: absent means "not placed in the Water view". The engine never reads placement: pipes connect only through their stored `a`/`b` ends, and the editor's geometric pass (70.3) makes sure no end references an unplaced coil. A request that still references one is calculated as connected (not checked, like G3). The water-side no-pipe errors apply to an unplaced coil that no pipe references |
| Coil `airside` | required | optional, and allowed only on an Air side coil: absent means "not placed in the Airside view". Same rule: ducts connect only through stored ends, and a duct that still references the coil is calculated as connected; `coil_no_air_flow` applies to an Air side coil with no `airside` and no ducts referencing it. A Direct load coil with `airside` is a `schema_violation` |

**Sign convention** (R31.3): positive = heat added to the fluid flowing
through (a cooling load on a room or a coil), negative = heat removed from it
(a heating load). The engine reads a signed load as entered; a Direct load coil
or Calculated room therefore needs a non-zero load.

### 9.2 Migration v3 → v4 (`Drawing`/`DrawingV4` in `drawing.rs`; the UI will use the same rule)

| v3 | v4 |
|---|---|
| room cooling Q | +Q |
| room heating Q | −Q |
| Direct load coil cooling Q | +Q |
| Direct load coil heating Q | −Q |
| Air side coil `mode` | dropped |
| Direct load coil `airside` | dropped |
| everything else | unchanged |

Calculating a v3 drawing and its v4 conversion gives the same bytes, apart from
`"version": 3` becoming `4` (L83). Measured scope: `engine/tests/contract_v4.rs`
(`every_v3_fixture_has_a_v4_counterpart_...`) calculates every v3 fixture under
`valid/`, `engine-invalid/` and `invalid/` (65 files) with its v4 counterpart and
fails if a fixture has neither a counterpart nor a listed exception. 61 pairs
are compared for exact equality of the whole answer (version 3 → 4 only); in a
`schema_violation` message the serde location ` at line N column M` is masked
first, because the conversion deletes the `mode` lines and so moves it (17 of the
29 `invalid/` pairs differ only so, 8 match exactly). Four fixtures are
explicit 70.1.1 exceptions, each with its pinned v4 outcome:

| v3 fixture | v4 outcome |
|---|---|
| `invalid/air-side-unknown-field` | `schema_violation`; the expected-field list no longer names `mode` |
| `invalid/direct-load-with-air-field` | `schema_violation`; the expected-field list is `load_btu_hr` or `dt_f` |
| `invalid/coil-without-airside` | valid (`v4/valid/coil-without-airside.json`, status `ok`) |
| `invalid/room-load-zero` | schema-valid; the engine gives `invalid_parameter` on `parameters.load_btu_hr` ("Room R1: load must not be zero. ...") |

`engine/tests/contract_v4.rs` also checks the conversion of every valid and
engine-invalid fixture. v1 and v2 documents keep their own paths and bytes.

### 9.3 Fixtures (`schema/examples/v4/`)

`valid/`, `engine-invalid/` and `results/` hold the converted copy of every v3
fixture (a result differs from its v3 result only in `"version": 4`). Not
converted one to one:

| File | What it shows |
|---|---|
| `invalid/direct-load-with-airside.json`, `direct-load-load-zero.json`, `direct-load-with-mode.json`, `air-side-with-mode.json`, `room-with-mode.json`, `version-3-with-v4-shape.json` | schema refusals new in v4 |
| `valid/coil-without-airside.json` | the v3 refusal that is now valid (an unplaced Air side coil is v4 data); `valid/coil-without-position.json` is a coil with no Water position |
| `engine-invalid/room-load-zero.json` | was a v3 schema refusal; in v4 the schema accepts it and the engine refuses it |
| `engine-invalid/air-coil-unplaced-airside.json`, `coil-unplaced-water.json` | `coil_no_air_flow`, and the no-pipe errors for a coil |
| `engine-invalid/self-connected-pipe.json` | one pipe from `B1` `out` back to `B1` `in`: today's answer is `invalid_pipe` ("both of its ends are on `B1`"); pinned so a change shows up |
| `valid/ac5-two-rooms.json`, `results/ac5-two-rooms.result.json` | AC5's water side with C1 an Air side coil serving RC-N's two rooms R1 and R2 (C2 and C3 stay Direct load) |
