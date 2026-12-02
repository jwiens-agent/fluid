# PLAN: fluid v1, a hydronic system design tool

Status: proposed by the architect, for owner approval.
Source of truth for requirements: [SPEC.md](../SPEC.md). This plan says how it gets built.
Where this plan and SPEC.md disagree, SPEC.md wins and the conflict is a defect in this plan.

---

## 1. Architecture

```
 Browser (localhost:5173)                         Local process (127.0.0.1:8080)
 ┌──────────────────────────────────────┐         ┌─────────────────────────────────────┐
 │ ui/  TypeScript + React + Vite       │         │ api/  fluid-api (binary, axum)      │
 │                                      │  POST   │   POST /api/v1/calculate            │
 │  Canvas (React Flow)  ─┐             │ /api/v1 │   GET  /api/v1/health               │
 │  Inspector             ├─ store ──── serialize ──────►  parse → engine::calculate     │
 │  JSON view (read-only) │  (zustand)  │ (Vite   │                │                    │
 │  Results overlay  ◄────┘             │  proxy) │ engine/  fluid-engine (library)     │
 │  localStorage autosave               │ ◄────── │   model → validate → flow → thermal │
 └──────────────────────────────────────┘ result  │   water properties (IAPWS-IF97)     │
                                            JSON  └─────────────────────────────────────┘
                 schema/  JSON Schemas + example fixtures = the contract both sides test against
```

### Components

| Component | What it is | Owns |
|---|---|---|
| `engine/` (crate `fluid-engine`, lib) | Pure calculation library. No HTTP, no I/O, no UI knowledge. | Serde model of the system description, validation, flow solve, thermal solve, water properties, result and issue types. |
| `api/` (crate `fluid-api`, bin) | Thin axum HTTP wrapper around the engine. | Routing, body limits, HTTP status mapping, bind address. No calculation logic. |
| `ui/` | Vite + React + TypeScript single-page app. | Drawing, input validation, serialization to the contract, display formatting, localStorage. No calculation logic. |
| `schema/` | JSON Schema (draft 2020-12) files and example fixtures. | The UI/engine contract. Both sides run contract tests against these files. |

### Data flow

1. The user edits the drawing. The UI store holds React Flow `nodes`/`edges` with domain data in `node.data` / `edge.data`.
2. `serialize(nodes, edges)` (pure function) produces a `SystemDescription` (section 2). This one function feeds the JSON view, localStorage, and Calculate, so all three always agree.
3. Calculate: `POST /api/v1/calculate` with the description. The Vite dev server proxies `/api` to the engine API, so no CORS is needed.
4. The API calls `fluid_engine::parse_system` then `fluid_engine::calculate`, and returns a `CalculationResult` (section 2.4).
5. The UI stores the result keyed by object id and overlays it on nodes and pipes. Issues attach to objects by id. Any edit to the drawing clears the result, so stale numbers are never shown.

### Decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| D1 | Cargo workspace: `engine` lib + `api` bin | SPEC: engine testable without HTTP. Keeps axum and tokio out of the engine. |
| D2 | axum 0.8 + tokio, bind `127.0.0.1:8080` (override with `FLUID_ADDR`) | Standard, small, local only. Loopback bind so nothing is exposed on the LAN. |
| D3 | Vite dev proxy `/api` → `http://127.0.0.1:8080` (override with `FLUID_API_URL`), no CORS layer | One origin in the browser. No CORS configuration to get wrong. |
| D4 | React Flow (`@xyflow/react` v12) | SPEC default. Built-in `snapToGrid`, custom nodes with typed handles, connection validation, delete key, edge labels. No custom canvas code needed. |
| D5 | zustand store holding React Flow `nodes`/`edges` (the standard React Flow pattern), plus pure `serialize`/`deserialize` | Works with React Flow internals (measured sizes, selection) instead of fighting them. Serialization stays pure and unit-testable. |
| D6 | Hand-written JSON Schema files are the contract. Rust serde types and TS types mirror them. Shared fixtures in `schema/examples/` are tested by both sides (Rust `jsonschema`, TS `ajv`). | Contract stays language-neutral and readable. Drift shows up as a failing test on either side, with no codegen step. |
| D7 | Water properties: IAPWS-IF97 Region 1 basic equation at a fixed 50 psia | Industrial standard, closed form, ~100 lines. Measured agreement with IAPWS-95 is far inside the 0.5% acceptance (section 3). |
| D8 | Coil mass flow from the enthalpy difference: `m = Q / |h(T_in) − h(T_out)|` | Exact integral-mean cp (the SPEC's allowed refinement). Makes the energy balance close exactly with enthalpy mixing (source load = Σ coil loads). |
| D9 | Flow solve: reduce pipes to "streams", then linear mass balance at branching junctions, solved by dense Gaussian elimination with rank and provenance tracking | Topology-agnostic. Rank deficiency and inconsistency map directly to per-object `flow_undetermined` / `flow_conflict` errors. |
| D10 | Thermal solve: a linear system in pipe enthalpies (source rows fix outlet enthalpy, which breaks the cycle at the source). Outer fixed-point loop on coil flows. | Works for any well-posed arrangement, including recirculation/injection loops that a topological sort cannot order. |
| D11 | Validation collects all issues, never fails fast. Any error means `status: "invalid"` and empty `results`. | SPEC rule 7: clear per-object errors, no wrong numbers. |
| D12 | Temperatures outside 32–250 F are errors, not extrapolations | That is the documented validity range of the property model (SPEC rule 5). |
| D13 | Each component port takes exactly one pipe. Branching only happens at junctions. | Every component has one inlet stream and one outlet stream, which keeps the graph rules simple and the errors clear. |
| D14 | Pipes render as orthogonal step edges between snapped ports. Users make bends and branches with junctions. | React Flow has no free bend points without custom code. Snapped nodes plus grid-aligned handles keep every pipe endpoint and junction on the grid. See open question Q1. |
| D15 | One autosaved drawing in localStorage key `fluid.drawing.v1`, saved as the same `SystemDescription` JSON | Survives reload with no extra format. The saved data is the contract, so it is schema-validated on load. |
| D16 | Single CI job on ubuntu-latest, path-filtered, no matrix | Minimum Actions minutes (section 9). |
| D17 | Rust edition 2024, toolchain pinned in `rust-toolchain.toml` to the stable version current at scaffold time. Node 24 LTS (`ui/.nvmrc`). | Reproducible lint results. A new clippy release can't break CI unannounced. |
| D18 | No new dependencies after the scaffold without flagging it on the card | Parallel tasks must not conflict on `Cargo.toml`, `Cargo.lock` or `package-lock.json`. |

---

## 2. System description schema (UI ↔ engine contract)

Files (task T2):
- `schema/system-description.v1.schema.json`: request document, JSON Schema draft 2020-12.
- `schema/calculation-result.v1.schema.json`: response document.
- `schema/examples/valid/*.json`: must pass the schema and parse in the engine.
- `schema/examples/invalid/*.json`: must fail the schema. The engine must never return `status: "ok"` for them.
- `schema/examples/results/*.json`: sample results that must pass the result schema.
- `docs/SCHEMA.md`: the human-readable description of the same thing.

### 2.1 Request: `SystemDescription` (version 1)

```json
{
  "version": 1,
  "components": [
    { "id": "B1", "type": "boiler", "name": "Boiler 1",
      "position": { "x": 100, "y": 200 },
      "parameters": { "supply_temp_f": 180 } },
    { "id": "CH1", "type": "chiller",
      "position": { "x": 100, "y": 500 },
      "parameters": { "supply_temp_f": 44 } },
    { "id": "C1", "type": "coil", "name": "AHU-1 HW coil",
      "position": { "x": 400, "y": 200 },
      "parameters": { "load_btu_hr": 60000, "dt_f": 20, "mode": "heating" } }
  ],
  "nodes": [
    { "id": "J1", "position": { "x": 300, "y": 220 } }
  ],
  "pipes": [
    { "id": "P1", "from": { "id": "B1", "port": "out" }, "to": { "id": "J1" } },
    { "id": "P2", "from": { "id": "J1" }, "to": { "id": "C1", "port": "in" } }
  ]
}
```

Rules:
- `version`: integer, must be `1`. Anything else gives `unsupported_version`.
- `id`: string matching `^[A-Za-z][A-Za-z0-9_-]{0,63}$`, unique across components, nodes and pipes together. The UI generates `B<n>` (boiler), `CH<n>` (chiller), `C<n>` (coil), `J<n>` (junction), `P<n>` (pipe), with `n` = 1 + the highest number in use for that prefix.
- `name`: optional display label, up to 64 characters. The engine ignores it.
- `position`: `{x, y}` in canvas pixels. Required on components and nodes. The engine ignores it. The UI writes multiples of the grid size (20).
- `type`: `"boiler" | "chiller" | "coil"`. `parameters` depends on the type:
  - boiler, chiller: `supply_temp_f` (number, 32 ≤ T ≤ 250).
  - coil: `load_btu_hr` (number > 0), `dt_f` (number > 0), `mode` (`"heating" | "cooling"`).
- Ports: every component has exactly two ports, `in` and `out`. For a boiler or chiller, `out` is supply and `in` is return.
- `nodes` are junctions. They have no ports and no parameters. A pipe endpoint that refers to a node has no `port` field.
- `pipes[].from` / `pipes[].to`: `{ "id": string, "port"?: "in" | "out" }`. Flow runs from `from` to `to`. `from` must be a component `out` port or a node. `to` must be a component `in` port or a node.
- `additionalProperties: false` everywhere. Unknown fields are structural errors.
- Two kinds of invalid input:
  - **Structural** (bad JSON, missing or mistyped field, unknown field, unknown `type`): the engine's `parse_system` rejects the document as a whole with one system-level `schema_violation` issue whose message includes the JSON path (use `serde_path_to_error`). HTTP 422.
  - **Value** (numbers out of range, dT ≤ 0, bad references, bad ports, bad topology): the document parses, and validation returns per-object issues. HTTP 200 with `status: "invalid"`. The JSON Schema also encodes the value constraints (`exclusiveMinimum`, `minimum`/`maximum`) for documentation and for the UI's ajv tests, but the engine must still report them per object rather than as a parse failure.

Implementation hint (Rust): `#[serde(flatten)]` does not combine with `deny_unknown_fields`. Adjacent tagging (`#[serde(tag = "type", content = "parameters")]`) on a kind enum, plus custom handling of the common fields, is one way to meet the "unknown fields rejected" criterion. The criterion is fixed. The technique is the developer's choice.

### 2.2 Units and naming

US customary throughout. The unit is part of every numeric field name (`_f`, `_btu_hr`, `_lb_hr`, `gpm`). The engine works internally in SI for the property equations and converts at the edges (`engine/src/units.rs`). Exact conversion constants:

| Quantity | Constant |
|---|---|
| T[K] | (T[F] − 32) × 5/9 + 273.15 |
| enthalpy | 1 BTU/lb = 2.326 kJ/kg (International Table) |
| heat capacity | 1 BTU/(lb·F) = 4.1868 kJ/(kg·K) |
| density | 1 kg/m³ = 0.062427960576145 lb/ft³ |
| volume | 1 ft³ = 7.480519480519 US gal |
| pressure | 1 psia = 0.00689475729 MPa |
| volumetric flow | GPM = m[lb/hr] / ρ[lb/ft³] × 7.480519480519 / 60 |

### 2.3 Engine public API (fixed by T2, implemented by T2–T6)

```rust
// fluid_engine
pub fn parse_system(json: &str) -> Result<SystemDescription, Issue>; // Issue.code = schema_violation
pub fn calculate(desc: &SystemDescription) -> CalculationResult;    // never panics on any parsed input
pub fn calculate_json(json: &str) -> CalculationResult;            // parse + calculate, for convenience

pub mod water {   // all take/return US units; Err(OutOfRange) outside 32..=250 F
    pub const T_MIN_F: f64 = 32.0;
    pub const T_MAX_F: f64 = 250.0;
    pub const P_REF_PSIA: f64 = 50.0;
    pub fn enthalpy_btu_lb(t_f: f64) -> Result<f64, OutOfRange>;
    pub fn cp_btu_lb_f(t_f: f64) -> Result<f64, OutOfRange>;
    pub fn density_lb_ft3(t_f: f64) -> Result<f64, OutOfRange>;
    pub fn temperature_from_enthalpy_f(h_btu_lb: f64) -> Result<f64, OutOfRange>;
}
```

Internal module signatures (`validate`, `graph`, `flow`, `thermal`, `solve`) belong to the developer. Their responsibilities are fixed in section 4.

### 2.4 Response: `CalculationResult` (version 1)

```json
{
  "version": 1,
  "status": "ok",
  "results": {
    "B1": { "kind": "boiler", "mass_flow_lb_hr": 8151.1, "gpm": 16.773,
            "inlet_temp_f": 164.69, "outlet_temp_f": 180.0, "load_btu_hr": 125000.0 },
    "C1": { "kind": "coil", "mass_flow_lb_hr": 2994.9, "gpm": 6.163,
            "inlet_temp_f": 180.0, "outlet_temp_f": 160.0, "load_btu_hr": 60000.0 },
    "J1": { "kind": "junction", "mass_flow_lb_hr": 8151.1, "temp_f": 180.0 },
    "P1": { "kind": "pipe", "mass_flow_lb_hr": 8151.1, "gpm": 16.773, "temp_f": 180.0 }
  },
  "errors": [],
  "warnings": []
}
```

- `status`: `"ok"` if and only if `errors` is empty. With `"invalid"`, `results` is `{}`. No partial numbers are ever returned next to errors.
- `results` is a flat map keyed by object id (ids are globally unique). On success it has one entry for every component, node and pipe.
- Component results (`kind` = boiler, chiller, coil): `mass_flow_lb_hr`, `gpm`, `inlet_temp_f`, `outlet_temp_f`, `load_btu_hr`.
  - The GPM basis is the coil inlet temperature (SPEC) and the source supply temperature, i.e. its outlet (SPEC "GPM at supply temperature").
  - For a coil, `load_btu_hr` is the input load. For a boiler it is the heat added, m·(h_out − h_in). For a chiller it is the heat removed, m·(h_in − h_out). A source is positive when it does its normal job.
  - For a source, `inlet_temp_f` is the return temperature.
- Junction results: `mass_flow_lb_hr` (total throughput) and `temp_f` (mixed outlet temperature).
- Pipe results: `mass_flow_lb_hr`, `gpm` (at the pipe temperature), `temp_f`.
- Numbers are raw `f64`. All rounding is display formatting in the UI.

### 2.5 Issues (error model)

```json
{ "code": "invalid_parameter", "message": "Coil C2: design dT must be greater than 0 F (got 0).",
  "object_id": "C2", "field": "parameters.dt_f", "related_ids": [] }
```

- `object_id`: the object the UI highlights, or `null` for system-level issues.
- `field`: dotted path within that object, or `null`.
- `related_ids`: other objects involved, for example the other coil in a series conflict. The UI may highlight these secondarily.
- `message`: one plain-English sentence that names the object and says what to fix. The UI shows it verbatim.
- Codes are a closed enum, defined in T2. Adding a code is a contract change.

| Code | Severity | Attached to | Raised when |
|---|---|---|---|
| `schema_violation` | error | system | Body is not JSON, or structurally not a v1 description (HTTP 422) |
| `unsupported_version` | error | system | `version` ≠ 1 |
| `empty_system` | error | system | No components |
| `duplicate_id` | error | each duplicate | Id used more than once |
| `invalid_parameter` | error | component | Non-finite value, load ≤ 0, dT ≤ 0, supply temp outside 32–250 F |
| `unknown_reference` | error | pipe (`field`: `from`/`to`) | Endpoint id does not exist |
| `invalid_port` | error | pipe | Port missing on a component end, present on a node end, `from` on an `in` port, or `to` on an `out` port |
| `invalid_pipe` | error | pipe | `from` and `to` are the same object |
| `port_unconnected` | error | component (`field`: `ports.in`/`ports.out`) | A component port has no pipe |
| `port_multiple_pipes` | error | component (`related_ids`: the pipes) | A component port has more than one pipe |
| `node_no_inlet` / `node_no_outlet` | error | junction | Junction has no incoming / outgoing pipe |
| `no_source` | error | every object not reachable downstream of a source outlet | Coil with no source, stream with no path to a source |
| `flow_undetermined` | error | each pipe of an undetermined stream | Flow split not fixed by any coil (parallel sources, bypass, decoupler) |
| `flow_conflict` | error | the junctions/coils involved | Series coils needing different flows (beyond tolerance), or a junction mass balance that coil flows make impossible |
| `reverse_flow` | error | pipe | Solved flow is negative (pipe drawn against the flow) |
| `zero_flow` | error | pipe | Solved flow is zero (dead branch) |
| `temperature_out_of_range` | error | object producing it | A computed temperature falls outside 32–250 F |
| `not_converged` | error | system | Outer iteration did not converge in 50 iterations |
| `internal_error` | error | system | A defensive check failed. This is a bug, never expected. |
| `mode_conflict` | warning | coil | Heating coil with no boiler upstream, or cooling coil with no chiller upstream |
| `source_load_reversed` | warning | source | Boiler removing heat or chiller adding heat (for example two sources in series) |
| `series_dt_adjusted` | warning | coil | Coil in series whose flow was set by an upstream coil. The message gives the actual dT when it differs from the input by more than 0.01 F. |

HTTP mapping (`api/`):

| Route | Status | Body |
|---|---|---|
| `POST /api/v1/calculate` | 200 | `CalculationResult` (`status` ok or invalid) |
| `POST /api/v1/calculate` | 422 | `CalculationResult` with a single `schema_violation` |
| `POST /api/v1/calculate` | 413 | `CalculationResult` with a single `schema_violation` ("request larger than 1 MB") |
| `GET /api/v1/health` | 200 | `{"status":"ok","engine_version":"<crate version>","schema_version":1}` |

The response body always has the `CalculationResult` shape, so the UI has one code path for every outcome.

---

## 3. Water properties (resolves SPEC open question 1)

**Choice: IAPWS-IF97 Region 1 basic equation** (Gibbs free energy, 34 terms; IAPWS R7-97(2012), section 5.1, Table 2 coefficients), evaluated at a fixed reference pressure of **50 psia (0.344738 MPa)**.
- Region 1 is valid for liquid from 273.15 K, for p ≥ p_sat(T). Saturation at 50 psia is about 281 F, so the whole 32–250 F range is compressed liquid at 50 psia. (At 14.7 psia, water would boil at 212 F.)
- Properties used: specific volume → density, enthalpy h, cp = ∂h/∂T.
- Inverse T(h): Newton iteration on the forward equation (dh/dT = cp), tolerance 1e-9 F, at most 50 iterations, started from the linear guess. The IF97 backward equation T(p,h) is **not** used: it is only consistent to 25 mK, while Newton gives exact round trips.

**Accuracy, measured by the architect** (own IF97 implementation in Python vs IAPWS-95 from the `iapws` 1.5.5 package, 32–250 F in 2 F steps, at 50 psia):

| Property | Max deviation from IAPWS-95 |
|---|---|
| density | 0.0015 % |
| cp | 0.069 % (at 250 F) |
| enthalpy difference over any 20 F span | 0.059 % |
| IF97 Table 5 program-verification values (v, h, cp at three points) | reproduced to 9 significant digits |

**Pressure sensitivity** (IAPWS-95 at 180 F): from 14.7 to 150 psia, density changes 0.04% and cp changes 0.05%. A fixed 50 psia reference is a negligible simplification for hydronic systems (typically 12–100 psig).

Overall: property error is below 0.1% across 32–250 F, more than 5× inside the SPEC's 0.5% acceptance tolerance.

Reference values for tests (IAPWS-95, 50 psia; T3 must assert IF97 within 0.01% density and 0.1% cp of these):

| T (F) | ρ (lb/ft³) | cp (BTU/lb·F) |
|---|---|---|
| 32 | 62.42589 | 1.00751 |
| 68 | 62.32300 | 0.99916 |
| 104 | 61.94871 | 0.99809 |
| 140 | 61.38556 | 0.99943 |
| 176 | 60.67371 | 1.00225 |
| 212 | 59.83491 | 1.00676 |
| 248 | 58.88079 | 1.01346 |
| 250 | 58.82453 | 1.01390 |

IF97 Table 5 check values (SI, from the release): T = 300 K, p = 3 MPa → v = 0.100215168e-2 m³/kg, h = 115.331273 kJ/kg, cp = 4.17301218 kJ/(kg·K). T = 300 K, p = 80 MPa → v = 0.971180894e-3, h = 184.142828, cp = 4.01008987. T = 500 K, p = 3 MPa → v = 0.120241800e-2, h = 975.542239, cp = 4.65580682.

---

## 4. Solving algorithm

The engine works on a generic directed graph and assumes no topology. Vertices are components and junctions. Edges are pipes; pipe direction is flow direction.

### 4.1 Validate and build the graph (`validate.rs`, `graph.rs`)

1. Version, empty system, ids, parameters (all value checks in section 2.5).
2. Resolve pipe endpoints and check port rules. Every component port must have exactly one pipe (D13). Every junction needs at least one inlet and one outlet.
3. Reachability: forward search from every source `out` port, following pipes and passing through components (in → out) and junctions. Every object not reached gets `no_source`. This also covers "no sources at all" (every object unreached) and closed loops with no source.
4. For each coil, record its **upstream sources**: a backward search that stops at source outlets. This is used for the initial temperature guess and for `mode_conflict`.

If any errors exist, stop and return all of them.

### 4.2 Mass flow (`flow.rs`, `linalg.rs`)

Unknowns are mass flows. Coils fix them. Sources and pipes pass them through. Junctions conserve them.

1. **Streams.** Union-find over pipes: join each component's inlet and outlet pipe, and join the two pipes of any junction with exactly one inlet and one outlet (a pass-through or bend). Each resulting stream carries one mass flow.
2. **Fixed streams.** A stream with one or more coils is fixed. With several coils (series), walk the stream in flow direction from its entry. The first coil's required flow becomes the stream flow. Every other coil's required flow must be within **0.5%** of it, otherwise `flow_conflict` on those coils (related: the governing coil). Downstream series coils get `series_dt_adjusted` when their actual dT differs from the input by more than 0.01 F.
3. **Junction balance.** For each branching junction (any junction that is not a pass-through): Σ inlet streams − Σ outlet streams = 0. Move the fixed streams to the right-hand side. Unknowns are the free streams (no coil: mains, source streams, bypasses).
4. **Solve** with dense Gaussian elimination and partial pivoting (pivot threshold 1e-9). Augment with an identity block so every reduced row knows which junction equations it came from.
   - **Rank-deficient** (a free stream has no pivot, or appears in the null space): `flow_undetermined` on every pipe of each undetermined stream, with the adjacent junctions in `related_ids`. Examples: two sources in parallel, a bypass with no coil, a primary/secondary decoupler.
   - **Inconsistent** (a zero row with a non-zero right-hand side): `flow_conflict` on the junctions in that row's provenance, with the coils on the fixed streams touching them in `related_ids`.
   - A single redundant equation per connected loop is normal (the sum of all junction equations is identically zero). It is not an error.
5. **Sign check.** Flow < −ε gives `reverse_flow`. |flow| ≤ ε gives `zero_flow`, where ε = 1e-9 × max(1, largest coil flow).

### 4.3 Temperatures (`thermal.rs`)

Given all pipe flows, solve for one enthalpy per pipe (the enthalpy leaving the pipe's `from` object). This is a linear system with one equation per pipe p leaving object o:

| o is | Equation |
|---|---|
| boiler/chiller | h_p = h(T_supply). Fixed, independent of the inlet. **This breaks the cycle at the source.** |
| coil (heating) | h_p = h_in − Q/m |
| coil (cooling) | h_p = h_in + Q/m |
| junction | (Σ m_i) · h_p − Σ m_i · h_i = 0 over its inlet pipes i (all outlets share the mixed enthalpy; diverging leaves temperature unchanged) |

Because 4.1 guarantees every object is reachable from a source and 4.2 guarantees all flows are positive, the matrix is non-singular. It has the structure of an absorbing Markov chain with the sources absorbing. The system is solved with the same `linalg.rs` routine. A singular matrix is reported as `internal_error`, because it cannot happen for validated input. The linear form also handles recirculation/injection loops (a junction fed by both a source path and a loop), where a topological sort would fail.

Temperatures come from `water::temperature_from_enthalpy_f`. An enthalpy outside [h(32 F), h(250 F)] gives `temperature_out_of_range` on the producing object.

### 4.4 Outer iteration (`solve.rs`)

Coil flows depend on coil inlet temperatures, and inlet temperatures depend on flows through mixing.

```
for each coil: T_in⁰ = supply temp of its first upstream source (from 4.1)
m_c = Q / |h(T_in) − h(T_in ∓ dT)|                  (∓: heating −, cooling +)
repeat up to 50 times:
    flows  = flow_solve(m_c)            (errors → return them)
    temps  = thermal_solve(flows)        (errors → return them)
    m_c'   = Q / |h(T_in) − h(T_in ∓ dT)| with T_in from temps
    if max_c |m_c' − m_c| / m_c < 1e-10: done
    m_c = m_c'
else: not_converged
```

For a single source feeding parallel coils, this converges in two passes (inlet temperatures equal the supply temperature). Property variation is weak (cp changes about 1.5% over the range), so the map is a strong contraction in general.

When it converges, a coil that governs its stream has an outlet of exactly T_in ∓ dT, and the energy balance closes: Σ source loads = Σ heating loads − Σ cooling loads, to round-off.

### 4.5 Results and warnings

Build the result map (section 2.4). Then emit warnings:
- `mode_conflict` (SPEC open question 2, resolved as the SPEC assumes: the mode is user-set and only checked). A heating coil with no boiler among its upstream sources, or a cooling coil with no chiller among them.
- `source_load_reversed`.
- `series_dt_adjusted`.

Warnings never block results.

### 4.6 Supported arrangements

| Arrangement | v1 behaviour |
|---|---|
| One source, supply/return headers, N parallel coils (SPEC acceptance) | Solved |
| Series coils with consistent flows (within 0.5%) | Solved, upstream coil sets the flow |
| Series coils with inconsistent flows | `flow_conflict` |
| Two independent loops on one canvas (e.g. boiler loop + chiller loop) | Solved independently |
| Two sources in series in one loop, including boiler + chiller (SPEC open question 3: allowed, the UI does not block) | Solved. The second source resets the temperature. Warnings flag reversed loads and mode conflicts. |
| Injection/recirculation loop where every stream's flow is fixed by coils | Solved via the linear enthalpy system |
| Two sources in parallel, each branch with its own coil in series | Solved (each branch flow is fixed by its coil) |
| Two sources in parallel on a common header (no coil in the source branches) | `flow_undetermined` (v1 sources have no flow input) |
| Bypass or decoupler pipe with no coil | `flow_undetermined` |
| Closed loop with no source | `no_source` |

### 4.7 Tolerances (constants in `solve.rs` / `flow.rs`, documented in `docs/SCHEMA.md`)

| Constant | Value |
|---|---|
| Series coil flow agreement | 0.5 % relative |
| Zero-flow threshold | 1e-9 × max(1, largest coil flow) lb/hr |
| Pivot threshold | 1e-9 |
| Convergence | max relative coil-flow change < 1e-10; 50 iterations max |
| T(h) Newton | 1e-9 F; 50 iterations max |

Performance target: a 200-coil parallel system computes in under 1 s in a debug-build test.

---

## 5. Independent reference values (oracles for tests)

Computed by the architect with IAPWS-95 (Python `iapws` 1.5.5, 50 psia). This is independent of the engine's IF97 code. Method: m = Q / (h_in − h_out); mixed return temperature by mass-weighted enthalpy, inverted by bisection. Tests assert within 0.5% (SPEC AC5). The expected engine deviation is under 0.1%.

**AC5: boiler, supply 180 F, three heating coils in parallel** (fixture `schema/examples/valid/ac5-parallel-coils.json`):

| Object | Input | Mass flow (lb/hr) | GPM | T in → out (F) |
|---|---|---|---|---|
| C1 | 60,000 BTU/hr, dT 20 | 2994.925 | 6.1630 (at 180 F) | 180 → 160 |
| C2 | 40,000 BTU/hr, dT 15 | 2661.556 | 5.4770 | 180 → 165 |
| C3 | 25,000 BTU/hr, dT 10 | 2494.621 | 5.1334 | 180 → 170 |
| Boiler | supply 180 F | 8151.102 | 16.7734 (at 180 F) | return 164.6938 → 180; load 125,000 BTU/hr |

ρ(180 F) = 60.58649 lb/ft³ and cp(180 F) = 1.00266 BTU/lb·F. With the SPEC's base rule (cp at inlet temperature) the coil flows come out 0.05–0.10% lower, which is also within 0.5%. For comparison, the rule-of-thumb GPM = Q/(500·dT) gives 6.00 GPM for C1, 2.6% off. That is why the SPEC forbids it.

**AC6: mixing at a converging junction.** 1000 lb/hr at 180 F + 3000 lb/hr at 140 F → T_mix = **150.0115 F** (a plain mass-weighted average of temperatures would give 150.0000 F). Assert within 0.01 F.

**Chiller loop: supply 44 F, two cooling coils in parallel** (fixture `chiller-parallel.json`):

| Object | Input | Mass flow (lb/hr) | GPM (at 44 F) | T in → out (F) |
|---|---|---|---|---|
| C1 | 120,000 BTU/hr, dT 12 | 9981.721 | 19.9338 | 44 → 56 |
| C2 | 60,000 BTU/hr, dT 10 | 5987.828 | 11.9579 | 44 → 54 |
| Chiller | supply 44 F | 15969.549 | 31.8917 | return 55.2500 → 44; load 180,000 BTU/hr |

ρ(44 F) = 62.43029 lb/ft³. The reproduction script is in Appendix A.

---

## 6. UI design

- **Layout** (shell from T1): a toolbar on top (Calculate button + status, drawing menu), a canvas in the centre with a palette, and a right side panel with tabs: Inspector | JSON | Issues.
- **Canvas** (`@xyflow/react`): `snapToGrid`, `snapGrid=[20,20]`, line background with gap 20.
  - Component nodes are 80×40 px (4×2 cells), with the `in` handle centred on the left edge and the `out` handle centred on the right edge. Handle centres sit on grid points.
  - The junction node is drawn centred on a grid point, using a per-node origin so that its position *is* that grid point.
  - Pipes are `step` edges with an arrow marker at the target.
  - Palette: click Boiler / Chiller / Coil / Junction to add at the snapped viewport centre (drag-and-drop optional). Select and press Delete/Backspace (or the Inspector's Delete button) to remove; attached pipes go too.
- **Connection rules** (`ui/src/model/connections.ts`, pure, used by `isValidConnection`): source handle must be a component `out` or a junction; target must be a component `in` or a junction; no self-connections; a component port with an existing pipe rejects a second one; no duplicate pipe between the same endpoints.
- **Store API** (`ui/src/store.ts`, zustand, T8). Later tasks consume this and do not change it, except T12.
  ```ts
  nodes: FluidNode[]; edges: PipeEdge[]; selectedId: string | null;
  result: CalculationResult | null; calc: { state: 'idle' | 'running' | 'error'; message?: string };
  invalidFields: Record<string, string>;            // fieldKey → message, from the Inspector
  onNodesChange; onEdgesChange; onConnect;           // React Flow handlers
  addComponent(type, position); addJunction(position);
  updateParameters(id, patch); rename(id, name); deleteObject(id); select(id | null);
  setFieldValidity(fieldKey, message | null);
  loadDocument(doc: SystemDescription); clearDrawing();
  setCalcState(...); setResult(result | null);
  ```
  Every action that changes the document (add, move end, connect, delete, parameter change, rename, load, clear) sets `result = null`.
- **Inspector**: shows the selected object's id, editable name, parameters (numeric text fields; coil mode select) and, after T12, its results and issues.
  - A field keeps a local draft string. A valid value is committed to the store. An invalid one shows an inline message, is not committed, and registers in `invalidFields`.
  - Rules: finite number; load > 0; dT > 0; supply temperature 32–250. Calculate is disabled while `invalidFields` is non-empty.
- **JSON view**: read-only `<pre>` of `JSON.stringify(serialize(nodes, edges), null, 2)`, updated live, with a Copy button.
- **Results overlay** (T12):
  - Component nodes show mass flow, GPM and T in → out.
  - Pipes show an edge label with lb/hr, GPM and T.
  - Objects with errors get a red outline and the message in a tooltip. Objects with warnings get an amber outline.
  - The Issues tab lists all issues, system-level first, and clicking one selects the object.
  - Formatting: lb/hr 0 decimals with thousands separators, GPM 2 decimals, temperatures 1 decimal F, loads 0 decimals BTU/hr.
- **Persistence**:
  - Autosave `serialize()` to localStorage key `fluid.drawing.v1`, debounced 500 ms, on every document change. Load on startup through `deserialize`.
  - If saved data is unparseable, schema-invalid or a different version: start empty, show a dismissible notice, and do not overwrite the stored value until the user edits.
  - "New drawing" asks for confirmation, then clears.
- **No calculation in the UI**: the UI never computes flows, GPM, temperatures or properties. Input validation and number formatting are the only numeric logic.

---

## 7. Repository layout

```
fluid/
├── Cargo.toml                 # workspace: members = ["engine", "api"]          (T1)
├── Cargo.lock                                                                   (T1)
├── rust-toolchain.toml        # pinned stable + rustfmt, clippy                  (T1)
├── engine/                    # crate fluid-engine (lib)
│   ├── Cargo.toml             # serde, serde_json, serde_path_to_error; dev: jsonschema (default-features = false)   (T1)
│   ├── src/lib.rs             # module decls (T1); parse_system/calculate (T2 stub, T6 wiring)
│   ├── src/model.rs  result.rs                                                   (T2)
│   ├── src/units.rs  water.rs                                                    (T3)
│   ├── src/validate.rs  graph.rs                                                 (T4)
│   ├── src/linalg.rs  flow.rs                                                    (T5)
│   ├── src/thermal.rs  solve.rs                                                  (T6)
│   └── tests/ contract.rs (T2) water.rs (T3) validation.rs (T4) flow.rs (T5)
│              acceptance.rs topology.rs mixing.rs (T6)
├── api/                       # crate fluid-api (bin)
│   ├── Cargo.toml             # fluid-engine, axum, tokio; dev: tower, http-body-util  (T1)
│   ├── src/main.rs            # health route (T1); calculate + config (T7)
│   └── tests/http.rs                                                             (T7)
├── schema/
│   ├── system-description.v1.schema.json
│   ├── calculation-result.v1.schema.json
│   └── examples/{valid,invalid,results}/*.json                                   (T2)
├── ui/
│   ├── package.json  package-lock.json  .nvmrc  vite.config.ts  vitest setup  eslint.config.js  tsconfig*.json  index.html   (T1)
│   └── src/
│       ├── main.tsx  App.tsx  App.css  test/setup.ts  App.test.tsx               (T1)
│       ├── model/schema.ts  schema.test.ts                                       (T2)
│       ├── model/serialize.ts  ids.ts  defaults.ts  connections.ts (+ tests)  store.ts (+ test)   (T8)
│       ├── canvas/Canvas.tsx  Palette.tsx  nodes/*  edges/*  (+ tests)           (T9; overlay edits T12)
│       ├── inspector/*   json/*                                                  (T10; results section T12)
│       ├── storage/persistence.ts  DrawingMenu.tsx (+ tests)                     (T11)
│       └── api/client.ts  results/CalculateButton.tsx  IssuesPanel.tsx  format.ts (+ tests)   (T12)
├── .github/workflows/ci.yml                                                      (T1)
├── docs/PLAN.md  SCHEMA.md (T2)  OWNER_GUIDE.md (T13)
├── README.md                  # quickstart (T1 minimal, T13 final)
└── SPEC.md
```

T1 creates every module file listed above as a stub: a Rust file with a doc comment, and a TS component that renders a placeholder. T1 also writes all `mod` declarations and the `App.tsx` wiring. That is why parallel tasks only ever touch their own files.

---

## 8. Running locally

Prerequisites: Rust via rustup (the pinned toolchain installs automatically), Node 24 LTS with npm, plus a C linker (macOS: Xcode Command Line Tools via `xcode-select --install`; Windows: Visual Studio C++ Build Tools, "Desktop development with C++", run from PowerShell; Linux: build-essential). Works on macOS, Linux and Windows; README.md gives bash and PowerShell variants where commands differ. Peak memory during the first `cargo build` is well under 4 GB, comfortable on a 16 GB machine.

```bash
# terminal 1: engine API on http://127.0.0.1:8080
cargo run -p fluid-api            # FLUID_ADDR=127.0.0.1:9000 to change

# terminal 2: UI on http://localhost:5173 (proxies /api to the engine)
cd ui && npm ci && npm run dev    # FLUID_API_URL=http://127.0.0.1:9000 if the API port changed

# tests and lint (same as CI)
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
cd ui && npm run lint && npm run typecheck && npm test && npm run build
```

---

## 9. CI rules

`.github/workflows/ci.yml` (T1). Acceptance criteria:
- Triggers: `pull_request` and `workflow_dispatch` only. No `push` (main changes only through merged PRs whose head already passed). No `schedule`.
- `paths-ignore: ['**/*.md', 'docs/**']` on `pull_request`, so Markdown/docs-only PRs (like this plan) skip CI.
- `concurrency: { group: "ci-${{ github.event.pull_request.number || github.ref }}", cancel-in-progress: true }`.
- `permissions: contents: read`.
- Exactly one job, named `ci`, `runs-on: ubuntu-latest`, `timeout-minutes: 10`. No matrix, no other OS, no separate gate job.
- Separate workflow, owner-approved: `.github/workflows/portability.yml` is a permanent cross-platform check that runs alongside `ci` on every code PR (same `paths-ignore`, plus `workflow_dispatch`). Jobs: macos-latest (bash) and windows-latest (pwsh, plus a Windows PowerShell 5.1 step). They run the documented test, build, start-engine and health-check commands (fmt/clippy/lint stay in `ci`). The macOS and Windows jobs must be green before merge. It does not change any rule for `ci.yml`.
- Steps, in order:
  1. checkout
  2. Rust toolchain from `rust-toolchain.toml`
  3. `Swatinem/rust-cache`
  4. `actions/setup-node` with `node-version-file: ui/.nvmrc`, `cache: npm`, `cache-dependency-path: ui/package-lock.json`
  5. `cargo fmt --all --check`
  6. `cargo clippy --workspace --all-targets -- -D warnings`
  7. `cargo test --workspace`
  8. in `ui/`: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`
- No browser end-to-end tests in CI (Playwright browsers cost minutes and memory). UI tests run in Vitest + jsdom. End-to-end checks are manual tester steps on T9, T12 and T13.

---

## 10. Risks and open questions for the owner

Open questions. Each has a default this plan implements unless the owner says otherwise:

| # | Question | Default in this plan |
|---|---|---|
| Q1 | SPEC says "pipe vertices snap to the grid". Are user-placed bend points required in v1? | No. Pipes are orthogonal step edges between grid-aligned ports, and bends/branches are made with junctions (D14). Free bend points would need a custom edge type and a schema field (`pipes[].vertices`, an additive change); suggested for v1.1. |
| Q2 | Series coils: both coils "fix" the flow per SPEC rule 2. | Allowed only when their required flows agree within 0.5%. The upstream coil sets the flow and the downstream coil's actual dT is reported (warning). Otherwise `flow_conflict`. The alternative, "downstream series coils are load-at-given-flow", would change the coil input semantics. |
| Q3 | Parallel sources and primary/secondary decouplers. | `flow_undetermined` error. v1 sources have no flow input. A later version could add a source flow fraction or pump flow. |
| Q4 | Coil cp basis. | Enthalpy difference (exact mean cp, D8) rather than cp at inlet. They differ by ≤ 0.1% in AC5. |
| Q5 | Property reference pressure. | Fixed 50 psia (effect ≤ 0.05% vs 14.7–150 psia). |

Spec open questions resolved: (1) IAPWS-IF97 Region 1, accuracy in section 3. (2) Coil mode is user-set, with a `mode_conflict` warning. (3) A boiler and chiller in one loop is allowed when well-posed, and the UI does not block it.

Risks:
- **IF97 coefficient transcription errors.** Mitigated by the Table 5 verification values and the IAPWS-95 reference table (T3 tests).
- **React Flow under jsdom.** It needs a `ResizeObserver`/`DOMMatrix` mock (T1 test setup) and has limited interaction fidelity. Mitigated by keeping logic in pure functions (serialize, connections, store) and having the tester check canvas behaviour manually in a real browser.
- **Floating-point rank decisions** in the flow solve. Coefficients are small integers and flows are well scaled, so the pivot threshold of 1e-9 is safe. Tests cover near-degenerate cases.
- **Contract drift** between the Rust, TS and JSON Schema copies. Mitigated by the shared fixtures validated by both test suites, and by the engine-output-validates-against-result-schema test (T6).
- **CI cold build time** (axum + tokio + jsonschema ≈ 2–3 min) against the 10-minute cap. `jsonschema` has default features off, so there is no HTTP stack in dev-deps. rust-cache covers warm runs.
- **Docs-only PRs skip CI.** If `ci` is ever made a required status check, Markdown-only PRs would wait forever for it. Keep it non-required, or add a path-aware required-check workaround later.

---

## 11. Task list

Legend: **[OWNER APPROVAL BEFORE MERGE]** marks tasks that make a real design decision (scaffold, contract, solver). All other accepted tasks merge automatically.
"Files" lists the only files a task may create or edit. A task that finds it needs another file, or a new dependency, flags it on its card instead of editing.

Parallel waves (no two tasks in a wave share a file):

| Wave | Tasks |
|---|---|
| 1 | T1 |
| 2 | T2 ∥ T3 |
| 3 | T4 ∥ T7 ∥ T8 |
| 4 | T5 ∥ T9 ∥ T10 ∥ T11 |
| 5 | T6 |
| 6 | T12 |
| 7 | T13 |

T3 may still be running in wave 3; it shares no files with T4, T7 or T8.

---

### T1: Repo scaffold and CI  **[OWNER APPROVAL BEFORE MERGE]**
- **Depends on:** none
- **Build:**
  - Cargo workspace with `engine` (lib `fluid-engine`) and `api` (bin `fluid-api`), and `rust-toolchain.toml`. All dependencies listed in section 7 go in now.
  - Engine module stubs for every file in section 7, with `mod` declarations in `lib.rs`.
  - `api/src/main.rs`: an axum server on `FLUID_ADDR` (default `127.0.0.1:8080`) with `GET /api/v1/health` only.
  - `ui/`: Vite + React + TS app.
    - `package.json` scripts `dev`, `build`, `lint`, `typecheck`, `test`.
    - Dependencies: `react`, `react-dom`, `@xyflow/react`, `zustand`. Dev dependencies: `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `ajv`, `eslint` + `typescript-eslint` + `eslint-plugin-react-hooks`.
    - Committed `package-lock.json`, `.nvmrc` (24).
    - `vite.config.ts` with the `/api` proxy (`FLUID_API_URL`) and vitest config (jsdom, `src/test/setup.ts` with ResizeObserver/DOMMatrix mocks).
    - App shell layout (section 6) mounting placeholder components from every UI file listed in section 7.
  - `.github/workflows/ci.yml` per section 9.
  - `.gitignore` (target/, node_modules/, dist/).
  - Minimal README quickstart (the section 8 commands).
- **Files:** everything in section 7 marked (T1), plus the stubs.
- **Acceptance criteria:**
  1. `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` pass.
  2. In `ui/`: `npm ci && npm run lint && npm run typecheck && npm test && npm run build` pass.
  3. With `cargo run -p fluid-api` and `npm run dev` both running, `curl http://localhost:5173/api/v1/health` returns the health JSON through the proxy.
  4. `ci.yml` meets every bullet in section 9 (tester checks each one). The PR shows a green `ci` run on its head SHA, in under 10 minutes.
  5. The engine crate has no dependency on axum/tokio (`cargo tree -p fluid-engine` shows none).
- **Tests required:** an api health-route test using `tower::ServiceExt::oneshot` (no real port); a UI `App.test.tsx` smoke test that renders the shell.

### T2: System description schema and contract  **[OWNER APPROVAL BEFORE MERGE]**
- **Depends on:** T1
- **Build:**
  - Both JSON Schemas exactly as in section 2.
  - Fixtures:
    - `valid/`: `single-loop.json`, `ac5-parallel-coils.json` (section 5 inputs), `chiller-parallel.json`, `series-coils.json`, `two-loops.json`, `boiler-chiller-series.json`.
    - `invalid/`: at least `dt-zero.json`, `negative-load.json`, `missing-parameters.json`, `unknown-field.json`, `unknown-type.json`, `bad-version.json`, `pipe-from-in-port.json`.
    - `results/`: `ac5.result.json` using section 5 numbers, plus one `invalid` result.
  - Rust `model.rs` (serde request types) and `result.rs` (result, issue, `IssueCode` enum with exactly the section 2.5 codes, snake_case).
  - In `lib.rs`: `parse_system`, `calculate_json`, and a `calculate` stub returning `status: invalid` with one `internal_error` "solver not implemented".
  - TS mirror types in `ui/src/model/schema.ts`.
  - `docs/SCHEMA.md` documenting every field, unit, port rule, result field, GPM basis, issue code and tolerance.
- **Files:** `schema/**`, `engine/src/model.rs`, `engine/src/result.rs`, `engine/src/lib.rs`, `engine/tests/contract.rs`, `ui/src/model/schema.ts`, `ui/src/model/schema.test.ts`, `docs/SCHEMA.md`.
- **Acceptance criteria:**
  1. Every `valid/` fixture passes both JSON Schemas' request validation (Rust `jsonschema` and TS `ajv` 2020) and parses with `parse_system`.
  2. Every `invalid/` fixture fails ajv and Rust JSON Schema validation. Structural ones (`missing-parameters`, `unknown-field`, `unknown-type`) make `parse_system` return `schema_violation` with a JSON path in the message. Value ones parse successfully.
  3. Every `results/` fixture passes the result schema on both sides. A serialized `CalculationResult` built in Rust passes the result schema.
  4. `IssueCode` serializes to exactly the snake_case strings in section 2.5. A test lists them all.
  5. `docs/SCHEMA.md` covers every field in both schemas (tester spot-checks against the schema files).
- **Tests required:** `engine/tests/contract.rs` (fixtures × schema × parse; serde round trip of every valid fixture is lossless) and `ui/src/model/schema.test.ts` (ajv over all fixtures).

### T3: Water properties
- **Depends on:** T1
- **Build:** `units.rs` (section 2.2 constants and F/K helpers) and `water.rs` (IF97 Region 1 at 50 psia, US-unit API from section 2.3, Newton T(h)), per section 3.
- **Files:** `engine/src/units.rs`, `engine/src/water.rs`, `engine/tests/water.rs`.
- **Acceptance criteria:**
  1. The three IF97 Table 5 points reproduce v, h and cp to a relative 1e-8 (SI internal function).
  2. Density within 0.01% and cp within 0.1% of every row of the section 3 IAPWS-95 table.
  3. `temperature_from_enthalpy_f(enthalpy_btu_lb(T))` returns T within 1e-9 F for T = 32..250 in 0.5 F steps.
  4. `enthalpy_btu_lb` increases strictly across the range.
  5. Inputs below 32 F or above 250 F (and NaN) return `Err(OutOfRange)`, and so do enthalpies outside [h(32), h(250)]. Exactly 32 and 250 are accepted.
- **Tests required:** all five criteria as unit or integration tests, plus a units test for each conversion constant.

### T4: Engine validation and graph
- **Depends on:** T2
- **Build:** `validate(desc) -> Result<Graph, Vec<Issue>>` implementing section 4.1: all value/reference/port/junction checks, reachability (`no_source`), and upstream-source lists per coil. The `Graph` gives indexed access to components, junctions and pipes, each component's in/out pipe, and each junction's inlet/outlet pipes.
- **Files:** `engine/src/validate.rs`, `engine/src/graph.rs`, `engine/tests/validation.rs`.
- **Acceptance criteria:**
  1. Every section 2.5 code from `unsupported_version` through `no_source` is produced by at least one test document, with the correct `object_id`, `field` and `related_ids`.
  2. A document with three unrelated errors returns all three (not fail-fast).
  3. Every `schema/examples/valid/` fixture validates with no issues.
  4. A coil fed only by a chiller has that chiller as its single upstream source. A coil downstream of a boiler and a chiller in series lists both.
  5. Messages name the object and the fix (tester reads them).
- **Tests required:** `engine/tests/validation.rs`, one test per code plus the criteria above.

### T5: Engine flow solver  **[OWNER APPROVAL BEFORE MERGE]**
- **Depends on:** T4
- **Build:** `linalg.rs` (dense Gaussian elimination with partial pivoting, rank, consistency, row provenance; reused by T6) and `flow.rs` (section 4.2: streams, series rule, junction balance, error mapping, sign checks). Input: `Graph` plus required flow per coil. Output: flow per pipe, per component and per junction, or issues.
- **Files:** `engine/src/linalg.rs`, `engine/src/flow.rs`, `engine/tests/flow.rs`.
- **Acceptance criteria** (flows supplied directly, no water properties involved):
  1. Parallel coils with flows a, b, c: supply and return mains carry a+b+c, the source carries a+b+c, and each branch carries its own flow. Mass balance at every junction has relative residual < 1e-12.
  2. Series coils with equal flows are solved. With flows 1000 and 1004 (0.4%) they are solved at 1000. With 1000 and 1010 they give `flow_conflict` on the downstream coil, with the upstream coil in `related_ids`.
  3. Two boilers in parallel on a common header: `flow_undetermined` on the source-branch pipes. A bypass pipe across a coil header: `flow_undetermined` on the bypass.
  4. A pipe drawn against the flow: `reverse_flow` on it. A dead branch: `zero_flow`.
  5. An injection loop where all streams are coil-fixed: correct flows, including the source flow equal to the coil-flow difference.
  6. Two independent loops are solved independently.
  7. `linalg` unit tests: full-rank solve, rank deficiency, inconsistent row with correct provenance.
- **Tests required:** `engine/tests/flow.rs` covering every criterion. `linalg` unit tests in-module.

### T6: Engine thermal solve, iteration and `calculate`  **[OWNER APPROVAL BEFORE MERGE]**
- **Depends on:** T3, T5
- **Build:** `thermal.rs` (section 4.3), `solve.rs` (section 4.4 iteration, section 4.5 results and warnings), and wiring `calculate` in `lib.rs` (validate → iterate → result).
- **Files:** `engine/src/thermal.rs`, `engine/src/solve.rs`, `engine/src/lib.rs`, `engine/tests/acceptance.rs`, `engine/tests/topology.rs`, `engine/tests/mixing.rs`.
- **Acceptance criteria:**
  1. **AC5:** `ac5-parallel-coils.json` matches every section 5 value within 0.5% (temperatures within 0.05 F). The test prints the actual deviation, expected < 0.1%.
  2. **Chiller:** `chiller-parallel.json` matches the section 5 chiller table within 0.5%.
  3. **AC6:** a two-inlet junction receiving 1000 lb/hr at 180 F and 3000 lb/hr at 140 F mixes to 150.0115 ± 0.01 F. For example: two boiler branches, each boiler followed in series by a heating coil, with coil loads computed in the test from `water::enthalpy_btu_lb` so the coil outlets deliver exactly those flows and temperatures. The branches converge at the junction and the return splits back to the boilers. This is well-posed because each source branch contains a coil. Also a three-inlet mix checked against a hand energy balance computed in the test from `water::enthalpy_btu_lb`.
  4. **Conservation**, for every valid fixture and every topology test:
     - junction mass balance has relative residual < 1e-9;
     - Σ boiler loads − Σ chiller loads = Σ heating coil loads − Σ cooling coil loads, within 1e-6 relative;
     - a governing coil's outlet is T_in ∓ dT within 1e-6 F.
  5. **Topology-agnostic cases:** series coils; two boilers in series; boiler + chiller in one loop (solved, with `source_load_reversed`/`mode_conflict` as applicable); two independent loops; an injection/recirculation loop. Each has its energy balance checked.
  6. **Errors:**
     - heating coil with 40 F supply and dT 20 gives `temperature_out_of_range` on the coil;
     - every `invalid/` value fixture gives `status: invalid` with empty `results`;
     - a forced `max_iter = 1` on a recirculation case gives `not_converged` (an internal test hook is fine).
  7. Every `calculate` output in the test suite validates against `calculation-result.v1.schema.json`.
  8. A 200-coil parallel system computes in < 1 s in a debug test.
- **Tests required:** the three integration test files covering all criteria. SPEC AC9's engine test categories (properties, mixing, conservation, topology-agnostic, errors) are covered across T3–T6.

### T7: Engine HTTP API
- **Depends on:** T2
- **Build:**
  - `POST /api/v1/calculate`: read the body as bytes (not the `Json` extractor, so every failure keeps the `CalculationResult` shape) with a 1 MB limit, call `calculate_json`, and map statuses per section 2.5.
  - Keep `GET /api/v1/health`.
  - `FLUID_ADDR` config. Log the bind address on startup.
- **Files:** `api/src/**`, `api/tests/http.rs`.
- **Acceptance criteria:**
  1. For every `valid/` fixture, the response is 200 and the body equals `fluid_engine::calculate_json(fixture)` serialized. This holds before and after T6 lands.
  2. Malformed JSON and an unknown field each give 422 with a single `schema_violation` and a JSON path in the message. A body over 1 MB gives 413 with the same shape. No `Content-Type` requirement.
  3. Health returns `schema_version: 1` and the crate version.
  4. The default bind is `127.0.0.1:8080`, and `FLUID_ADDR` overrides it (tester runs it).
  5. No calculation logic in `api/` (reviewer checks).
- **Tests required:** `api/tests/http.rs` using `oneshot`, covering criteria 1–3.

### T8: UI document store and serialization
- **Depends on:** T2
- **Build:**
  - `serialize(nodes, edges) -> SystemDescription` and `deserialize(doc) -> {nodes, edges}`.
  - Id generation (section 2.1 prefixes).
  - Default parameters: boiler 180 F; chiller 44 F; coil 10,000 BTU/hr, dT 20, heating.
  - Connection rules (section 6).
  - The zustand store with exactly the section 6 API.
- **Files:** `ui/src/model/serialize.ts`, `ids.ts`, `defaults.ts`, `connections.ts`, `ui/src/store.ts`, and their `*.test.ts`.
- **Acceptance criteria:**
  1. `serialize(deserialize(f))` deep-equals `f` (order-insensitive by id) for every `valid/` fixture.
  2. `serialize` output passes the ajv request schema for fixtures and for drawings built through store actions.
  3. Positions are snapped to multiples of 20 on serialize and deserialize.
  4. Id generation never reuses a live id and follows the prefixes.
  5. The connection-rule truth table is tested (in/out/junction combinations, second pipe on a port, self, duplicate).
  6. Deleting a component removes its pipes. Every document-changing action clears `result`. Selection does not.
- **Tests required:** unit tests for every criterion (these are SPEC AC9's "UI has tests for serialization").

### T9: UI canvas
- **Depends on:** T8
- **Build:** `Canvas.tsx` (React Flow wired to the store, grid snapping, background, `isValidConnection` from `connections.ts`, delete key), `Palette.tsx`, `nodes/ComponentNode.tsx`, `nodes/JunctionNode.tsx`, `edges/PipeEdge.tsx` (step path, arrow), and their styling, per section 6.
- **Files:** `ui/src/canvas/**`.
- **Acceptance criteria (SPEC AC1):** in a real browser (tester, `npm run dev`):
  1. The user can add a boiler, chiller, coil and junction, move them, delete them, and connect an `out` to an `in` with a pipe.
  2. Node positions and handle centres land on 20 px grid points after drag (check the JSON positions once T10 lands, or the store in devtools).
  3. Invalid connections (in→in, out→out, a second pipe on a port, self) are refused.
  4. Deleting a node removes its pipes.
- **Tests required:** component tests: each node type renders labelled `in`/`out` handles (junction: one source and one target handle); clicking a palette item adds a node at a snapped position; `PipeEdge` renders with an arrow marker.

### T10: UI inspector and JSON view
- **Depends on:** T8
- **Build:** `inspector/Inspector.tsx` + `inspector/validation.ts` (section 6 rules, draft-string fields, `setFieldValidity`), and `json/JsonView.tsx` (live read-only pretty JSON, Copy button).
- **Files:** `ui/src/inspector/**`, `ui/src/json/**`.
- **Acceptance criteria:**
  - **SPEC AC2:** non-numeric, empty, ≤ 0 (load, dT) and out-of-range (supply temperature) inputs show an inline message, are not committed, and register in `invalidFields`. Fixing them commits and clears the entry. Name and mode edits commit.
  - **SPEC AC3:** the JSON view equals `serialize()` of the current drawing and updates on every edit.
  - With nothing selected, the inspector shows a short hint.
- **Tests required:** `validation.ts` unit tests (rule table); Inspector component tests (invalid → message + not committed; valid → committed); JsonView test (renders the serialized store state; updates after a store action).

### T11: localStorage save and load
- **Depends on:** T8
- **Build:** `storage/persistence.ts` (`usePersistence` hook, section 6 autosave/load behaviour, key `fluid.drawing.v1`, schema validation with ajv on load) and `storage/DrawingMenu.tsx` ("New drawing" with confirm, and the corrupted-data notice).
- **Files:** `ui/src/storage/**`.
- **Acceptance criteria:**
  - **SPEC AC8:** a drawing persists across a full page reload (tester, real browser).
  - Autosave is debounced at 500 ms.
  - Corrupted JSON, a schema-invalid document or `version: 2` in storage: the app starts empty, shows a notice, and the stored value is untouched until the first edit.
  - "New drawing" clears after confirmation and saves the empty drawing.
- **Tests required:** jsdom tests for save-after-change (fake timers), load-on-start, each corrupted-data case, and New drawing.

### T12: UI–engine integration and results display
- **Depends on:** T6, T7, T9, T10, T11
- **Build:**
  - `api/client.ts`: POST `serialize()` to `/api/v1/calculate`; handle 200/422/413/network failure.
  - `results/CalculateButton.tsx`: disabled while `invalidFields` is non-empty or a calculation is running.
  - `results/IssuesPanel.tsx`.
  - `results/format.ts` (section 6 formatting).
  - Results/issue overlays added to `canvas/nodes/*` and `canvas/edges/PipeEdge.tsx`.
  - Results and issues for the selected object in `inspector/Inspector.tsx`.
  - Store edits only if strictly needed.
- **Files:** `ui/src/api/**`, `ui/src/results/**`, `ui/src/canvas/nodes/*`, `ui/src/canvas/edges/*`, `ui/src/inspector/Inspector.tsx`, `ui/src/store.ts` (only if needed), and the related tests.
- **Acceptance criteria:**
  - **SPEC AC4:** Calculate shows mass flow, GPM and temperatures on every component and pipe.
  - Drawing the AC5 system in the UI and calculating shows values matching section 5 to display precision (tester, real browser, real engine).
  - **SPEC AC7:** a drawing with a dT-0 coil, an unconnected coil port and a parallel-boiler header shows red outlines on exactly the offending objects, with readable messages in tooltip, Inspector and Issues tab. Clicking an issue selects its object.
  - Engine not running gives a banner: "Engine not reachable — start it with `cargo run -p fluid-api`".
  - Editing after a calculation clears all displayed results.
- **Tests required:** client tests with mocked `fetch` (ok, invalid, 422, network error); `format.ts` unit tests; a component test rendering nodes/edges with a fixed result (from `schema/examples/results/ac5.result.json`) and asserting the formatted values; an IssuesPanel test (lists issues, click selects).

### T13: Owner guide and final docs
- **Depends on:** T12
- **Build:**
  - `docs/OWNER_GUIDE.md`:
    - prerequisites and install;
    - starting the engine and UI;
    - drawing the AC5 example step by step;
    - reading results and errors;
    - where data is stored and how to reset it;
    - running the tests;
    - troubleshooting (port in use, engine not reachable, Node/Rust versions);
    - v1 limitations (section 4.6 table, out-of-scope list).
  - Final `README.md` quickstart.
  - A SPEC traceability table (each SPEC acceptance criterion → test file(s) / manual step).
- **Files:** `README.md`, `docs/OWNER_GUIDE.md`.
- **Acceptance criteria:**
  - **SPEC AC9 owner guide:** the tester follows the guide on a fresh clone with no other knowledge and reaches a calculated AC5 drawing.
  - Every command in the README and the guide runs as written.
  - The traceability table covers SPEC AC1–AC9.
  - Markdown-only: CI is skipped by design. The tester's walkthrough is the check.
- **Tests required:** none automated (docs). The manual walkthrough is recorded in the tester report.

---

## Appendix A: reference-value script (reproducible oracle)

Run in a throwaway venv with `pip install iapws==1.5.5`. This is not part of the repo build.

```python
from iapws import IAPWS95
P = 50 * 0.00689475729                      # 50 psia in MPa
K = lambda f: (f - 32) * 5 / 9 + 273.15
h = lambda f: IAPWS95(T=K(f), P=P).h / 2.326             # BTU/lb
rho = lambda f: IAPWS95(T=K(f), P=P).rho * 0.062427960576145  # lb/ft3
def t_of_h(x, lo=32.0, hi=250.0):
    for _ in range(70):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if h(mid) < x else (lo, mid)
    return (lo + hi) / 2
gpm = lambda m, t: m / rho(t) * 7.480519480519 / 60

ts, coils = 180.0, [(60000, 20), (40000, 15), (25000, 10)]   # AC5, heating
m = [q / (h(ts) - h(ts - dt)) for q, dt in coils]
t_ret = t_of_h(sum(mi * h(ts - dt) for mi, (_, dt) in zip(m, coils)) / sum(m))
print(m, [gpm(x, ts) for x in m], sum(m), gpm(sum(m), ts), t_ret)
print(t_of_h((1000 * h(180) + 3000 * h(140)) / 4000))    # AC6 mix
```
