# System description schema and result contract (version 1)

This is the human-readable description of the contract between the UI and the
calculation engine. The machine-readable source of truth is:

| File | What |
|---|---|
| [`schema/system-description.v1.schema.json`](../schema/system-description.v1.schema.json) | The request: a `SystemDescription` (JSON Schema draft 2020-12) |
| [`schema/calculation-result.v1.schema.json`](../schema/calculation-result.v1.schema.json) | The response: a `CalculationResult` |
| `schema/examples/valid/*.json` | Requests that pass the schema and parse in the engine |
| `schema/examples/invalid/*.json` | Requests that must fail the schema; the engine never returns `status: "ok"` for them |
| `schema/examples/results/*.json` | Sample responses that must pass the result schema |

Both sides test against these files: Rust (`engine/tests/contract.rs`, using the
`jsonschema` crate) and TypeScript (`ui/src/model/schema.test.ts`, using `ajv`).
The Rust types are in `engine/src/model.rs` and `engine/src/result.rs`; the TS
types are in `ui/src/model/schema.ts`. If you change one, change them all.

Units are US customary. The unit is part of every numeric field name: `_f`,
`_btu_hr`, `_lb_hr`, `gpm`. Water only.

---

## 1. Request: `SystemDescription`

```json
{
  "version": 1,
  "components": [
    { "id": "B1", "type": "boiler", "name": "Boiler 1",
      "position": { "x": 100, "y": 200 },
      "parameters": { "supply_temp_f": 180 } },
    { "id": "C1", "type": "coil", "name": "AHU-1 HW coil",
      "position": { "x": 400, "y": 200 },
      "parameters": { "load_btu_hr": 60000, "dt_f": 20, "mode": "heating" } }
  ],
  "nodes": [ { "id": "J1", "position": { "x": 300, "y": 220 } } ],
  "pipes": [
    { "id": "P1", "from": { "id": "B1", "port": "out" }, "to": { "id": "J1" } },
    { "id": "P2", "from": { "id": "J1" }, "to": { "id": "C1", "port": "in" } }
  ]
}
```

### 1.1 Top level

| Field | Type | Required | Meaning |
|---|---|---|---|
| `version` | integer, must be `1` | yes | Schema version. Any other integer gives `unsupported_version`. Parsed as a signed 64-bit integer (see 1.7). |
| `components` | array of component | yes | Boilers, chillers, coils. May be empty in the schema; an empty list gives `empty_system`. |
| `nodes` | array of junction | yes | Junctions (pipe nodes). May be empty. |
| `pipes` | array of pipe | yes | Directed pipes. May be empty. |

No other fields are allowed anywhere (`additionalProperties: false` on every
object). An unknown field is a structural error.

### 1.2 Ids and names

| Field | Rule |
|---|---|
| `id` | String matching `^[A-Za-z][A-Za-z0-9_-]{0,63}$`. Unique across components, nodes and pipes together (the schema cannot express cross-array uniqueness; the engine reports `duplicate_id`). The UI generates `B<n>` boiler, `CH<n>` chiller, `C<n>` coil, `J<n>` junction, `P<n>` pipe, with `n` = 1 + the highest number in use for that prefix. |
| `name` | Optional display label, at most 64 characters. Allowed on components, junctions and pipes. The engine ignores it. |

### 1.3 Position

`position` is `{ "x": number, "y": number }` in canvas pixels. Required on
components and nodes (not on pipes). The engine ignores it. The UI writes
multiples of the grid size, 20.

### 1.4 Components

Every component has `id`, `type`, optional `name`, `position` and `parameters`.
The `type` selects the allowed `parameters`:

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
or chiller, `out` is supply and `in` is return.

### 1.5 Nodes (junctions)

A junction has `id`, optional `name` and `position`. It has no ports and no
parameters. A pipe endpoint that refers to a junction has no `port` field.

### 1.6 Pipes

| Field | Type | Meaning |
|---|---|---|
| `id` | id | Unique id. |
| `name` | string, optional | Display label. |
| `from` | endpoint | Where the pipe starts. Flow runs from `from` to `to`. |
| `to` | endpoint | Where the pipe ends. |

An endpoint is `{ "id": string, "port"?: "in" | "out" }`.

Port rules:

- `from` must be a component `out` port or a junction. In the schema, `from.port`
  may only be `"out"`.
- `to` must be a component `in` port or a junction. In the schema, `to.port`
  may only be `"in"`.
- On a component end, `port` is required. On a junction end it must be absent.
  The schema cannot check this (it does not know what the id refers to); the
  engine reports it as `invalid_port`.
- Each component port takes exactly one pipe. Branching happens only at
  junctions.

### 1.7 Two kinds of invalid input

| Kind | Examples | What the engine does |
|---|---|---|
| **Structural** | Not JSON; trailing text or a second JSON value after the document; a JSON array where an object is required; an explicit `null` for `name` or `port`; a missing or mistyped field; an unknown field; an unknown `type`; a port name other than `in`/`out`; a non-integral or out-of-range `version` | `parse_system` rejects the whole document with **one** system-level `schema_violation` issue. The message includes the JSON path. HTTP 422. |
| **Value** | A number out of range (`dt_f` 0, negative load, supply 300 F); bad references; bad ports; bad topology; `version` 2 or -1 | The document parses. Validation returns per-object issues. HTTP 200 with `status: "invalid"`. |

The JSON Schema also encodes the value constraints (`exclusiveMinimum`,
`minimum`/`maximum`, the `from`/`to` port enums, `version` const 1). That is for
documentation and for the UI's tests. The schema is therefore *stricter* than
the parser: for example `dt_f: 0` fails the schema but parses, and the engine
reports it as `invalid_parameter` on that coil.

Example structural message (`invalid/missing-parameters.json`):

```
The system description is not valid at `components[1]`: missing field `parameters` at line 25 column 3. Fix that field and try again.
```

The path points at the nearest component (`components[1]`), not at a field
inside it, because component kinds are decoded through an internally tagged
enum. The message still names the offending field.

Parser rules that match the schema:

- **One document.** After the document only whitespace may follow. Trailing text
  or a second JSON value is one `schema_violation` at the document root (`.`).
  A JSON syntax error carries the closest JSON path, or `.` when none is known.
- **Objects only.** Every object-shaped type (the document, `position`,
  `parameters`, components, junctions, pipes, endpoints) must be a JSON object.
  An array (a positional encoding such as `[100, 200]`) is a `schema_violation`.
- **Omitted is not `null`.** `name` and `port` may be left out. An explicit
  `null` is a `schema_violation`.
- **`version` is a signed 64-bit integer (`i64`).** Any JSON number with an
  integral value that fits in `i64` is accepted, so `1.0` is `1`. `2` and `-1`
  parse and then give `unsupported_version` from validation. A fraction (`1.5`),
  a string (`"1"`) or an integral value outside the `i64` range (for example
  `9223372036854775808`) is a `schema_violation`. `version` is read as a
  double, the same as in JavaScript, Ajv and the Rust schema validator, so a
  spelling that rounds to an integer is that integer (for example,
  `1.0000000000000001` is `1`). The `i64` range check applies after rounding:
  `9223372036854775807.0` rounds to 2^63 and is a `schema_violation`, while
  `-9223372036854775809` rounds to `i64::MIN` and gives `unsupported_version`.

---

## 2. Response: `CalculationResult`

```json
{
  "version": 1,
  "status": "ok",
  "results": {
    "B1": { "kind": "boiler", "mass_flow_lb_hr": 8151.102, "gpm": 16.7734,
            "inlet_temp_f": 164.6938, "outlet_temp_f": 180.0, "load_btu_hr": 125000.0 },
    "C1": { "kind": "coil", "mass_flow_lb_hr": 2994.925, "gpm": 6.163,
            "inlet_temp_f": 180.0, "outlet_temp_f": 160.0, "load_btu_hr": 60000.0 },
    "J1": { "kind": "junction", "mass_flow_lb_hr": 8151.102, "temp_f": 180.0 },
    "P1": { "kind": "pipe", "mass_flow_lb_hr": 8151.102, "gpm": 16.7734, "temp_f": 180.0 }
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
| `version` | integer, always `1` | Schema version. |
| `status` | `"ok"` or `"invalid"` | `"ok"` if and only if `errors` is empty. |
| `results` | object keyed by object id | On success: one entry for every component, junction and pipe. With `"invalid"` it is `{}`: no partial numbers are ever returned next to errors. |
| `errors` | array of issue | Empty when `status` is `"ok"`, non-empty when `"invalid"`. Only error codes (section 3). |
| `warnings` | array of issue | Never block results. Only warning codes (section 3). |

The result schema enforces: `ok` implies `errors` is empty; `invalid` implies
`results` is `{}` and `errors` is non-empty.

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
| `field` | string or `null` | Dotted path within that object (for example `parameters.dt_f`, `ports.in`, `from`), or `null`. |
| `related_ids` | array of string | Other objects involved (for example the other coil in a series conflict). Always present, possibly empty. |

All five keys are always present in the JSON (nulls are written, not omitted).

| Code | Severity | Attached to | Raised when |
|---|---|---|---|
| `schema_violation` | error | system | Body is not JSON, or structurally not a v1 description (HTTP 422) |
| `unsupported_version` | error | system | `version` is not 1 |
| `empty_system` | error | system | No components |
| `duplicate_id` | error | each duplicate | An id is used more than once |
| `invalid_parameter` | error | component | Non-finite value, load ≤ 0, dT ≤ 0, supply temperature outside 32–250 F |
| `unknown_reference` | error | pipe (`field`: `from`/`to`) | Endpoint id does not exist |
| `invalid_port` | error | pipe | Port missing on a component end, present on a junction end, `from` on an `in` port, or `to` on an `out` port |
| `invalid_pipe` | error | pipe | `from` and `to` are the same object |
| `port_unconnected` | error | component (`field`: `ports.in`/`ports.out`) | A component port has no pipe |
| `port_multiple_pipes` | error | component (`related_ids`: the pipes) | A component port has more than one pipe |
| `node_no_inlet` / `node_no_outlet` | error | junction | Junction has no incoming / outgoing pipe |
| `no_source` | error | every object not reachable downstream of a source | Coil with no source, stream with no path to a source |
| `flow_undetermined` | error | each pipe of an undetermined stream | Flow split not fixed by any coil (parallel sources, bypass, decoupler) |
| `flow_conflict` | error | the junctions/coils involved | Series coils needing different flows (beyond tolerance), or a junction mass balance that coil flows make impossible |
| `reverse_flow` | error | pipe | Solved flow is negative (pipe drawn against the flow) |
| `zero_flow` | error | pipe | Solved flow is zero (dead branch) |
| `temperature_out_of_range` | error | object producing it | A computed temperature falls outside 32–250 F |
| `not_converged` | error | system | Outer iteration did not converge in 50 iterations |
| `internal_error` | error | system | A defensive check failed. A bug, never expected. |
| `mode_conflict` | warning | coil | Heating coil with no boiler upstream, or cooling coil with no chiller upstream |
| `source_load_reversed` | warning | source | Boiler removing heat or chiller adding heat (for example two sources in series) |
| `series_dt_adjusted` | warning | coil | Coil in series whose flow was set by an upstream coil; the message gives the actual dT when it differs from the input by more than 0.01 F |

That is 20 error codes and 3 warning codes, 23 in all. In the result schema,
`errors[].code` accepts only the error codes and `warnings[].code` only the
warning codes.

`calculate` validates the system, iterates the flow and temperature solves
until the coil flows settle (relative change < 1e-10, at most 50 iterations,
otherwise `not_converged`), and returns the results of section 2 with any
warnings. Any error gives `status: "invalid"` with empty `results`.

---

## 4. Tolerances

Constants used by the engine (defined in `solve.rs` / `flow.rs` / `water.rs`
by later tasks; listed here because they are part of the contract):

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
the edges (`engine/src/units.rs`, task T3):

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

## 6. Fixtures

| Fixture | What it is |
|---|---|
| `valid/single-loop.json` | One boiler, one coil, two pipes, no junctions |
| `valid/ac5-parallel-coils.json` | The acceptance case: boiler 180 F, three heating coils in parallel (60,000 BTU/hr dT 20; 40,000 dT 15; 25,000 dT 10) with supply and return junctions |
| `valid/chiller-parallel.json` | Chiller 44 F, two cooling coils in parallel (120,000 dT 12; 60,000 dT 10) |
| `valid/series-coils.json` | Boiler and two coils in series with consistent flows |
| `valid/two-loops.json` | An independent boiler loop and chiller loop on one canvas |
| `valid/boiler-chiller-series.json` | A boiler and a chiller in series in one loop with a cooling coil |
| `invalid/dt-zero.json` | `dt_f` is 0 (value error) |
| `invalid/negative-load.json` | `load_btu_hr` is negative (value error) |
| `invalid/supply-temp-too-high.json` | `supply_temp_f` is 300 (value error) |
| `invalid/pipe-from-in-port.json` | A pipe starts at an `in` port (value error, `invalid_port`) |
| `invalid/pipe-to-out-port.json` | A pipe ends at an `out` port (value error, `invalid_port`) |
| `invalid/bad-version.json` | `version` is 2 (value error, `unsupported_version`) |
| `invalid/missing-parameters.json` | A coil has no `parameters` (structural) |
| `invalid/unknown-field.json` | A boiler has an extra parameter `flow_gpm` (structural) |
| `invalid/unknown-type.json` | A component has `type: "valve"` (structural) |
| `results/ac5.result.json` | The AC5 result using the independent IAPWS-95 reference values (PLAN section 5), rounded to 3 decimals for flows and 4 for the rest |
| `results/ok-with-warnings.result.json` | A successful result carrying two warnings |
| `results/invalid.result.json` | An `invalid` result with two errors and empty `results` |
