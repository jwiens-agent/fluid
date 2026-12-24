# PLAN: fluid v1, a hydronic system design tool

Status: proposed by the architect, for owner approval.
Source of truth for requirements: [SPEC.md](../SPEC.md). This plan says how it gets built.
Where this plan and SPEC.md disagree, SPEC.md wins and the conflict is a defect in this plan.

> **Seven parts.** Part 1 (sections 1–11 and Appendix A) is the v1 plan. All of it was built (T1–T13) and it is kept unchanged as history. **Part 2 (sections 12–21) is the Phase 2 plan** ("editing and pipe drawing", SPEC Phase 2). **Part 3 (sections 22–33) is the Phase 3 plan** ("connector layout and multi-object editing", SPEC Phase 3). **Part 4 (sections 34–41) is the Phase 3.1 plan** ("result text size and visibility", SPEC Phase 3.1). **Part 5 (sections 42–52) is the Phase 3.2 plan** ("user preferences"). **Part 6 (sections 53–67) is the v2 Phase 1 plan** ("air side, sensible only"). **Part 7 (sections 68–74) is the v2 Phase 1.1 plan** ("review amendments"). Where parts disagree, the later part wins.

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

---

# Part 2: Phase 2, editing and pipe drawing

Source: SPEC.md section "Phase 2: editing and pipe drawing" (R1–R9, P2-1…P2-12). v1 (T1–T13) is complete and frozen on branch `release/v1` (5c64a26).

Phase 2 is mostly UI work. The one contract change is that pipes lose their direction. This part says how it gets built. Section 12 gives the architecture changes, sections 13–17 the design, section 18 the CI rules, section 19 risks and open questions, section 20 the tasks, and section 21 traceability.

---

## 12. What changes, in one picture

```
 v1:  React Flow owns nodes, edges, drag, snapping, selection and keyboard.
      The store holds React Flow nodes/edges (pixels) → serialize() → v1 JSON (directed pipes).

 v2:  The store holds the v2 document itself (integer grid units) + history + selection + tool state.
      Pure model functions (geometry, ops, routing, pipe tool, clipboard, history) do every edit.
      React Flow is only the viewport: pan, zoom, background grid, and rendering the component and junction boxes.
      Pipes, crossings, drafts, previews and the selection box are our own SVG layer (React Flow <ViewportPortal>).
      Our own pointer and keyboard handlers call store actions with grid coordinates.

      UI ── v2 JSON (undirected pipes, routes, colours) ──► engine
            engine: structural checks → orientation (direction solve) → v1 directed solver (unchanged numerics)
            ◄── result v2 (pipe results carry "direction")
```

The engine keeps its v1 numerical core (validate → flow → thermal → iteration). A new orientation stage in front of it finds each pipe's flow direction. The core then runs on the directed system as before. So AC5, AC6 and every v1 topology result carry over unchanged.

---

## 13. Phase 2 decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| E1 | Schema version 2. A pipe has two ends `a` and `b` with no flow meaning. An omitted end is an **open end**. | SPEC R6. Omitted-means-open fits the existing parser rule "omitted is not null" and needs no sentinel value. |
| E2 | Every geometry value is an **integer grid coordinate** (1 unit = 20 px). Component `position` is the **centre** of its 4×2-cell box, so ports sit at (x−2, y) for `in` and (x+2, y) for `out`. A junction `position` is its grid point. | SPEC R9. Centre anchoring puts both ports and the centre on grid points, with no React Flow `origin` tricks (the source of the nudge bug, section 16.16). |
| E3 | Every pipe stores its full `route`: the list of grid points from end `a` to end `b`, including both ends. Every segment is horizontal or vertical. | SPEC R5/R9: exact save/load. The end points are stored too, so an open end has a position. |
| E4 | `color` is optional on components and pipes: `#rrggbb` lowercase. Absent means theme default. The engine ignores it. | SPEC R7. Absent-equals-default keeps the theme switch meaningful. |
| E5 | The **engine accepts v1 and v2** requests. A v1 request is converted on parse (`from`→`a`, `to`→`b`, geometry dropped) and solved direction-free. Results are always version 2. | The whole v1 engine test corpus (about 4,000 lines) keeps running through the new solver as the P2-9 regression suite, and a `release/v1` UI still works against the new engine. The conversion only touches topology, so it cannot disagree with the UI's geometry migration. |
| E6 | The **UI migrates v1 → v2** (pixels → grid, default orthogonal routes) when reading localStorage or opening a file. The v1 storage key is read but never written or deleted. | SPEC R6/R9. A non-destructive migration means the owner can still open the old drawing in `release/v1`. |
| E7 | Direction solve = **orientation stage** (structural checks, streams, signed mass balance on proxy flows) in front of the unchanged v1 directed solver. A re-orientation check runs after the iteration. | Reuses proven numerics. Direction is a sign question, and the signs come out of the same linear system v1 already solves. |
| E8 | Three new error codes: `pipe_open_end`, `direction_conflict`, `junction_dead_end`. Four codes are redefined for undirected pipes (section 14.4). Pipe results gain `direction: "a_to_b" \| "b_to_a"`. | Clear per-object errors (SPEC R6) with the smallest change to the closed code list. |
| E9 | The UI store holds the **v2 document as the single source of truth**. Undo/redo keeps **whole-document snapshots** (immutable updates, 200 steps). | Snapshots make "undo returns exactly the earlier state, including the JSON view" true by construction (P2-3). The memory cost is trivial for drawings this size. |
| E10 | **React Flow becomes viewport-only.** Its node drag, connect, select, delete key, keyboard moves and snapping are all switched off. All editing goes through our own handlers and pure model functions in grid units. | Open ends, bend points and segment drags cannot be React Flow edges (an edge needs two nodes). React Flow's snapping plus keyboard moves caused the nudge bug. One coordinate system makes everything unit-testable. React Flow stays, as SPEC's technology section asks, for pan, zoom, background and node rendering. |
| E11 | Box selection selects objects **fully inside** the box. A pipe counts as inside when all its route points are inside. | Predictable. Partial selection would grab long headers that merely pass through the box, and a following Delete would remove them. |
| E12 | Move re-routing rule is **"end follow"**: a moved end drags only its first segment's far end sideways, keeping all other bends (section 16.4). | Keeps the user's routing, keeps every segment horizontal/vertical, and has an O(1) closed-form rule that is easy to test. |
| E13 | Crossing breaks: at every proper crossing of two pipe segments with no junction, the **vertical** segment is drawn with a 12 px gap. | Deterministic and readable. A gap needs no arc geometry. |
| E14 | The internal clipboard holds deep copies of the selected **components only**. Paste centres the group's bounding-box centre on the pointer's grid point, or on the visible canvas centre. | SPEC R2. Copies are taken at copy time, so later edits do not change the clipboard. |
| E15 | Theme: a CSS custom property set on `<html data-theme="light|dark">`, a preference `system|light|dark` in localStorage key `fluid.theme`, and React Flow `colorMode` set to the resolved theme. | SPEC R7. No dependency. Every colour lives in one place. |
| E16 | Colours come from a fixed swatch set: 8 colours plus "Default". There is no free colour picker. Each swatch has at least 3:1 contrast against both canvas backgrounds (unit-tested). | SPEC R7 "readable in both modes" can then be guaranteed by a test, not by hoping. |
| E17 | Inspector field edits are coalesced into **one undo step per field edit session**: consecutive commits with the same key, ended by blur, another commit, undo or redo. | Keeps v1's live commit-per-keystroke (JSON view and invalid-field logic unchanged) while meeting "one committed field change = one undo step". *(Amended by Part 6, 63.5: typed fields now commit only on Enter or blur, 48.7.)* |
| E18 | Files: **Save to file** downloads the current v2 document as pretty JSON. **Open file** parses, migrates v1 if needed, validates, then asks for confirmation and loads it as one undo step. | SPEC R9. Validating before asking means the user is never asked to confirm a file that will be refused. |
| E19 | **No new runtime or dev dependency** (section 16.17). | SPEC constraint. Everything needed is small, pure TypeScript. |
| E20 | `store.ts` and the canvas event dispatcher are built once, complete, in P2-T9, with stub modules for every later feature. Wave-5 tasks then each fill their own files. | The same "stubs first" approach that let v1 waves run in parallel without merge conflicts. |

---

## 14. System description version 2 (UI ↔ engine contract)

Files (P2-T1). v1 files stay where they are and remain valid for v1 documents.

- `schema/system-description.v2.schema.json`, `schema/calculation-result.v2.schema.json` (JSON Schema draft 2020-12).
- `schema/examples/v2/valid/*.json`: pass the v2 schema and calculate to `status: "ok"`.
- `schema/examples/v2/engine-invalid/*.json`: pass the v2 schema, but the engine must return `status: "invalid"` with a specific code (the expected code is listed in `docs/SCHEMA.md` section 6).
- `schema/examples/v2/invalid/*.json`: fail the v2 schema. As in v1, the engine never returns `status: "ok"` for them, with two exceptions: `route-one-point.json` and `bad-color.json`. Their only defect is UI-only data that the engine ignores (14.1), so the engine may calculate them.
- `schema/examples/v2/results/*.json`: pass the v2 result schema.
- `docs/SCHEMA.md` describes v2 as the current contract, with a short "version 1" section saying how v1 maps to v2.

### 14.1 Request: `SystemDescription` (version 2)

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

Rules. Everything not listed is unchanged from v1 (section 2.1):

- `version`: `2`. The engine also accepts `1` (E5). Any other value gives `unsupported_version`.
- `position` (components, nodes) and every `route` point: `{ "x": integer, "y": integer }` in grid units, each within −1,000,000…1,000,000 (schema). The engine parses them with the same integral-number rule as `version` (SCHEMA.md 1.7): `3.0` is `3`, `3.5` is a `schema_violation`. The engine ignores the values.
- Component box: centre `position` (x, y), spanning x−2…x+2 and y−1…y+1 (80×40 px). Port anchors: `in` = (x−2, y), `out` = (x+2, y). Junction anchor = its `position`.
- `color`: optional on components and pipes, `^#[0-9a-f]{6}$`. Not allowed on junctions. The engine checks only that it is a string; the schema checks the pattern.
- Pipe: `id`, optional `name`, optional `color`, optional `a`, optional `b`, required `route`.
  - An end is `{ "id": string, "port"?: "in" | "out" }`. `port` is required on a component end and must be absent on a junction end (engine: `invalid_port`, as in v1).
  - An omitted `a` or `b` is an open end. An explicit `null` is a `schema_violation` (v1 parser rule).
  - Each end may be either port. `{a: C1.in, b: J1}` and `{a: J1, b: C1.in}` mean the same thing.
- `route` (schema: array of at least 2 points). The UI additionally enforces these **geometry invariants**, which the engine does not check:
  - G1. Consecutive points differ in exactly one coordinate (every segment is horizontal or vertical and has non-zero length).
  - G2. The route is normalized: no point sits between two collinear neighbours. The UI always writes normalized routes, and normalizes a hand-edited file on open, which is lossless.
  - G3. `route[0]` equals the anchor of end `a` when `a` is connected, and `route[last]` equals the anchor of end `b` when `b` is connected.
- Ids: unchanged (`B`, `CH`, `C`, `J`, `P` prefixes; 1 + highest in use).

### 14.2 Response: `CalculationResult` (version 2)

As v1 (section 2.4), except:
- `version` is `2`, for both v1 and v2 requests.
- Pipe results gain a required `direction`: `"a_to_b"` when water enters the pipe at end `a` and leaves at end `b`, otherwise `"b_to_a"`. For a v1 request, `a` is the v1 `from`.
- The error code enum is the v2 list (section 14.4).
- Health: `GET /api/v1/health` returns `"schema_version": 2`. The URL path `/api/v1/` is the API version and does not change.

### 14.3 Engine public API (fixed by P2-T2)

```rust
pub fn parse_system(json: &str) -> Result<SystemDescription, Issue>; // v2 type; a version-1 document is converted on parse
pub fn calculate(desc: &SystemDescription) -> CalculationResult;    // never panics
pub fn calculate_json(json: &str) -> CalculationResult;
pub mod model { /* v2 types */ pub mod v1 { /* v1 types (= the directed form the core solver consumes) + conversion to v2 */ } }
```

Parsing reads `version` first. A lightweight pass deserializes only `version` and ignores other fields. If it is `1`, the document is parsed with the v1 types, keeping all v1 structural rules, and converted. Otherwise it is parsed with the v2 types, so that a non-1, non-2 version that parses gives `unsupported_version` from validation, as in v1. `serde_path_to_error` paths and line/column in messages are kept for both.

### 14.4 Issue codes, version 2

v1 had 20 error codes and 3 warnings. v2 has **23 error codes and 3 warnings** (26 in all). Rows not listed are unchanged from section 2.5.

| Code | Status | Attached to | Raised when (v2 meaning) |
|---|---|---|---|
| `unsupported_version` | changed | system | `version` is not 1 or 2 |
| `invalid_port` | changed | pipe (`field`: `a`/`b`) | A component end has no `port`, or a junction end has one. (The v1 `from`/`to` port rules no longer exist.) |
| `invalid_pipe` | same | pipe | Both ends are the same object |
| `unknown_reference` | changed | pipe (`field`: `a`/`b`) | End id does not exist |
| **`pipe_open_end`** | **new** | pipe (`field`: `a`/`b`) | An end is open. Message: "Pipe P7 has an open end; connect it to a connector, a junction or another pipe, or delete it." |
| **`junction_dead_end`** | **new** | junction (`related_ids`: its pipes) | The junction has fewer than two pipes |
| **`direction_conflict`** | **new** | each pipe of the stretch between two components whose ports disagree (`related_ids`: those two components) | For example, a pipe (or a chain through two-pipe junctions) joining two `out` ports or two `in` ports |
| `node_no_inlet` / `node_no_outlet` | changed | junction (`related_ids`: its pipes) | A branching junction where every attached stream is pushed out of it / into it by component ports, so it cannot balance ("a junction that only receives flow") |
| `no_source` | changed | every object in a connected part of the drawing that contains no boiler or chiller | Connectivity, not direction (section 15.3 shows why this is equivalent) |
| `reverse_flow` | changed | each pipe of a source stream (`related_ids`: its sources) | The mass balance needs flow to run backwards through a boiler or chiller |
| `flow_undetermined`, `flow_conflict`, `zero_flow` | same meaning | as v1 | Evaluated on the undirected streams (section 15) |

Messages follow the v1 rule: one plain-English sentence that names the object and says what to fix.

### 14.5 Version handling and migration

| Where | v1 input | What happens |
|---|---|---|
| Engine | `version: 1` request | Converted on parse (E5). Solved direction-free. Result version 2. |
| UI, localStorage | key `fluid.drawing.v1` present, `fluid.drawing.v2` absent | Migrated (rules below) and loaded. No prompt. Autosave writes `fluid.drawing.v2`. The v1 key is never written or deleted. |
| UI, localStorage | key `fluid.drawing.v2` present | Loaded (v2). The v1 key is ignored. |
| UI, Open file | a file with `version: 1` | Migrated, validated, confirmed, loaded. |

**UI migration rules** (`ui/src/model/migrate.ts`, P2-T5). P2-T1's v2 fixtures are written by hand to these rules, and P2-T5's tests assert `migrateV1(v1 fixture)` deep-equals the matching v2 fixture. If the two disagree, these rules decide which one is wrong.
1. `version` → 2. Ids, names, parameters and component order are kept.
2. Component (v1 `position` = top-left in px): `x = round(px.x / 20) + 2`, `y = round(px.y / 20) + 1`.
3. Junction (v1 `position` = centre in px): `x = round(px.x / 20)`, `y = round(px.y / 20)`.
4. Pipe: `a` = v1 `from`, `b` = v1 `to` (ids and ports copied), `route = defaultRoute(anchor(a), anchor(b))`.
5. `defaultRoute(p, q)`:
   - If p and q share x or y: `[p, q]`.
   - Otherwise: `normalize([p, (m, p.y), (m, q.y), q])` with `m = floor((p.x + q.x) / 2)`. This mirrors the v1 step edge.
   - If `p == q`: the fixed detour `[p, (p.x+1, p.y), (p.x+1, p.y+1), (p.x, p.y+1), p]`, which keeps G1.
6. No `color`. Never write `-0`.

A v1 document with a broken reference (a pipe end whose id is not in the document) cannot be anchored. It is refused as a corrupted or invalid drawing, in the same way as a schema-invalid one.

### 14.6 Fixtures (P2-T1)

- `v2/valid/`: the six v1 valid fixtures migrated by the rules above (same file names), plus:
  - `ac5-backwards.json`: AC5 with every pipe's `a`/`b` swapped and its route reversed;
  - `ac5-bent.json`: AC5 with multi-bend routes and colours.
- `v2/engine-invalid/`, one expected code each:
  - `open-end.json` (`pipe_open_end`)
  - `two-out-ports.json` (`direction_conflict`)
  - `junction-only-receives.json` (`node_no_outlet`)
  - `junction-dead-end.json` (`junction_dead_end`)
  - `parallel-sources-header.json` (`flow_undetermined`)
  - `no-source.json` (`no_source`)
- `v2/invalid/` (schema failures): `fractional-position.json`, `route-one-point.json`, `bad-color.json`, `color-on-junction.json`, `null-end.json`, `v1-from-field.json` (a v2 doc with `from`), `unknown-field.json`, `bad-version-string.json`.
- `v2/results/`: `ac5.result.json` (section 5 numbers plus `direction`), `invalid.result.json` (with the new codes).

---

## 15. Engine: direction-free solve

The engine works on an undirected multigraph:
- **Vertices** are components and junctions.
- **Edges** are pipes, each with ends `a` and `b`.
- Every component has exactly one pipe on `in` and one on `out`.

v1 numerics (sections 4.2–4.7: streams, series rule, junction balance, thermal linear system, outer iteration, tolerances) are unchanged.

### 15.1 Stages

`calculate(desc)` runs these stages and stops at the first stage that produced any error (all errors of that stage are returned):

1. **Document checks** (no topology): version, empty system, duplicate ids, parameters, `unknown_reference`, `invalid_port`, `invalid_pipe`, `pipe_open_end`, `port_unconnected`, `port_multiple_pipes`, `junction_dead_end`.
2. **Topology checks** (undirected):
   - **Connected parts.** Every object in a connected part without a boiler or chiller gets `no_source`.
   - **Streams.** Union-find over pipes, joined through each component (its `in` pipe with its `out` pipe) and through every two-pipe junction. A stream is a path between branching junctions (three or more pipes), or a closed cycle.
   - **Stream sense.** Walk each stream. Each component on it fixes the flow sense (enter at `in`, leave at `out`). If two consecutive components along the walk disagree, report `direction_conflict` on the pipes between them. The stream is then:
     - a *coil stream* (at least one coil: sense fixed, flow fixed),
     - a *source stream* (sources, no coil: sense fixed, flow unknown and must be > 0), or
     - a *free stream* (no component: sense unknown, flow unknown and may take either sign).

     **Amended by 67.10 (L48):** the classes are defined by role, never by kind. A coil stream is any stream with a component that fixes a flow (`is_load()`: a coil, or a room in Calculated or User airflow mode). A source stream is any other stream with a component, so its sense is fixed but nothing fixes its flow (a boiler, a chiller, a coil air outlet or a room in Transfer mode). A free stream has no component.
   - **One-way junctions.** A branching junction whose attached streams all have a fixed sense, all pointing in (or all out), gets `node_no_outlet` (or `node_no_inlet`).
3. **Orientation solve.** Use the v1 junction mass balance (section 4.2 steps 3–4, same elimination, pivot and provenance) with these inputs:
   - coil streams at a **proxy flow** `m = Q / dT`, taken from the governing coil (the first coil in the stream's flow sense). **Amended by 67.10.10 (owner, 2026-12-08, Q-V2.1-14 (b); V2.1-T17):** every load's proxy is its **seed flow**, its own flow rule at its seed temperature (for a water coil `Q / |h(T_seed) − h(T_seed ∓ dT)|`, v1's first-pass flow), computed by the same function as the iteration's seed step. There is no proxy formula per kind;
   - source and free streams as unknowns, signed along a reference sense. A free stream's reference sense runs from its end junction with the smaller id (string order) to the other end. A free stream whose two ends are the same junction has zero coefficients, so it comes out undetermined.

   Then report:
   - rank deficiency → `flow_undetermined`;
   - inconsistency → `flow_conflict`;
   - a source stream with flow below −ε → `reverse_flow`. **Amended by 67.10.2 (owner, 2026-12-08, SPEC R19.5):** this is judged only when stage 3 runs on real flows (a re-orientation in stage 4). On the first run, with proxy flows, a source stream's sign is not judged, and the stream enters stage 4 in its drawn sense whatever its proxy flow. Proxies are a guess, and a direction is decided from the real flows;
   - any stream with |flow| ≤ ε → `zero_flow`. This includes a **free** stream whose proxies cancel exactly (for example Q/dT = 40000/20 = 80000/40), even where v1, working on real flows, found a small flow in it (section 15.2, exception). This is intended (owner decision, 2026-12-03): a real design should not balance that exactly, and the designer gains more from being told the inputs are wrong than from a near-zero flow. **Amended by 67.10.10 (V2.1-T17):** the zero rule stays, but it now applies to the seed flows, so it catches only flows that cancel at the supply temperature (R0). Example R's 40000/20 against 80000/40 no longer cancels and solves as in v1;
   - otherwise the sign of each free stream gives its direction.

   **ε** = `ZERO_FLOW_FACTOR` × max(1, largest coil flow of this run), with `ZERO_FLOW_FACTOR` = 1e-9 (`flow.rs`). On the first run the coil flows are the proxies; on a re-orientation run they are the real coil flows of the failing pass. The factor is v1's zero-flow threshold (section 4.7), chosen for these reasons:
   - Stage 3 and stage 4's v1 check then judge "zero" on the same relative scale.
   - It is far above the round-off of the elimination and far below any flow a designer means, so |flow| ≤ ε only catches exact cancellation.
   - It is deliberately not widened to catch "small" proxy flows. A small non-zero proxy flow whose real flow runs the other way is a sign change, and the stage-4 re-orientation already handles that.
   - The owner's decision above settles what an exact cancellation means (an error). It does not change how near zero counts as zero.

   The pipe directions follow from the stream senses.
4. **Directed solve.** Build the directed description: each pipe's `from` is its upstream end. Run the unchanged v1 `validate → solve` on it.
   - Any validation issue at this point is an `internal_error`, because stages 1–3 guarantee a valid directed system.
   - The iteration uses real coil flows. If it reports `reverse_flow` on a pipe that belongs to a free stream, its sign changed between proxy and real flows. Re-run stage 3 with the coil flows of the failing iteration, then stage 4. Allow at most 2 re-orientations; after that, report `not_converged`. A free stream that comes out within ε on the re-run gets `zero_flow` there, by the stage-3 rule.
   - **Amended by 67.10.2:** a pass that reports `reverse_flow` on any stream, free or source, re-runs stage 3 on that pass's real flows. That run flips the free streams and judges the source streams. When the limit is reached, stage 3 runs once more, judged, on the failing pass's flows, and its issues are returned if there are any; otherwise the result is `not_converged`. Every `reverse_flow` a user sees therefore comes from stage 3 on real flows, with the 67.10.3 text.
   - Initial coil inlet temperature: v1 rule (the first upstream source), now evaluated on the directed graph.
5. **Results.** v1 results, plus `direction` on every pipe result, mapped back to the request's `a`/`b`. Warnings come from v1 (`mode_conflict` etc.), on the final directed graph.

### 15.2 Well-posedness

The system is well-posed, and the engine returns numbers, exactly when stages 1–4 produce no error. In words:
- every pipe end is connected;
- every connected part has a source;
- component ports never point against each other along a stream;
- the junction balance fixes every free and source stream uniquely (same rank rule as v1), with every free stream non-zero on the proxy flows of stage 3 (see the exception below), and every source stream positive on the real flows (67.10.2);
- the outer iteration converges.

For a v1 document, stage 3 sets up v1's junction balance with some variables' signs flipped. The coil flows differ, though: stage 3 uses the proxies `Q / dT`, and v1's first pass uses `Q / |h(T_in) − h(T_in ∓ dT)|` at the seeded inlet temperature. The two differ by each coil's mean heat capacity, which varies by about 1.5% over the range. So each free stream's proxy flow either has the same sign as its v1 flow, has the opposite sign, or is exactly zero because the proxies cancel:
- **Same sign:** stage 4 gets the v1 directed graph back.
- **Opposite sign:** re-orientation (stage 4) re-runs stage 3 with real coil flows, which gives the v1 signs.
- **Proxy zero:** `zero_flow` at stage 3, by design (exception below).

So **a v1 document that solved in v1 still solves, with one exception: a stream whose proxy flow is zero is an error** (below; a source stream whose proxy flow is negative was also an error until the 67.10.2 amendment, and now solves when its real flow is positive; v1 example R: X ≈ 4.64 lb/hr in v1, `zero_flow` in v2). Otherwise it solves through the v1 directed graph. Flows, temperatures and warnings are identical (relative 1e-12); after a re-orientation they agree to the outer iteration's convergence tolerance. A pipe that v1 rejected with `reverse_flow` because it was drawn backwards now solves, with `direction: "b_to_a"`.

**Exception: proxy zeros are an input error (owner decision, 2026-12-03).** A stream whose proxy flow is within ε at stage 3 is rejected with `zero_flow`, even where v1's real flows gave it a small flow. The owner's words: "I'm okay with near 0 flows in the initial check just causing an error. A real life design shouldn't have this problem and the user would benefit more from being informed that their inputs are wrong." The engine on main implements this as written. (This replaces the PR #36 amendment, which had made such free streams provisional and let the real flows decide; P2-T18 is withdrawn and PR #37 was closed unmerged.)
- **Free stream (example R).** Boiler B1 at 180 °F; `B1.out → Ja`, `Ja → C1 → Jr`, `Ja → C2 → Jb → C3 → Jr`, `Jr → B1.in`, and a free cross pipe X between Ja and Jb. C1 is 60000 BTU/hr at 20 °F, C2 is 40000 at 20 °F and C3 is 80000 at 40 °F. Both proxies are 2000 lb/hr, so X's proxy flow is exactly zero. v1 solved R with X ≈ 4.64 lb/hr (4.640771319312989, measured on the P2-T2 engine) from Ja to Jb. v2 reports `zero_flow` on X, whichever way X is drawn and whether R is sent as v1 or v2.
- **Genuine zero (R0).** With C3 = 40000 BTU/hr at 20 °F instead, v1's first-pass real flows cancel as well, because both coils are seeded at the 180 °F supply. v1 and v2 both report `zero_flow` on X.
- **Source stream.** The same rule applies to boilers and chillers. A source stream whose proxy flow is zero gets `zero_flow`. (One whose proxy flow is negative while its real flow is positive got `reverse_flow` until the 67.10.2 amendment; it now solves, as it did in v1.) Example: R with X replaced by a second boiler (`Ja → B2.in`, `B2.out → Jb`). v1 solves it with about 4.64 lb/hr through B2; v2 reports `zero_flow` on B2's two pipes.

Every case needs coil loads and dTs whose `Q / dT` cancel exactly, which a real water design does not do. The error tells the designer to change a load or a dT. (For air rooms, whose proxies are `Q / 20 F`, equal loads are enough; see 67.10.5 A6 and Q-V2.1-14.)

**Amended by 67.10.10 (owner, 2026-12-08, Q-V2.1-14 (b); V2.1-T17).** The owner reversed part of this outcome. Every proxy becomes the load's seed flow (its own flow rule at its seed temperature), and the zero rule stays. As a result:
- **Example R solves as in v1:** X carries 4.640771319312989 lb/hr from Ja to Jb, with no re-orientation, because the seed flows at 180 °F are v1's first-pass flows and do not cancel.
- **R0 stays `zero_flow` on X:** both coils are seeded at 180 °F, so their seed flows cancel exactly.
- **The source-stream example** (X replaced by a boiler B2 at 180 °F) solves, with B2 carrying X's flow. With C3 = 40000 at 20 °F it stays `zero_flow` on B2's two pipes.
- **Air rooms:** equal loads no longer cancel unless the rooms need equal flows at their seed (RC-V20 solves).

The exception above now reads: a stream whose **seed** flows cancel exactly is an input error.

### 15.3 Why connectivity is enough for `no_source`

Suppose stage 3 found every pipe flow non-zero. Let R be everything reachable downstream from the sources (with the sources included), and U the rest. By definition, no pipe carries flow from R into U. Mass conservation over U then means no pipe carries flow from U into R either. Every pipe has non-zero flow, so there are no pipes between R and U, and U is a separate connected part. So, once zero flows are excluded, "every object is downstream of a source" (v1 section 4.1) is the same as "every connected part has a source". The thermal matrix stays non-singular for the same reason as in v1 (section 4.3).

### 15.4 Determinism

Results must not depend on pipe order, component order, or which end is called `a`. P2-T3 tests permutations and end swaps, and asserts identical numbers (relative 1e-12) and consistent directions. Every tie-break uses ids.

---

## 16. UI editor design

### 16.1 Coordinates and React Flow

- The model is always in **grid units**. Pixels exist only at the rendering edge: `px = grid × 20`.
- React Flow props:
  - `nodesDraggable={false}`, `nodesConnectable={false}`, `elementsSelectable={false}`;
  - `panOnDrag={[1]}` (middle button), `selectionOnDrag={false}`, `selectionKeyCode={null}`, `multiSelectionKeyCode={null}`, `deleteKeyCode={null}`;
  - `disableKeyboardA11y`, `zoomOnDoubleClick={false}`, no `snapToGrid`, `edges={[]}`;
  - `colorMode={resolvedTheme}`, `<Background variant=Lines gap={20}>` coloured from theme variables.
- Node adapter (`canvas/nodes.ts`). There is no `origin` on any node.
  - Component: top-left px `((x−2)·20, (y−1)·20)`, 80×40.
  - Junction: top-left px `(x·20−10, y·20−10)`, 20×20.
- Pipes, crossings, open-end markers, flow arrows and result labels, the pipe draft preview, the placement ghost and the selection box are SVG drawn in flow px inside `<ViewportPortal>`, which sits above the node layer. The SVG root has `pointer-events: none`. Only pipe-segment hit paths (transparent, 12 px wide stroke) take pointer events.
- Pointer → grid: `rf.screenToFlowPosition(client) / 20`. Rounding to the nearest integer gives a grid point. Fractional values are used for box selection.

### 16.2 Store API (fixed by P2-T9; later tasks consume it and do not edit `store.ts`)

```ts
type GridPoint = { x: number; y: number }                       // integers
type Tool =
  | { kind: 'select' }
  | { kind: 'place'; object: ComponentType | 'junction' }
  | { kind: 'pipe'; draft: PipeDraft | null }                   // PipeDraft from model/pipeTool.ts
type SegmentRef = { pipeId: string; index: number }             // segment index along route
type Gesture =
  | { kind: 'move'; delta: GridPoint }                          // selection being dragged
  | { kind: 'segment'; ref: SegmentRef; offset: number }        // perpendicular offset, grid units
  | { kind: 'box'; from: { x: number; y: number }; to: { x: number; y: number }; additive: boolean }

interface EditorStore {
  doc: SystemDescription            // v2: the drawing. The JSON view, autosave, files and Calculate all use it as is.
  history: History                  // model/history.ts
  revision: number                  // +1 on undo, redo, loadDocument, resetDocument, clearDrawing (Inspector drafts re-sync)
  selection: string[]               // ids of components, junctions and pipes; unique; insertion order
  activeSegment: SegmentRef | null  // highlighted segment of a selected pipe
  tool: Tool
  gesture: Gesture | null
  pointer: GridPoint | null         // last pointer grid point over the canvas; null when outside
  clipboard: Component[] | null
  notice: string | null             // transient canvas message (refusals); the UI clears it after 4 s
  result: CalculationResult | null; calc: CalcState; invalidFields: Record<string, string>   // as v1

  // Document actions: each is exactly one undo step, sets result = null, clears redo,
  // drops vanished ids from selection, and is a no-op (no history entry) when nothing changes.
  addObject(object: ComponentType | 'junction', at: GridPoint): string   // new object becomes the selection
  deleteSelection(): void
  updateParameters(id: string, patch: ParameterPatch, coalesceKey?: string): void
  rename(id: string, name: string, coalesceKey?: string): void
  setColor(ids: string[], color: string | null): void    // components and pipes; junctions ignored
  moveSelection(delta: GridPoint): void                   // nudge and drag end
  dragSegment(ref: SegmentRef, offset: number): void
  pipeClick(at: GridPoint): void                          // may finish a pipe (one undo step) or set notice
  pipeEscape(): void
  cut(): void
  paste(at: GridPoint): void                              // pasted components become the selection
  loadDocument(doc: SystemDescription): void              // undoable (Open file)
  clearDrawing(): void                                    // undoable (New drawing)
  undo(): void; redo(): void; endCoalesce(): void

  // Not undo steps
  resetDocument(doc: SystemDescription): void             // startup load: replaces doc, empties history
  copy(): void
  select(id: string | null, segment?: SegmentRef): void   // plain click
  selectAdd(ids: string[]): void; selectRemove(id: string): void; setSelection(ids: string[]): void
  setTool(tool: Tool): void; setGesture(g: Gesture | null): void; setPointer(p: GridPoint | null): void
  showNotice(text: string | null): void
  setFieldValidity(fieldKey: string, message: string | null): void
  setCalcState(calc: CalcState): void; setResult(result: CalculationResult | null): void
}
export function selectShownDoc(s: EditorStore): SystemDescription  // doc with the gesture applied (memoized); used for rendering only
```

Every action is a thin wrapper around a pure function in `ui/src/model/` (section 17). Those functions take `(doc, …)` and return a new doc, never mutating, and they carry the logic and the unit tests.

### 16.3 Selection (SPEC R3)

| Input | Effect |
|---|---|
| Click on a component or junction | Select only it |
| Click on a pipe segment | Select only that pipe; `activeSegment` = that segment |
| Ctrl/Cmd+click | Add the object (pipe for a segment) |
| Shift+click | Remove the object |
| Click on empty canvas (moved < 4 px) | Clear the selection |
| Left-drag on empty canvas | Selection box. On release, select everything **fully inside**: a component's whole 4×2 box, a junction's point, every point of a pipe's route. Replaces the selection, or adds to it if Ctrl/Cmd was held at drag start |
| Middle-drag | Pan (React Flow). Wheel zooms as in v1 |

- Ctrl and Cmd are both accepted on every platform (`ctrlKey || metaKey`).
- Delete, move, nudge, copy and cut act on the whole selection: copy and cut on its components, move on its components and junctions (plus the pipes per 16.4), delete on all of it.
- **Component boxes win over pipes (owner decision, 2026-12-07; built by PR #67, amended by Part 6, 63.5).** Pipes are drawn above the node layer (16.1), so a pipe that passes through a component box used to take a press inside that box. With the select tool, a press anywhere inside a component's 80 × 40 box now selects the **component**, even where a pipe segment crosses it. This applies to click, Ctrl/Cmd+click, Shift+click and the drag that follows. When boxes overlap, the topmost box wins. Ports, open-end grips and junctions keep their existing priority: the rule covers component boxes only, and only a press that would otherwise land on a pipe segment. A pipe segment outside every box is pressed as before. Pipes still draw on top and look the same. The pipe and place tools are unchanged. (`canvas/gestures.ts` `componentBoxAt`; tests in `canvas/componentHitPriority.test.tsx`.)

### 16.4 Moving and the re-routing rule (E12)

`moveObjects(doc, selection, delta)`. Let M be the selected components and junctions. For each pipe, classify its ends: *moving* (attached to an object in M), *fixed* (attached to an object not in M) or *open*.
- **No fixed end**, and at least one moving end or the pipe itself is selected: translate every route point by `delta`.
- **A moving end and a fixed end**: apply *end follow* to each moving end (below).
- Otherwise: unchanged.

*End follow* for end `a` (for `b`, reverse the route, apply, reverse back). The route is p0…pn and p0 moves by d = (dx, dy).
- n = 1 (a single segment): `route = defaultRoute(p0 + d, p1)`.
- n ≥ 2: p0' = p0 + d. If segment p0→p1 is horizontal, p1' = (p1.x, p1.y + dy); if vertical, p1' = (p1.x + dx, p1.y). All other points stay. Then `normalize`. Because a normalized route alternates horizontal and vertical segments, p1'→p2 keeps its orientation.
- If normalizing leaves fewer than 2 distinct points (the ends coincide), use `defaultRoute` instead.

During a drag the store holds `gesture: {kind: 'move', delta}`, and the canvas renders `moveObjects(doc, selection, delta)`, always from the original doc and never incrementally. Release commits `moveSelection(delta)` once (one undo step). A nudge is `moveSelection(±1, 0 | 0, ±1)`. There is no collision or overlap checking: pipes may pass over components (documented limitation).

### 16.5 Segment dragging (SPEC R5)

`dragSegment(doc, {pipeId, index: k}, t)`: segment k (p_k → p_{k+1}) moves perpendicular to itself by t grid units (a horizontal segment moves in y, a vertical one in x).
- p_k and p_{k+1} both shift by t. Neighbouring segments stretch or shrink automatically because they share the unchanged coordinate.
- If k = 0 and end `a` is attached (connector or junction), keep the original p0 and insert the shifted point after it (a jog). If `a` is open, p0 just moves. The same applies to k = n−1 with end `b`.
- Then `normalize`: zero-length segments disappear and collinear runs merge. The pipe never connects to anything it passes over, because connections live only in `a`/`b`.
- Live preview through `gesture: {kind: 'segment'}`. Release commits once (one undo step). An offset of 0 is a plain click and leaves the selection on the segment.

### 16.6 Pipe tool (SPEC R5)

`model/pipeTool.ts` is pure. It works on a grid point g.

- **Classification of g**, first match wins:
  1. a component **port** anchor → `port` (refused with a notice if that port already has a pipe: "Connector C1 in already has a pipe");
  2. a **junction** → `junction`;
  3. a point on an existing **pipe**: interior, bend or open end → `pipe`;
  4. inside or on the edge of a **component box** (not a port) → refused ("Click a connector, a junction, a pipe or empty grid");
  5. otherwise `empty`.
- **Draft**: `{ start: Target; points: GridPoint[] }`. `points[0]` is the start point, and each further point is a committed bend.
- **Preview** `previewRoute(draft, pointer)`: if the pointer is in line with the last point, one segment; otherwise an L. The L goes horizontal first, unless the draft's last segment is horizontal, in which case it goes vertical first so the corner is a real bend.
- **First click**: on a `port`, `junction`, `pipe` or `empty` point, start a draft. Nothing is committed yet.
- **Following clicks**:
  - `empty`: add the preview's points as bends.
  - `port`, `junction` or `pipe`: add the preview's points and **finish**.
  - Refused (no change, with a notice): a click on the last point; a new segment that would double back along the previous one; finishing on the start object itself ("A pipe cannot connect an object to itself").
- **Finish**: commit one document change containing the new pipe (`a` = start target or open; `b` = end target), any junctions, and any splits (16.7). The tool stays on with `draft: null`.
- **Esc**: with a draft that has at least one segment, finish with `b` open. With a draft that has no segment, discard it. With no draft, the tool turns off (`select`).
- **New ids** within one commit are allocated in this order: start junction, start split pipe, end junction, end split pipe, then the drawn pipe.

### 16.7 Junction auto-split

Landing on an existing pipe P at g:
- If g is **interior** to segment k, or a **bend** of P: create junction J at g. P keeps its id, ends at J, and keeps the route up to g. A new pipe P′ (next `P` id) runs from J to P's old end `b` along the rest of the route. P′ copies P's `color`; P's `name` stays on P only. The drawn pipe's end is J.
- If g is P's **open end**: create J at g and attach P's open end to J (no split).
- If start and end both land on the same original pipe, the second landing searches whichever of P/P′ now contains the point.

### 16.8 Pipe rendering

- **Stroke**: `pipe.color`, or theme `--pipe-default` (white in dark mode, #1f1f1f in light mode, owner-confirmed). Junction dots use `--pipe-default`.
- **Selection**: a 6 px accent halo with a 1 px contrasting outer line, drawn *under* the stroke, so it shows whatever the object's colour. `activeSegment` gets a thicker halo. Components get the same two-tone outline.
- **Errors and warnings**: a dashed red or amber halo, outside the selection halo, with a tooltip as in v1.
- **Crossings** (E13): `crossings(doc)` returns every proper intersection, meaning one horizontal and one vertical segment from different pipes (or two non-adjacent segments of the same pipe) that intersect strictly inside both. No junction exists there by construction, because a junction always ends both pipes. The vertical segment is drawn as two pieces with a 12 px gap centred on the crossing. Collinear overlaps and a bend that merely touches another pipe are not detected (documented limitation).
- **Open ends**: a red open-circle cap at the end point, plus the tooltip "Open end: connect it or delete the pipe". This shows at all times, not only after Calculate. It comes from the document, not from the engine.
- **After Calculate**: an arrowhead pointing along `direction`, with the v1 result label next to it (12 px above a horizontal segment, 12 px right of a vertical one). The default position is the midpoint of the pipe's longest segment. **Crossing visibility takes precedence over exact midpoint placement for the arrow and label** (`arrowSpot` in `PipeLayer.tsx`, P2-T14):
  - "Clear" means at least 13 px (half the 14 px arrow plus half the 12 px gap) from every crossing on that segment, whether this pipe is the gapped vertical or the horizontal of the crossing, and at least 7 px inside both ends of the segment.
  - If the midpoint of the longest segment is clear, the arrow and label go there.
  - Otherwise they slide along the same segment to the clear position nearest its midpoint.
  - If that segment has no clear position, the next-longest segment is tried the same way (longest first; among equal lengths, the first segment of the route).
  - If no segment has a clear position, the midpoint of the longest segment is kept.
  - Before Calculate, and whenever `result` is null, no arrows are drawn.
- **Known limitation (owner decision, 2026-12-03)**: the placement rule keeps a pipe's arrow and label clear of crossings on that pipe's own route only. Another pipe's label can still paint over a crossing gap, as labels can paint over other pipes' strokes, junction dots and components. No fix is planned.

### 16.9 Undo and redo (SPEC R2)

`model/history.ts`: `History = { past: SystemDescription[]; future: SystemDescription[]; coalesceKey: string | null }`, with `HISTORY_LIMIT = 200` (the SPEC asks for at least 100).
- **commit(prev, next, key?)**:
  - if `key` equals `history.coalesceKey`, keep `past` as it is (coalesce);
  - otherwise push `prev` onto `past`, trimming the oldest entries beyond the limit;
  - in both cases clear `future` and set `coalesceKey = key ?? null`.
- **Undo/redo** swap whole snapshots, clear `coalesceKey` and bump `revision`.
- The Inspector passes `coalesceKey = "<id>.<field>"` and calls `endCoalesce()` on blur.
- Selection, tool, gesture, pointer, theme, zoom and pan are not in history.
- After an undo or redo, ids that no longer exist are removed from `selection`.
- History is in memory only.

### 16.10 Clipboard (SPEC R2)

- **copy()**: `clipboard` = deep copies of the selected components, in document order. Junctions and pipes are ignored. An empty result leaves the clipboard unchanged.
- **cut()**: `copy()`, then delete those components and their attached pipes in one undo step.
- **paste(at)**: one undo step.
  - c = `(round((minX + maxX) / 2), round((minY + maxY) / 2))` over the clipboard's component centres; offset = `at − c`.
  - Each copy gets `nextId(type, used)`, applied one after another so ids increase in document order, plus the original's parameters, name and colour.
  - Pasted components are not connected and become the new selection.
- The canvas keyboard handler passes `at = pointer ?? viewportCentreGrid()`.

### 16.11 Palette, tools and pointer placement (SPEC R5, R8)

- The palette has Boiler, Chiller, Coil, Junction and **Pipe**. The active tool's button is highlighted (`aria-pressed`).
- Choosing a component or Junction sets `tool = place`. A translucent ghost follows `pointer` (the component centre sits on the grid point). One click places it with `addObject` (one undo step), then the tool returns to `select` with the new object selected.
- Esc, or choosing another palette item, cancels the placement.
- Pipe toggles `tool = pipe`. Choosing a component turns the Pipe tool off, and choosing Pipe cancels a pending placement.

### 16.12 Keyboard (SPEC R2, R4)

There is one `keydown` listener on `window`. It ignores events whose target is an editable element (`input`, `textarea`, `select`, `[contenteditable]`).

| Key | Acts when | Action |
|---|---|---|
| Ctrl/Cmd+Z | anywhere (not editing) | undo |
| Ctrl/Cmd+Y, Ctrl/Cmd+Shift+Z | anywhere | redo |
| Ctrl/Cmd+C / X / V | anywhere | copy / cut / paste |
| Delete, Backspace | focus inside the canvas | deleteSelection |
| Arrow keys | focus inside the canvas and a non-empty selection | `moveSelection(±1)`. Always `preventDefault`, so the page never scrolls |
| Esc | anywhere | In order: cancel a gesture, else pipe tool (16.6), else cancel placement, else clear the selection |

The canvas container has `tabIndex=0` and takes focus on every pointerdown.

### 16.13 Themes and colours (SPEC R7)

- `ui/src/theme/theme.ts`: a zustand store `{ preference: 'system'|'light'|'dark'; resolved: 'light'|'dark' }`.
  - The preference is persisted in localStorage key `fluid.theme`.
  - `system` follows `matchMedia('(prefers-color-scheme: dark)')`, including live changes.
  - The resolved theme is written to `document.documentElement.dataset.theme`.
- `ThemeSwitch.tsx` sits in the toolbar as a three-way control: System, Light, Dark.
- Every colour in every CSS file becomes a variable defined in `index.css` for both themes: background, panel, text, border, grid line, component fill and outline per type, `--pipe-default`, accent/selection, error, warning, label halo.
- `ui/src/theme/colors.ts`: `SWATCHES`, 8 named colours, for example red `#e5484d`, orange `#f76b15`, green `#30a46c`, teal `#12a594`, blue `#0090ff`, indigo `#3e63dd`, purple `#8e4ec6`, pink `#d6409f`.
  - A unit test asserts each has a WCAG contrast of at least 3:1 against both canvas backgrounds.
  - The developer may adjust shades to pass the test.
- A component's colour applies to its outline and type label. The fill stays the theme's.

### 16.14 Responsive layout (SPEC R1)

- Remove the Vite-template leftovers in `index.css`: the fixed-width `#root` (`width: 1126px`), the 56 px `h1` and its margins, and `min-height: 100svh`.
- `html, body, #root` fill the window with `overflow: hidden`. `.app` is a column flex: a toolbar of at most 48 px, then the workspace taking the rest.
- In the workspace: the palette has a fixed width of about 112 px; the canvas has `flex: 1; min-width: 0`; the side panel has `width: clamp(260px, 24vw, 360px)` and scrolls internally.
- React Flow tracks its container size. The viewport transform is anchored at the top-left, so resizing never moves the drawing on screen.
- Must be usable at 1024×640 with no page scrollbars.

### 16.15 Persistence and files (SPEC R9)

- `model/checkDrawing.ts`: `parseDrawing(json: unknown) → { ok: true; doc; migrated: boolean } | { ok: false; message }`. It:
  - accepts v1 and migrates it;
  - validates the v2 schema with ajv;
  - checks referential integrity (unique ids; every end id exists; `port` present exactly on component ends);
  - checks G1 and G3, and normalizes G2.

  Messages are readable, for example: "Pipe P3's route does not start at its connector B1 out." Engine-level problems (unconnected ports, open ends, two pipes on a port) are **not** refusals: they load and show as errors.
- **Startup**: read `fluid.drawing.v2`, falling back to `fluid.drawing.v1`. Run `parseDrawing`, then `resetDocument`. If the stored data is corrupted: start empty, show the v1 notice, and leave the stored value untouched until the first edit (v1 rule).
- **Autosave**: debounced 500 ms to `fluid.drawing.v2`, as `JSON.stringify(doc)`. Flushed on `pagehide`.
- **Save to file**: download `fluid-drawing.json` = `JSON.stringify(doc, null, 2) + "\n"`.
- **Open file**: `<input type="file" accept=".json,application/json">`. If `parseDrawing` fails, show its message and leave the drawing untouched. If it succeeds, ask "Replace the current drawing with <file name>?", then `loadDocument` (undoable).
- **Exactness** (P2-8c). The doc is plain JSON data that is never re-derived. Key order is fixed by the model constructors: `id, type, name, color, position, parameters` / `id, name, position` / `id, name, color, a, b, route`. So save → open gives a deep-equal doc and the same JSON string.

### 16.16 The nudge bug: root cause hypothesis (SPEC R4)

Owner observation: only **junctions** nudge wrongly; components are fine. That matches the following mechanism, worked out from the installed `@xyflow/react` 12.12.1 / `@xyflow/system` 0.0.84 source and v1's `Canvas.tsx`:

1. A v1 junction is a 20×20 node with `origin: [0.5, 0.5]`. Its stored `position` is the centre c, which is a multiple of 20. React Flow keeps `internals.positionAbsolute` as the **top-left**, c − 10, which is a half-cell off the grid. (`getNodePositionWithOrigin`: position − measured × origin, and `offsetWidth` gives exactly 20.)
2. On an arrow key, React Flow's `useMoveSelectedNodes` computes `positionAbsolute + 20·dir`, then **snaps that top-left** with `snapPosition` (`Math.round(v/20)·20`), then adds the origin offset back (+10). The top-left is always an exact half-cell, and `Math.round` rounds halves up, so:
   - right/down: c − 10 + 20 = c + 10 → snaps to c + 20 → +10 = c + 30;
   - left/up: c − 10 − 20 = c − 30 → snaps to c − 20 → +10 = c − 10.
3. v1's `snapJunctionChanges` then rounds the reported centre to the grid **a second time**. Half-cells again round up: c + 30 → **c + 40** (two steps); c − 10 → **c** (no move).

So a junction moves two steps right or down and does not move at all left or up. Components have `origin [0,0]` and on-grid top-lefts, so they are unaffected. In a mixed selection, pressing ← moves the components left while the junction stays. Relative to the group, the junction has moved the wrong way, which is what the owner sees.

There is a secondary effect. React Flow's arrow handler lives on the *focused node element*. When focus is elsewhere (after an Inspector edit, or an Issues-panel click), the arrow scrolls the page instead. In v1 the page is taller than the window (the `#root`/`h1` leftovers), so the drawing slides the opposite way.

Fix by design (E2, E10): there is no `origin` and no React Flow keyboard moving any more. `moveSelection` adds exactly ±1 to integer grid coordinates, from one window-level handler that always calls `preventDefault`. Regression tests are in P2-T10. They include a characterization test that recomputes the v1 chain with the real `snapPosition` from `@xyflow/system` and shows the 0 / +2 step result. The tester also confirms the old behaviour on `release/v1` in a real browser.

### 16.17 Dependencies

No new dependency, runtime or dev.

| Need | Covered by |
|---|---|
| Undo/redo | 60 lines of pure TS (E9), instead of `zundo` |
| Geometry, routing, crossings | Small integer maths, pure TS |
| Colour picker | Fixed swatches (E16) |
| File save/open | `Blob` + `URL.createObjectURL` + `<a download>`; `File.text()` |
| Theme | CSS variables + `matchMedia` |

Playwright end-to-end tests stay out of the repo, as in v1. The tester runs real-browser checks with their own tooling and commits scripts under `docs/tasks/<card>/` (accepted convention). See also question Q-P2-1.

---

## 17. File layout (Phase 2)

```
engine/src/model.rs            v2 types + `pub mod v1` (v1 types, v1→v2 conversion)              (P2-T2)
engine/src/result.rs           v2 codes, PipeResult.direction, version 2                         (P2-T2)
engine/src/lib.rs              version dispatch; P2-T2 bridge; P2-T3 stage wiring                (P2-T2, P2-T3)
engine/src/orient.rs           NEW: stages 1–3 (section 15)                                      (P2-T3)
engine/src/validate.rs graph.rs flow.rs thermal.rs solve.rs   v1 core; only the minimal hooks P2-T3 needs
engine/tests/orient.rs  direction.rs                         NEW                                (P2-T3)
api/src/lib.rs                 health schema_version 2                                           (P2-T2)
schema/*.v2.schema.json, schema/examples/v2/**                                                   (P2-T1)
ui/src/model/schema.ts         v2 types (final names: SystemDescription, Pipe, PipeEnd, GridPoint, …)  (P2-T1)
ui/src/model/schemaV1.ts       v1 types, moved from schema.ts                                    (P2-T1)
ui/src/model/geometry.ts  migrate.ts  checkDrawing.ts                                            (P2-T5)
ui/src/model/history.ts  ops.ts  selection.ts  clipboard.ts                                      (P2-T6)
ui/src/model/routing.ts                                                                          (P2-T7)
ui/src/model/pipeTool.ts                                                                         (P2-T8)
ui/src/store.ts                editor store (section 16.2)                                       (P2-T9)
ui/src/theme/theme.ts  ThemeSwitch.tsx  colors.ts                                                (P2-T4)
ui/src/canvas/Canvas.tsx  nodes.ts  viewport.ts  PipeLayer.tsx  Notice.tsx  gestures.ts          (P2-T9)
ui/src/canvas/select/selectGestures.ts  canvas/keyboard.ts      stub in T9, filled by            P2-T10
ui/src/canvas/place/placeTool.ts  canvas/place/GhostLayer.tsx  canvas/Palette.tsx  stub/T9 →   P2-T11
ui/src/canvas/pipe/pipeGestures.ts  canvas/pipe/DraftLayer.tsx  stub in T9 →                    P2-T12
ui/src/canvas/select/segmentGestures.ts (+ PipeLayer hit paths)  stub in T9 →                   P2-T13
ui/src/canvas/PipeLayer.tsx (crossings, open ends, arrows), results/IssuesPanel.tsx              (P2-T14)
ui/src/inspector/**                                                                              (P2-T15)
ui/src/storage/persistence.ts  fileio.ts  DrawingMenu.tsx                                        (P2-T9 minimal, P2-T16)
```

Removed in P2-T9: `model/serialize.ts`, `model/connections.ts`, `canvas/edges/PipeEdge.tsx` and their tests. v1 tester tests that reference the old store are ported or deleted, with the reason given in the PR.

---

## 18. CI rules (Phase 2)

The repository is now **public**. GitHub-hosted standard runners are free for public repositories, so Actions minutes are no longer a budget. That changes the cost reasoning, not the workflow shape:

- **Both checks must be green on the PR's exact head before merge:** `ci` (Linux: fmt, clippy, cargo test, UI lint, typecheck, test and build) and `portability` (its `portability (macos)` and `portability (windows)` jobs). An assessment with either check missing or red is not an ACCEPT.
- The workflows stay as they are. Triggers are `pull_request` + `workflow_dispatch` (main changes only through merged PRs whose head passed), with `paths-ignore` for Markdown and docs, and `concurrency` cancels superseded runs. These rules now exist for fast, unambiguous feedback rather than cost.
- Phase 2 tasks must not edit `.github/workflows/*` unless their card says so. If `ci` gets close to its 10-minute timeout as the UI test suite grows, raising it is an allowed one-line change: say so on the card and in the PR.
- Docs-only PRs (this plan, P2-T17) skip CI by design. Their check is the tester's walkthrough.
- No browser end-to-end tests in CI (Q-P2-1). UI tests run in Vitest + jsdom on all three OSes. Real-browser checks are tester steps.

---

## 19. Risks and open questions

Open questions. Each has a default this plan implements unless the owner says otherwise:

| # | Question | Default |
|---|---|---|
| Q-P2-1 | Now that CI minutes are free, add a Playwright smoke job (real Chromium) for the pipe tool and nudging? | No for Phase 2: it is a heavy dev dependency (SPEC constraint), and the logic is covered by pure-function tests plus tester browser checks. It is a good follow-up if regressions appear. |
| Q-P2-2 | Deleting a junction: remove its pipes (v1 behaviour) or leave them with open ends? | Remove them, as v1 does. It is undoable. |
| Q-P2-3 | Collinear overlapping pipes, and a bend touching another pipe, are allowed and not flagged. | Allowed. The pipe tool cannot create them by clicking (a click on a pipe always ends there). Only L-corners and segment drags can, and the user can see them. |
| Q-P2-4 | Free colour picker? | No: 8 swatches + Default (E16). The schema stores any `#rrggbb`, so a picker can be added later without a contract change. |
| Q-P2-5 | Should "New drawing" and "Open file" be undoable? | Yes (one step each). The startup load is not. |
| Q-P2-6 | Engine keeps accepting v1 requests indefinitely? | Yes (E5). The cost is one small conversion module. |
| Q-P2-7 | Proxy zeros (section 15.2, exception). When the coils' `Q / dT` cancel exactly, a stream can have a zero proxy flow although v1, on real flows, found a small flow in it. Should the real flows decide? | **Decided by the owner (2026-12-03): no.** Such a stream stays an error, free or source: `zero_flow`, or `reverse_flow` for a source stream whose proxy flow is negative. "A real life design shouldn't have this problem and the user would benefit more from being informed that their inputs are wrong." This replaces the earlier option B (PR #36); P2-T18 is withdrawn (PR #37 closed unmerged). **Partly reversed by the owner on 2026-12-08 (Q-V2.1-14 (b), 67.10.10, V2.1-T17):** the proxies become the seed flows (each load's own rule at its seed temperature), so example R solves as in v1; flows that cancel at the seed (R0) stay `zero_flow`. The `reverse_flow` part was already replaced by 67.10.2. |

Risks:
- **Main is not owner-usable mid-phase.** After P2-T9 merges, main has the new editor core but no drag, nudge or pipe drawing until wave 5 lands (P2-T10–T13). The owner should keep using `release/v1` until P2-T17 is merged. The PR descriptions of P2-T9…T13 say so.
- **P2-T9 is the largest card** (store, canvas shell, consumers, removals). Mitigation: all logic is already written and tested in P2-T5–T8; T9 is wiring, and its acceptance criteria are deliberately "nothing regressed except the listed interim gaps". Flag `hotspot: ui/src/store.ts` if any later card needs to touch it.
- **React Flow interactions with our pointer handlers** (d3-zoom capturing events, `ViewportPortal` above nodes). Mitigation: React Flow's interactive features are all off (16.1). P2-T9's tester verifies in a real browser that left-drag, click and wheel reach our handlers and that middle-drag pans.
- **Proxy-flow orientation versus real flows** (section 15.1, stages 3–4). A free stream's sign could differ between `Q/dT` proxies and real flows only when that stream carries a tiny fraction of the flow. Mitigation: the re-orientation loop, plus a test that builds such a near-balanced cross-connection. Where the proxies cancel exactly (proxy zero), the stream gets `zero_flow`, by owner decision (section 15.2, Q-P2-7). (Since 67.10.10 the proxies are the seed flows, v1's first-pass flows for water, so the stage-3 sign is v1's first-pass sign.)
- **Inspector drafts after undo** show stale strings unless re-keyed. Mitigation: the `revision` counter (16.2); P2-T15 keys `Details` on `id + revision`.
- **v1 engine tests whose expectations change** (drawn-backwards `reverse_flow`, `invalid_port` for `from` on an `in` port): P2-T3 updates them and must list every changed expectation, with the reason, in the PR.
- **Performance**: whole-document snapshots and O(segments²) crossing detection are fine for hundreds of objects. P2-T14 adds a 500-pipe crossing test with a time budget (< 50 ms in jsdom).

---

## 20. Phase 2 task list

Legend:
- **[OWNER APPROVAL BEFORE MERGE]** marks a task with a real reason to wait for the owner. Only P2-T1 has one: it fixes the v2 file format that every saved drawing and downloaded file will use, so changing it after merge means another migration.
- P2-T3 changes solver semantics, but those semantics are fully specified here, and the owner approves them by approving this plan. P2-T18 (a proxy-zero amendment) was withdrawn by owner decision on 2026-12-03 (PR #37 closed unmerged).
- P2-T16 migrates stored drawings, but non-destructively (the v1 key is never written).
- "Files" lists the only files a task may create or edit. A task that needs another file or a new dependency flags it on its card instead.
- Every code task must be green on both `ci` and `portability` (section 18).

### Waves (no two tasks in a wave share a file)

| Wave | Tasks | Notes |
|---|---|---|
| 1 | P2-T1 ∥ P2-T4 | contract; layout/theme |
| 2 | P2-T2 ∥ P2-T5 | engine parse/bridge; UI geometry/migration |
| 3 | P2-T3 ∥ P2-T6 ∥ P2-T7 ∥ P2-T8 | engine solve; three pure UI model modules |
| 4 | P2-T9 | switch-over (needs T2, T4–T8) |
| 5 | P2-T10 ∥ P2-T11 ∥ P2-T12 ∥ P2-T13 ∥ P2-T15 ∥ P2-T16 | each owns its own stub files from T9. P2-T3 may still be running. |
| 6 | P2-T14 | after T13 (shares `PipeLayer.tsx`) and T3 (real directions) |
| 7 | P2-T17 | docs |
| 8 | ~~P2-T18~~ | **Withdrawn** by owner decision (2026-12-03): proxy zeros stay `zero_flow` (section 15.2). PR #37 closed unmerged. Nothing to schedule. |

---

### P2-T1: Contract v2 (schemas, fixtures, SCHEMA.md, TS types)  **[OWNER APPROVAL BEFORE MERGE]**
- **Depends on:** none
- **Build:**
  - The two v2 JSON Schemas exactly as in section 14, and every fixture in section 14.6. The migrated fixtures are hand-computed with the 14.5 rules.
  - `docs/SCHEMA.md` rewritten for v2: every field, the geometry invariants G1–G3, the 26 issue codes with v2 meanings, `direction`, a fixture table with the expected code for each `engine-invalid` file, and a "version 1" section on the mapping.
  - `ui/src/model/schema.ts`: v2 types with the final names, the v2 `ERROR_CODES` (23) and `WARNING_CODES`, and `SCHEMA_VERSION = 2`.
  - `ui/src/model/schemaV1.ts`: the v1 request types, moved unchanged.
  - Every existing import of v1 *request* types switches to `schemaV1` (one-line edits). Result and issue types come from `schema.ts`.
  - The v1 UI keeps working exactly as before.
- **Files:** `schema/system-description.v2.schema.json`, `schema/calculation-result.v2.schema.json`, `schema/examples/v2/**`, `docs/SCHEMA.md`, `ui/src/model/schema.ts`, `ui/src/model/schemaV1.ts`, `ui/src/model/schema.test.ts` (+ a new `schema.v2.test.ts`), and one-line import edits in existing `ui/src/**` files.
- **Acceptance criteria:**
  1. ajv (2020) accepts every `v2/valid` and `v2/engine-invalid` fixture and rejects every `v2/invalid` fixture. v1 fixtures still pass the v1 schema.
  2. Every v2 fixture satisfies G1–G3 (a test helper in `schema.v2.test.ts` checks them; P2-T5 later replaces it with `checkDrawing`).
  3. The TS `ERROR_CODES` and `WARNING_CODES` equal the v2 result schema enums (test).
  4. `ac5.result.json` (v2) passes the result schema, and every pipe has `direction`.
  5. SCHEMA.md covers every v2 schema field and code (the tester spot-checks).
  6. `npm run lint && npm run typecheck && npm test && npm run build` pass, and the app behaves exactly like v1 (tester smoke check).
- **Tests required:** `schema.v2.test.ts` (fixtures × schema, G1–G3 helper, code lists).

### P2-T2: Engine accepts v2 (model, result, conversion, interim bridge)
- **Depends on:** P2-T1
- **Build:**
  - Rust v2 model and `model::v1` (moved v1 types + conversion), with version dispatch in `parse_system` (14.3) and the integral rule for coordinates.
  - `result.rs`: the 23 error codes, `PipeResult.direction`, version 2.
  - **Interim bridge** in `lib.rs`:
    - any open end → `status: invalid` with `pipe_open_end` issues;
    - otherwise treat `a` as `from` and `b` as `to`, run the unchanged v1 pipeline, and set `direction: "a_to_b"`.
  - API health `schema_version: 2`.
  - Update existing tests for result version 2. Tests that call internal modules on v1 JSON parse it with the v1 types.
- **Files:** `engine/src/model.rs`, `engine/src/result.rs`, `engine/src/lib.rs`, `engine/tests/contract.rs` (+ the minimal mechanical edits to other `engine/tests/*.rs` needed to compile), `api/src/lib.rs`, `api/tests/*.rs`.
- **Acceptance criteria:**
  1. Every `v2/valid` fixture validates against the v2 schema (Rust `jsonschema`) and parses. Every `v2/invalid` fixture fails the schema, and the structural ones (`fractional-position`, `null-end`, `v1-from-field`, `unknown-field`, `color-on-junction`, `bad-version-string`) give `schema_violation` with a JSON path. `route-one-point` and `bad-color` are exempt from "never ok" (section 14 file list).
  2. Every v1 fixture still parses (converted) and gives the same numbers as before. The AC5 v1 and v2 fixtures both match section 5 within 0.5%.
  3. Every engine output in the suite validates against `calculation-result.v2.schema.json`.
  4. `IssueCode` serializes to exactly the 26 strings of section 14.4 (test lists them).
  5. `v2/engine-invalid/open-end.json` gives `pipe_open_end` with `field: "b"`. The other engine-invalid fixtures give `status: "invalid"` (exact codes arrive in P2-T3).
  6. Health returns `schema_version: 2`. A v1 UI (`release/v1`) can still calculate against this engine (tester: run `release/v1`'s UI against this API).
- **Tests required:** `contract.rs` extended (v2 fixtures × schema × parse, version dispatch, code list, result schema).

### P2-T3: Engine direction-free solve
- **Depends on:** P2-T2
- **Build:** section 15. This means `orient.rs` (stages 1–3), wiring in `lib.rs` to replace the bridge, the stage-4 re-orientation, and the minimal hooks in the v1 core. Changed v1 test expectations are listed in the PR.
- **Files:** `engine/src/orient.rs`, `engine/src/lib.rs`, `engine/src/validate.rs`, `engine/src/graph.rs`, `engine/src/flow.rs`, `engine/src/solve.rs`, `engine/src/thermal.rs` (only as needed), `engine/tests/orient.rs`, `engine/tests/direction.rs`, the existing `engine/tests/*.rs` (expectation updates only), `docs/SCHEMA.md` (only to correct section 4 tolerances or messages if needed).
- **Acceptance criteria (P2-9):**
  1. AC5 (`ac5-parallel-coils`, `ac5-backwards`, `ac5-bent`), AC6 and the chiller case match section 5 within 0.5%. All three AC5 variants give identical numbers (relative 1e-12).
  2. **Swap invariance:** for every v1 and v2 valid fixture and every document in `topology.rs`, `mixing.rs` and `acceptance.rs`, results are identical (relative 1e-12) under (a) all ends swapped, (b) alternate pipes swapped, (c) reversed pipe order. Directions flip exactly where ends were swapped.
  3. Every v1 test that expected `reverse_flow` for a pipe drawn backwards now solves, with `direction: "b_to_a"` on that pipe.
  4. Every `engine-invalid` fixture gives exactly its code from SCHEMA.md section 6, with the object, field and related ids from section 14.4. Also tested:
     - a pipe joining `out` to `out` directly, and through a two-pipe junction (`direction_conflict` on every pipe between them);
     - a source stream forced backwards (`reverse_flow`);
     - a free cross-connection between two headers with flow in each direction (directions correct, no error);
     - a near-balanced cross-connection that needs re-orientation (stage 4).
  5. Conservation checks from T6 criterion 4 hold for every solved case. Output validates against the v2 result schema.
  6. 200-coil parallel system in under 1 s (debug test).
  7. `cargo clippy -D warnings` clean.
- **Tests required:** `orient.rs` (one test per stage-1/2/3 code with ids/fields), `direction.rs` (swap/permutation invariance harness over all fixtures and topology documents, plus criteria 1, 3 and 4).

### P2-T4: Responsive layout and theme system
- **Depends on:** none (parallel with P2-T1)
- **Build:** sections 16.13 (theme store, switch, CSS variables, swatches with contrast test) and 16.14 (layout). Convert every hard-coded colour in the CSS files to variables. React Flow `colorMode` is wired in P2-T9; this task only exports `useTheme`.
- **Files:** `ui/src/index.css`, `ui/src/App.css`, `ui/src/App.tsx` (toolbar: add `ThemeSwitch`), `ui/src/theme/**`, `ui/src/canvas/canvas.css`, `ui/src/results/results.css`, `ui/src/inspector/inspector.css`, `ui/src/App.test.tsx`.
- **Acceptance criteria:**
  - **P2-1:** at 1024×640, 1366×768 and full screen, no page scrollbars. Resizing live resizes the canvas and panels, and the drawing does not jump (tester, real browser, a v1 drawing on screen).
  - **P2-11 (theme part):**
    - the default follows the OS/browser setting, including a live OS switch;
    - the System/Light/Dark switch overrides it and survives reload;
    - every panel, button, tab, notice, node, label and overlay is readable in both modes (tester screenshots of both, committed under `docs/tasks/<card>/`).
  - Swatch contrast test passes. `--pipe-default` is `#ffffff` in dark and `#1f1f1f` in light.
- **Tests required:** theme store unit tests (default from a mocked `matchMedia`, override, persistence, live change); swatch contrast test; App smoke test still passes.

### P2-T5: UI model: geometry, v1→v2 migration, drawing check
- **Depends on:** P2-T1
- **Build:**
  - `geometry.ts`: `componentBox`, `portAnchor`, `anchorOf(doc, end)`, `normalize`, `defaultRoute`, `segments`, `locateOnRoute(route, g)` → interior / bend / end / null, `crossings(doc)`, `pointInRect`.
  - `migrate.ts` (14.5).
  - `checkDrawing.ts` (`parseDrawing`, 16.15).
- **Files:** `ui/src/model/geometry.ts`, `ui/src/model/migrate.ts`, `ui/src/model/checkDrawing.ts`, and their `*.test.ts`.
- **Acceptance criteria:**
  1. `migrateV1(f)` deep-equals the matching `v2/valid` fixture for all six v1 valid fixtures (part of P2-10).
  2. `normalize` and `defaultRoute` satisfy G1/G2 for a property-style table of at least 50 point pairs, including equal points and points one cell apart.
  3. `parseDrawing` accepts every v2 valid and engine-invalid fixture unchanged. It rejects every v2 schema-invalid fixture, plus: a route not starting at its anchor, a diagonal segment, a duplicate id, a dangling end id, and a port on a junction end. Each rejection has a readable message naming the object. It accepts v1 fixtures with `migrated: true`.
  4. `crossings` finds exactly the proper crossings in hand-built cases: a plus, a T-touch (no crossing), a shared junction (no crossing), a self-crossing pipe, and collinear overlap (none).
- **Tests required:** unit tests for every function and criterion.

### P2-T6: UI model: history, document ops, selection rules, clipboard
- **Depends on:** P2-T5
- **Build:** `history.ts` (16.9), `ops.ts` (`addObject`, `deleteObjects` with cascade to attached pipes, `updateParameters`, `rename`, `setColor`), `selection.ts` (click semantics and `boxSelect` fully-inside, 16.3), `clipboard.ts` (16.10). All pure. Key order as in 16.15.
- **Files:** `ui/src/model/history.ts`, `ops.ts`, `selection.ts`, `clipboard.ts`, and their tests.
- **Acceptance criteria:**
  1. History: 250 commits keep the latest 200; undo × n then redo × n round-trips exactly (deep-equal); a commit after undo clears redo; coalescing merges same-key commits and stops at a different key or `endCoalesce`.
  2. Paste (P2-2 logic): ids continue each type's sequence; parameters, name and colour are copied; the relative layout is kept; the group centre lands on the target; nothing is connected; repeated paste makes more copies. Cut deletes the components and their pipes. Junctions and pipes in the selection are not copied.
  3. Box select: fully-inside rule for components, junctions and pipes; additive mode; empty box.
  4. `setColor` applies to components and pipes and ignores junctions; `null` removes the key.
  5. Every op returns a doc that passes `parseDrawing` and preserves key order.
- **Tests required:** unit tests per criterion.

### P2-T7: UI model: routing (move, nudge, segment drag)
- **Depends on:** P2-T5
- **Build:** `routing.ts`: `moveObjects(doc, selection, delta)` (16.4) and `dragSegment(doc, ref, offset)` (16.5).
- **Files:** `ui/src/model/routing.ts`, `ui/src/model/routing.test.ts`.
- **Acceptance criteria:**
  1. After any move or segment drag, every route satisfies G1–G3 (an invariant checked in every test, plus a randomized test: 500 random moves and drags over the `ac5-bent` fixture with a fixed seed).
  2. End follow: a moved component keeps its pipes attached and every bend except the first segment's far point. Single-segment pipes become `defaultRoute`. A pipe whose ends both move translates.
  3. **P2-8a logic:** dragging an interior segment shifts it and stretches its neighbours. Dragging an end segment attached to a connector or junction inserts a jog and keeps the end fixed; an open end moves with the segment. Zero-length segments are removed. The pipe's `a`/`b` never change.
  4. Nudge: 100 mixed ±1 moves of a selection with components and junctions, including at negative coordinates, move every selected object exactly by the sum (part of P2-5).
- **Tests required:** as above.

### P2-T8: UI model: pipe tool
- **Depends on:** P2-T5
- **Build:** `pipeTool.ts`: `classify`, `PipeDraft`, `previewRoute`, `click`, `escape` (16.6) and the split logic (16.7). It returns `{ draft, doc?, notice? }`.
- **Files:** `ui/src/model/pipeTool.ts`, `ui/src/model/pipeTool.test.ts`.
- **Acceptance criteria:**
  1. **P2-6 logic:** a scripted click sequence builds the AC5 system:
     - a supply main from boiler `out`, with bends, to C1 `in`;
     - pipes from C2 `in` and C3 `in` that land on the supply main;
     - a return main from C1 `out` to boiler `in`;
     - pipes from C2 `out` and C3 `out` that land on the return main.

     The resulting doc passes `parseDrawing`. It has 4 junctions with exactly 3 pipes each, every component port has exactly one pipe, and there are no open ends. This is hydraulically the AC5 fixture; its numbers are checked against the engine in P2-T12.
  2. **P2-7 logic:** a pipe drawn across another without a click there creates no junction and leaves both pipes untouched. Ending on a pipe interior creates exactly one junction and splits that pipe into two, both with the original colour; ids follow the 16.6 order. Landing on a bend and on an open end behave as in 16.7.
  3. **P2-8 logic:** Esc with at least one segment finishes with `b` open; Esc with no segment commits nothing; Esc with no draft returns `tool: select` (signalled to the store).
  4. Refusals give a notice and no change: an occupied connector, a component body, the last point, doubling back, ending on the start object.
  5. The L preview follows the 16.6 corner rule, and every committed route satisfies G1–G3.
- **Tests required:** as above.

### P2-T9: UI switch-over: editor store, canvas shell, consumers
- **Depends on:** P2-T2, P2-T4, P2-T5, P2-T6, P2-T7, P2-T8
- **Build:**
  - `store.ts` exactly per 16.2, wired to the model modules.
  - `Canvas.tsx` per 16.1:
    - the viewport-only React Flow;
    - `nodes.ts` adapter;
    - `PipeLayer.tsx` drawing routes with colours, selection halos and v1-style result labels;
    - `Notice.tsx`;
    - `viewport.ts` (`viewportCentreGrid`);
    - `gestures.ts` dispatcher, routing pane, node and segment pointer events and `window` keydown to the stub modules of 17 (each exporting typed no-op handlers);
    - click selection (single/Ctrl/Shift) on nodes;
    - `colorMode` from `useTheme`.
  - Palette keeps v1 "add at viewport centre" via `addObject`.
  - Consumers moved to the new store:
    - Inspector: single selected object, or "N objects selected";
    - JsonView: `doc`;
    - CalculateButton and client: send `doc`;
    - IssuesPanel and `issues.ts`;
    - DrawingMenu: New drawing becomes `clearDrawing`.
  - Persistence: v2 key, `parseDrawing`, `resetDocument`. v1-key fallback and files come in P2-T16.
  - Delete `serialize.ts`, `connections.ts` and `PipeEdge.tsx` with their tests. Port or delete the tests that used the old store.
- **Files:** `ui/src/store.ts`, `ui/src/store.test.ts`, `ui/src/canvas/**` (create all stubs of 17), `ui/src/inspector/Inspector.tsx`, `ui/src/json/JsonView.tsx`, `ui/src/results/**`, `ui/src/api/client.ts`, `ui/src/storage/**`, `ui/src/model/serialize.ts` (delete), `ui/src/model/connections.ts` (delete), the related tests, and `ui/src/App.tsx` only if wiring requires it.
- **Acceptance criteria:**
  1. Store tests: every document action is one history entry and clears `result`; selection and tool actions are not history entries; undo/redo restore `doc` exactly and bump `revision`; vanished ids leave the selection.
  2. In a real browser (tester):
     - v2 fixtures (loaded via `localStorage` `fluid.drawing.v2`) render with components, junctions and every bent route on the grid;
     - left-click selects;
     - middle-drag pans and wheel zooms;
     - React Flow does not drag, connect or box-select by itself;
     - Calculate on `ac5-bent` shows v1-equivalent numbers;
     - colours from the fixture render;
     - the default pipe is white in dark mode.
  3. **P2-8c (browser storage part):** loading `ac5-bent` into storage, reloading, and reading `JSON.stringify(doc)` gives the identical string.
  4. JSON view = `doc` and updates live.
  5. Interim gaps are **only** drag, nudge, keyboard shortcuts, pipe drawing, placement and segment dragging (listed in the PR body: "main not owner-usable until wave 5").
- **Tests required:** store unit tests; Canvas render test (nodes at the right px from grid; one SVG path per pipe with the route's points; colours applied); persistence tests updated (v2 key, corrupted cases).

### P2-T10: Selection, move, nudge and shortcuts
- **Depends on:** P2-T9
- **Build:**
  - `canvas/select/selectGestures.ts`: node drag-move via `gesture: move` with the 4 px threshold, the box selection gesture and overlay, pane-click clear, Ctrl/Shift semantics.
  - `canvas/keyboard.ts`: the 16.12 table.
- **Files:** `ui/src/canvas/select/selectGestures.ts`, `ui/src/canvas/select/BoxOverlay.tsx`, `ui/src/canvas/keyboard.ts`, and their tests.
- **Acceptance criteria:**
  - **P2-4:**
    - Ctrl/Cmd+click adds and Shift+click removes;
    - a box selects objects fully inside, and Ctrl/Cmd+drag adds;
    - drag-move moves the whole selection with pipes following (16.4), as one undo step;
    - Delete, copy and cut act on the selection.
  - **P2-5:** in the browser, 100 consecutive mixed arrow presses at zoom 0.5, 1 and 2 on (a) a junction alone, (b) a component alone, (c) a mixed selection of components and junctions. Every press moves exactly one grid step in the pressed direction, and the page never scrolls (tester, with the JSON positions checked before and after).
  - **P2-2/P2-3:** paste goes to the pointer's grid point, or the viewport centre when the pointer is off-canvas. Undo and redo step through add, delete, move, nudge, paste, cut and Inspector edits, and the JSON view returns exactly. Cmd works on macOS (tester on macOS, or the portability runner plus a jsdom `metaKey` test).
  - Shortcuts do nothing while focus is in a text field; text editing keeps its native undo/copy/paste.
  - **R4 root cause:** the 16.16 explanation is confirmed by (1) a characterization test that recomputes the v1 chain with `@xyflow/system`'s real `snapPosition` and shows a junction at c moving to c + 40 right and to c left, and (2) the tester reproducing it on `release/v1`.
- **Tests required:** a jsdom keyboard regression test on the real `Canvas`: a junction alone, a junction at negative coordinates, and a junction mixed with components in one selection; 100 mixed presses; exact ±1 each; `preventDefault` called. Also tests for box-select and drag gestures via pointer events, shortcut routing, and the text-field guard.

### P2-T11: Palette tools and pointer placement
- **Depends on:** P2-T9
- **Build:** the palette with five tools and highlighted state (16.11), `canvas/place/placeTool.ts` (ghost follows `pointer`; click places; Esc cancels), `GhostLayer.tsx`, and the tool-switching rules.
- **Files:** `ui/src/canvas/Palette.tsx`, `ui/src/canvas/place/**`, and their tests.
- **Acceptance criteria:**
  - **P2-8b:** choosing a component makes its ghost follow the pointer on the grid; one click places it there (one undo step) and selects it; Esc places nothing.
  - Choosing a component turns the Pipe tool off; choosing Pipe cancels a placement; Pipe stays highlighted until turned off (tester).
  - Junction placement works the same way.
- **Tests required:** palette state tests (tool transitions); placement test with mocked pointer → grid.

### P2-T12: Pipe drawing interaction
- **Depends on:** P2-T9 (and P2-T8 through it)
- **Build:** `canvas/pipe/pipeGestures.ts` (pane, node and port clicks → `pipeClick(grid)`; Esc → `pipeEscape`) and `DraftLayer.tsx` (the drawn draft, the live L preview and a target highlight under the pointer). Refusals show through `Notice`.
- **Files:** `ui/src/canvas/pipe/**`, and their tests.
- **Acceptance criteria:**
  - **P2-6** (tester, real browser and real engine): draw the AC5 system (boiler + three parallel coils) with clicks only, including bends, connector ends and automatic junctions; Calculate matches section 5 within 0.5%.
  - **P2-7:** crossing without a click gives no junction and separate pipes in the JSON; ending on a pipe gives exactly one junction and a split.
  - **P2-8:** Esc mid-draw leaves an open end; Esc with no draft turns the tool off; an occupied connector shows the message.
- **Tests required:** gesture tests driving `pipeClick` via simulated clicks and asserting the resulting doc; DraftLayer render test of the L preview.

### P2-T13: Pipe segment selection and dragging
- **Depends on:** P2-T9 (and P2-T7 through it)
- **Build:** transparent hit paths per segment in `PipeLayer.tsx`, the `activeSegment` highlight, and `canvas/select/segmentGestures.ts` (pointerdown on a segment selects the pipe and segment; drag → `gesture: segment` → `dragSegment` on release; Delete removes the whole pipe through `deleteSelection`).
- **Files:** `ui/src/canvas/PipeLayer.tsx`, `ui/src/canvas/select/segmentGestures.ts`, and their tests.
- **Acceptance criteria:**
  - **P2-8a** (tester):
    - every straight segment of a bent pipe can be selected (highlighted; the Inspector shows the pipe);
    - dragging moves it sideways on the grid with neighbours following and ends staying attached;
    - an open end moves with its segment;
    - one undo restores the previous route exactly.
  - Dragging a segment over other pipes or connectors never connects it (the JSON `a`/`b` are unchanged).
- **Tests required:** pointer-event tests on hit paths (select, drag, release → one history entry); render test of the highlight.

### P2-T14: Pipe rendering: crossings, open ends, flow direction
- **Depends on:** P2-T13, P2-T3
- **Build:**
  - In `PipeLayer.tsx`: crossing gaps (E13) using `crossings()`; open-end caps and tooltips; arrowheads along `direction` with labels at the longest segment's midpoint, only when `result` is set.
  - In `IssuesPanel.tsx`: a "Drawing" group listing open ends (from the doc, clickable to select). The engine's `pipe_open_end` for the same pipe is not listed twice.
- **Files:** `ui/src/canvas/PipeLayer.tsx`, `ui/src/results/IssuesPanel.tsx`, `ui/src/results/issues.ts`, and their tests.
- **Acceptance criteria:**
  - **P2-7 (rendering):** every crossing without a junction shows a gap on the vertical pipe (tester screenshot); a junction shows no gap.
  - **P2-8 (rendering):** an open end shows as an error on the canvas and in the Issues panel at once, before Calculate, until it is connected.
  - **P2-9 (canvas):** before Calculate there are no arrows. After Calculate every pipe shows its computed direction, including pipes drawn "backwards" (draw a return pipe from coil to boiler versus from boiler to coil: same arrow). Editing removes the arrows.
  - 500-pipe crossing detection under 50 ms (jsdom test).
- **Tests required:** render tests for the gap, the cap and arrows with a fixed result (`v2/results/ac5.result.json`); IssuesPanel drawing-group test; performance test.

### P2-T15: Inspector multi-select and colours
- **Depends on:** P2-T9
- **Build:**
  - Inspector with one object: v1 fields plus a colour row (8 swatches + Default) and, for pipes, a read-only ends line ("B1 out ↔ J1" or "open") and the direction text after Calculate.
  - With several objects: "N objects selected", a colour row applying to all components and pipes in them (one undo step), and Delete.
  - Field edits pass `coalesceKey` and call `endCoalesce` on blur. `Details` is keyed on `id + revision` so drafts re-sync after undo.
- **Files:** `ui/src/inspector/**`.
- **Acceptance criteria:**
  - **P2-11 (colours):** colours set on pipes and components are saved, survive reload and render in both themes. Default returns to the theme colour. Selection and error outlines stay visible on every swatch (tester screenshots).
  - **P2-3 (Inspector part):** typing a new load is one undo step; undo restores the old value in the field and the JSON view.
  - **P2-4:** the multi-select count is shown, and colour applies to all.
  - Name `maxLength` 64 is kept (v1 rule).
- **Tests required:** Inspector tests for single, multi and pipe views, swatch apply, coalesced undo and the revision re-sync.

### P2-T16: Files and v1 drawing migration
- **Depends on:** P2-T9
- **Build:** `storage/fileio.ts` (save download, open + `parseDrawing` + confirm + `loadDocument`); DrawingMenu "Save to file" and "Open file…" with readable error display; persistence fallback to the `fluid.drawing.v1` key with migration (16.15), never writing it.
- **Files:** `ui/src/storage/**`.
- **Acceptance criteria:**
  - **P2-8c:**
    - a drawing with components, junctions, bent pipes, open ends and custom colours, saved to a file and opened again, gives `JSON.stringify` equality and identical grid positions;
    - separately, browser storage plus a reload gives the same;
    - every position in the JSON is an integer (tester and unit test).
  - An invalid file (not JSON, schema-invalid, geometry-invalid) is refused with a readable message, and the drawing is untouched. A valid file asks for confirmation, and Cancel changes nothing.
  - **P2-10:** with only a v1 drawing in `fluid.drawing.v1` (the AC5 drawing made in `release/v1`), the app starts with it converted, with no prompt. Calculate gives the v1 AC5 numbers. `fluid.drawing.v1` is byte-identical afterwards. Opening a v1 `.json` file converts it too.
- **Tests required:** fileio tests (Blob content, parse errors, confirm and cancel); persistence tests (v1 fallback, v2 precedence, v1 key untouched, corrupted cases).

### P2-T17: Owner guide, README, traceability (docs only)
- **Depends on:** all above
- **Build:** update `docs/OWNER_GUIDE.md` for Phase 2:
  - drawing AC5 with the Pipe tool (replacing the drag-connect steps and the localStorage shortcut with Open file of `schema/examples/v2/valid/ac5-parallel-coils.json`);
  - selection, shortcuts, undo, copy and paste;
  - segment dragging;
  - themes and colours;
  - files;
  - how v1 drawings are converted and that `release/v1` still opens them;
  - new error codes;
  - the Phase 2 limitations (Q-P2-2/3 defaults, no obstacle avoidance).

  Also a P2-1…P2-12 traceability table (criterion → tests and tester steps), and the README quickstart.
- **Files:** `README.md`, `docs/OWNER_GUIDE.md`.
- **Acceptance criteria:** the tester follows the guide on a fresh clone and draws, calculates and saves AC5 with the Pipe tool; every command runs as written on macOS, Windows (PowerShell, `npm.cmd`) and Linux; the traceability table covers P2-1…P2-12.
- **Tests required:** none automated (docs).

### P2-T18: Engine: proxy-zero streams decided by real flows (withdrawn)
**Withdrawn by owner decision (2026-12-03):** proxy zeros stay a `zero_flow` error (section 15.2, Q-P2-7), so the engine on main is unchanged; PR #37 was closed unmerged.

---

## 21. Traceability: Phase 2 criteria → tasks

| SPEC | Automated (tasks) | Real-browser tester check |
|---|---|---|
| P2-1 layout | P2-T4 | P2-T4 |
| P2-2 copy/cut/paste | P2-T6, P2-T10 | P2-T10 |
| P2-3 undo/redo | P2-T6, P2-T9, P2-T15 | P2-T10, P2-T15 |
| P2-4 selection | P2-T6, P2-T10 | P2-T10 |
| P2-5 nudging | P2-T7, P2-T10 (regression incl. junctions) | P2-T10 |
| P2-6 pipe tool AC5 | P2-T8 | P2-T12 |
| P2-7 crossing vs junction | P2-T5, P2-T8, P2-T14 | P2-T12, P2-T14 |
| P2-8 open ends, Esc | P2-T8, P2-T14 | P2-T12, P2-T14 |
| P2-8a segment drag | P2-T7, P2-T13 | P2-T13 |
| P2-8b placement | P2-T11 | P2-T11 |
| P2-8c exact save/load | P2-T5, P2-T9, P2-T16 | P2-T9, P2-T16 |
| P2-9 engine direction | P2-T2, P2-T3, P2-T14 (P2-T18 withdrawn by owner decision, PR #37) | P2-T14 |
| P2-10 v1 drawing conversion | P2-T5, P2-T2, P2-T16 | P2-T16 |
| P2-11 themes and colours | P2-T4, P2-T15 | P2-T4, P2-T15 |
| P2-12 tests, CI, guide | all; section 18 | P2-T17 |

---

# Part 3: Phase 3, connector layout and multi-object editing

Source: SPEC.md section "Phase 3: connector layout and multi-object editing" (R10–R13, P3-1…P3-8), approved by the owner in PR #39. Phase 2 (P2-T1…P2-T17) is complete on main.

Phase 3 is UI work. The engine's calculation and results do not change. The one contract change is an **optional** `connectors` field on boilers, chillers and coils. The engine parses that field and ignores it, as it already does for positions and colours. Section 22 gives the picture, sections 23–29 the design, section 30 the file layout and CI gate, section 31 risks and open questions, section 32 the tasks and section 33 traceability. Everything in Parts 1 and 2 still applies unless this part changes it.

---

## 22. What changes, in one picture

```
 Phase 2:  selection = ids (components, junctions, whole pipes) + activeSegment (highlight only)
           press on a segment → selection becomes that pipe; drag = dragSegment (one segment only)
           ports fixed: in = (x−2, y), out = (x+2, y); Inspector multi-select = count, colour, Delete

 Phase 3:  selection = ids  +  segments: SegmentRef[]            (section 25)
           one move rule for ids and segments together: moveSelected(doc, ids, segments, delta)
           ports from a per-component layout: portSpot(component, port) (section 24.2)
              └─ every Phase 2 user of portAnchor (G3 check, pipe tool, end follow, migration) follows it
           connector markers (triangles) on nodes, the placement ghost and the Inspector pictures (section 26)
           setConnectorLayout: switch roles or move spots, cutting end sections (section 27)
           Inspector: Connectors group; same-type multi-edit with "mixed" fields (section 28)

 UI ── v2 JSON (+ optional components[].connectors) ──► engine: parse, ignore connectors, unchanged solve
```

---

## 23. Phase 3 decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| F1 | The layout is an **optional field `connectors`** on boilers, chillers and coils: `{ "sides": <one of 6>, "switched"?: boolean }`. It is **omitted for the default layout**. `version` stays **2**. | Spec R12: v2 files must open unchanged. An omitted field leaves every Phase 2 file, every v1 migration result and every default-layout save byte-identical. A version 3 would need a v2→v3 migration and an engine version dispatch for no gain. |
| F2 | One `sides` enum (`left-right`, `top-bottom`, `top`, `right`, `bottom`, `left`), not separate arrangement and side fields. | Every value is a valid layout, so no invalid combination needs a rule. The arrangement is derived: two-sided values are "opposite", one-sided values are "same". |
| F3 | The **engine parses `connectors` and ignores it** (typed struct, `deny_unknown_fields` as everywhere else). | The engine rejects unknown fields (`deny_unknown_fields`). Without this, Calculate would return `schema_violation` for any drawing with a layout. A typed parse keeps engine and schema errors in step. |
| F4 | Port spots come from one table (24.2), read by `portAnchor`. Every one of the 12 spots is distinct. Corners are used only on the short sides. | One change point: G3, the pipe tool, end follow, migration and hit testing all go through `portAnchor` already. The short sides have only three grid points, so the same-side pair there has to use the two corners. |
| F5 | **Selection = whole objects (`selection: string[]`, unchanged meaning) + selected segments (`segments: SegmentRef[]`)**. `activeSegment` is removed. A pipe whose segment is selected is **not** a whole-pipe selection. | A whole selected pipe translates with its ends (Phase 2 rule 16.4). A selected segment moves only across its length (R10). Keeping them apart means neither can move a pipe twice. |
| F6 | **Combined move rule** (25.4): pipes with no selected segment keep the Phase 2 rule exactly; a pipe that translates (no fixed end) ignores its segments; every other pipe with selected segments uses one "segment level" pass, in which each segment shifts at most once. | No Phase 2 behaviour changes when no segment is selected, so every Phase 2 routing test still holds. The level pass gives a single consistent route: every point moves by 0 or by the delta on each axis, never by more. |
| F7 | **Across/along split**: a drag or arrow delta `d = (dx, dy)` moves objects by `d` and each selected segment by its across part only: `(0, dy)` for a horizontal segment, `(dx, 0)` for a vertical one. | Spec R10 wording, applied to drags and presses alike. |
| F8 | A refused move returns the **input doc** (R-VALID, PR #23 comment 7360143930), and the store shows **one** notice: `"That move would leave the drawing area."` (the Phase 2 segment-drag text), for nudges and drags of any selection. A move that changes nothing is not a refusal: no history entry and no notice. | Spec R10: "refused as a whole … with the existing notice". A notice on a press that legitimately moves nothing (Right on a horizontal segment) would be wrong. |
| F9 | Selected segment refs are **remapped** after a move (the moved segment is found in the new route) and **kept as they are** after any other edit, undo or redo only when their pipe's route is unchanged. Otherwise they are dropped. | P3-1: "the selection is unchanged afterwards". A ref whose route changed by some other means would silently point at a different segment. |
| F10 | Changing **sides** cuts the end section of every pipe end at a moved spot. **Switch in/out** swaps `in`↔`out` on the pipe ends attached to the component and moves nothing. | Spec R12. A switch keeps the spot, so the pipe end keeps its place but now names the other port. |
| F11 | Connector markers: a filled triangle (10 px base, 8 px long) centred on each port anchor, pointing into the box for `in` and out of it for `out`. Fill is the component's outline colour, stroke 1 px of the canvas background. It replaces the Phase 2 port dot and keeps its class and `data-port`. | Spec R11. The background-coloured edge keeps it readable on any swatch, pipe colour and theme. Keeping the class and attribute keeps existing selectors working. |
| F12 | Multi-edit (R13) reuses the single-object draft rule. A field whose values differ shows an empty draft with the placeholder "mixed". An empty draft in a field that is still mixed means "leave as is": it is neither committed nor invalid. A commit goes to every selected component through one store action with one coalesce key. | Fits the v1/Phase 2 draft and `invalidFields` rule and E17 coalescing with no new concept. Calculate is disabled exactly while a typed value is invalid. |
| F13 | No new dependency. | Spec constraint. Small pure TypeScript and inline SVG are enough. |

---

## 24. Contract: the `connectors` field (SPEC R12)

### 24.1 Schema (P3-T1)

In `schema/system-description.v2.schema.json`, a new `$defs/connectors`, referenced from the boiler, chiller and coil definitions only:

```json
"connectors": {
  "type": "object",
  "additionalProperties": false,
  "required": ["sides"],
  "properties": {
    "sides": { "enum": ["left-right", "top-bottom", "top", "right", "bottom", "left"] },
    "switched": { "type": "boolean" }
  }
}
```

- Absent `connectors` means the default layout: `left-right`, not switched (the Phase 2 layout).
- `"connectors": null` is a schema error (the "omitted is not null" rule). `connectors` on a junction or a pipe is a schema error (their definitions keep `additionalProperties: false`).
- **Canonical form, written by the UI:** `connectors` is omitted when the layout is the default. `switched` is written only when `true`. Key order inside: `sides`, `switched`. Component key order: `id, type, name, color, connectors, position, parameters` (16.15 updated). A hand-written file that spells out a default (for example `{"sides":"left-right","switched":false}`) is valid and loads as is. `layoutOf` reads it as the default, and the next layout edit of that component writes the canonical form.
- `version` stays 2. The result schema does not change. Health still reports `schema_version: 2`.
- The v1 schema and `migrateV1` do not change. A migrated v1 drawing has no `connectors`.

### 24.2 Port spots (the anchor table)

Component centre (x, y). The box spans x−2…x+2 and y−1…y+1 (4 × 2 cells, unchanged). "First" is the left or upper connector of the pair (R12). Without the switch, `in` = first and `out` = second. With `switched: true`, `in` = second and `out` = first.

| `sides` | first (offset, side) | second (offset, side) |
|---|---|---|
| `left-right` (default) | (−2, 0), left | (+2, 0), right |
| `top-bottom` | (0, −1), top | (0, +1), bottom |
| `top` | (−1, −1), top | (+1, −1), top |
| `bottom` | (−1, +1), bottom | (+1, +1), bottom |
| `left` | (−2, −1), left | (−2, +1), left |
| `right` | (+2, −1), right | (+2, +1), right |

- All 12 spots are distinct grid points on the box edge, and the two spots of a layout are always 2 cells apart. Vertical connectors sit on the long sides (R12, owner decision).
- The **side** of a spot is its outward normal: left (−1, 0), right (+1, 0), top (0, −1), bottom (0, +1). The side is what the markers (section 26) and the Inspector pictures use. A corner spot belongs to the short side named by `sides`.
- **Consequence:** because no spot is shared between layouts, every change of `sides` moves both connectors of that component (see Q-P3-1).

`ui/src/model/connectors.ts` (P3-T1, pure):

```ts
export const CONNECTOR_SIDES = ['left-right', 'top-bottom', 'top', 'right', 'bottom', 'left'] as const
export type ConnectorSides = (typeof CONNECTOR_SIDES)[number]
export type Side = 'left' | 'right' | 'top' | 'bottom'
export interface Layout { sides: ConnectorSides; switched: boolean }          // always complete
export const DEFAULT_LAYOUT: Layout                                           // left-right, false
export function layoutOf(c: Pick<Component, 'connectors'>): Layout
export function canonicalConnectors(l: Layout): Connectors | undefined        // undefined for the default
export function arrangementOf(sides: ConnectorSides): 'opposite' | 'same'
export function portSpot(c: Pick<Component, 'position' | 'connectors'>, port: PortName): { point: GridPoint; side: Side }
export function spotOffset(l: Layout, port: PortName): { dx: number; dy: number; side: Side }   // for pictures and ghosts
```

`geometry.portAnchor(c, port)` becomes `portSpot(c, port).point`. Its parameter type widens to `Pick<Component, 'position' | 'connectors'>`, and every existing caller passes a whole component. `anchorOf` and `checkDrawing` (G3) follow without edits.

`ui/src/model/schema.ts` gains `Connectors { sides: ConnectorSides; switched?: boolean }` and `connectors?: Connectors` on the three component interfaces, not on `Junction` or `Pipe`. `makeComponent` in `ops.ts` copies `connectors` (deep) in the new key order. This matters because `updateParameters`, `rename`, `setColor`, copy and paste all rebuild components through `makeComponent`, and today they would drop the field.

### 24.3 Engine (P3-T2)

`engine/src/model.rs`: `SourceComponent` and `CoilComponent` gain `connectors: Option<Connectors>` (same `de_present` handling as `color`: omitted is `None`, `null` is a `schema_violation`). `Connectors { sides: ConnectorSides, switched: Option<bool> }` uses `deny_unknown_fields`, and `ConnectorSides` is a serde enum with the six kebab-case strings. Nothing reads the field. No other engine or API file changes. The v1 model is untouched.

### 24.4 Fixtures (P3-T1)

New directory `schema/examples/v2/connectors/`, so the Phase 2 fixture sets stay unchanged. `engine/tests/contract.rs` asserts exactly 8 files each in `v2/valid` and `v2/invalid`, and many UI tests loop over those directories.

- `connectors/valid/ac5-layouts.json`: the AC5 system with the **same ids, parameters and pipe ends** as `v2/valid/ac5-parallel-coils.json`, with B1 `{"sides":"top-bottom","switched":true}`, C1 `{"sides":"top"}`, C2 `{"sides":"right","switched":true}` and C3 `{"sides":"left-right","switched":true}`. Positions and routes are redrawn by hand so that G1–G3 hold under 24.2. The engine returns `ok`, with a result byte-identical to `ac5-parallel-coils.json`'s.
- `connectors/valid/all-layouts.json`: 12 coils, one per `sides` × `switched` combination, each with one open-ended stub pipe per port (2 cells straight out along the spot's side, end `b` omitted). The engine returns `invalid` with exactly 24 `pipe_open_end` errors and nothing else.
- `connectors/geometry-invalid/default-anchor-with-layout.json`: schema-valid, but C1 has `{"sides":"top"}` while its pipes still start at the Phase 2 anchors. `parseDrawing` refuses it with a message naming the pipe. The engine ignores geometry, so it calculates as AC5.
- `connectors/invalid/` (schema failures; engine `schema_violation` with a JSON path): `bad-sides.json` (`"sides": "diagonal"`), `null-connectors.json`, `unknown-connectors-field.json` (`{"sides":"top","flip":true}`), `switched-string.json` (`"switched": "yes"`), `connectors-on-junction.json`, `connectors-on-pipe.json`.
- `docs/SCHEMA.md`: section 1.4 documents `connectors`, the canonical form and the 24.2 table, and section 1.3/1.7 says G3 uses the table. A new section 6.5 lists these fixtures with each file's expected engine status.

---

## 25. Selection with segments and the combined move rule (SPEC R10)

### 25.1 Selection model

| Store field | Holds | Set by |
|---|---|---|
| `selection: string[]` | whole objects: components, junctions, pipes (unchanged meaning) | node clicks, box selection, Issues panel, paste, add |
| `segments: SegmentRef[]` | selected pipe segments, unique by `(pipeId, index)`, in insertion order | segment clicks only |

- `selectedObjectIds(s)` = `selection` followed by the pipe ids of `segments` that are not already in it. Everything that acts on "objects" uses it: Delete (it deletes the whole pipe of a selected segment, R5), the Inspector (one id shows that object, so a single segment shows its pipe, as in Phase 2), the "N objects selected" count and the pipe selection halo.
- Copy and cut take components only (unchanged), and box selection is unchanged (spec "out of scope").
- **A segment is "selected" only when its ref is in `segments`.** A box-selected pipe does not make its segments selected. Pressing a segment of such a pipe behaves like pressing an unselected object (25.2), as in Phase 2 (Q-P3-4).

### 25.2 Pointer and keyboard input (select tool)

"Object" h is a component, a junction or a segment.

| Input on h | At press | Drag (≥ 4 px, 16.3) | Release without drag |
|---|---|---|---|
| plain, h selected | nothing | move the whole selection | select only h |
| plain, h not selected | select only h | move the whole selection (now h) | – |
| Ctrl/Cmd | add h | move the whole selection | h stays added |
| Shift | remove h; for a segment, also remove its pipe from `selection` | no move | – |
| empty canvas | – | box selection; non-additive replaces `selection` and clears `segments`; Ctrl/Cmd adds and keeps `segments` | clear both |

- "Select only h": for a node, `selection = [id]` and `segments = []`. For a segment, `selection = []` and `segments = [ref]`.
- **Which object h is (amended by Part 6, 63.5; PR #67).** A press inside a component's box makes h that component, even where a pipe segment crosses the box, so every row of the table then applies to the component, never to the segment (16.3). Ports, open-end grips and junctions keep their existing priority. A segment is h only where the press is outside every component box.
- Arrow keys act when `selection` or `segments` is non-empty: `moveSelection(±1, 0 | 0, ±1)`, always with `preventDefault` (16.12). Esc clears both lists. Delete acts on `selectedObjectIds`.
- During a drag the store holds `gesture: { kind: 'move', delta }`. The `segment` gesture kind is removed: a segment drag is a move of a selection that holds that segment. Release commits `moveSelection(delta)` once.

### 25.3 Across and along

A drag gives `d = (round(Δx), round(Δy))` from the press point (16.4). An arrow key gives a unit `d`. Selected components and junctions move by `d`. A selected segment k gets the vector `across(d, k)`: `(0, dy)` if it is horizontal and `(dx, 0)` if vertical. Its along part is ignored. Example: Right moves a vertical selected segment one step right and leaves a horizontal one where it is (if nothing else moves its pipe).

### 25.4 The combined move rule

`moveSelected(doc, ids, segments, d) → { doc, segments, refused }` in `model/routing.ts` (P3-T3). `moveObjects` and `dragSegment` stay as they are.

```
if d = (0,0): return { doc, segments, refused: false }
M = components and junctions in ids;  W = pipes in ids
K(P) = indexes of P's valid refs in segments (refs to unknown pipes or bad indexes are ignored)
move every object in M by d
for each pipe P with route p0…pn (n segments) and ends ea, eb ∈ {moving, fixed, open} (16.4 terms):
  (1) no fixed end, and a moving end or P ∈ W   → translate every point by d          (Phase 2, K ignored)
  (2) else if K(P) is empty                      → Phase 2 rule 16.4 unchanged (end follow or nothing)
  (3) else                                       → level pass (below)
gate with parseDrawing (R-VALID)  → refused: { doc: <input doc>, segments: <input segments>, refused: true }
otherwise remap segments (25.5)   → { doc: next, segments: remapped, refused: false }
```

**Level pass** for one pipe in case (3). In a normalized route the segments alternate between horizontal and vertical, so each segment is a "level" (a y for horizontal, an x for vertical), and each bend is where two levels meet.

1. Shift of segment k: `s_k = across(d, k)` if k ∈ K(P), or k = 0 and `ea` is moving, or k = n−1 and `eb` is moving. Otherwise `s_k = (0, 0)`. Each segment is shifted **at most once**: a selected first segment next to a moving end is not shifted twice.
2. Bend i (1 ≤ i ≤ n−1): `q_i = p_i + s_{i−1} + s_i`. One term is along x and the other along y, so q_i is where the two new levels meet.
3. End a: if `ea` is moving, `q_0 = p_0 + d` (the anchor moved with its object). If open, `q_0 = p_0 + s_0` (it moves with its segment, R5). If fixed, `q_0 = p_0`, and if `s_0 ≠ 0` the point `p_0 + s_0` is inserted after it (the jog, 16.5). End b is the mirror (the jog goes before `p_n`).
4. `normalizeRoute`: removes zero-length segments, merges collinear runs, and uses the detour if the route collapses to one point. `a` and `b` never change, so a move never connects anything (R5).

Properties (unit-tested in P3-T3):
- With `segments = []`, `moveSelected(doc, ids, [], d).doc` deep-equals `moveObjects(doc, ids, d)`.
- With `ids = []` and one ref, it deep-equals `dragSegment(doc, ref, t)`, where t is the across component of d.
- For every pipe in case (3), every output point equals an input point plus `(εx·dx, εy·dy)` with εx, εy ∈ {0, 1}. Nothing moves twice and nothing moves further than d.
- G1–G3 hold for every route.
- A single-segment pipe in case (3), with a moving end a, a fixed end b and its segment selected, becomes `[p0 + d, p1 + s0, p1]`. In case (2) it keeps the Phase 2 `defaultRoute` (16.4).

Worked example. Route (0,0)→(5,0)→(5,5)→(10,5), with a = moving component, b = fixed, segment 1 (the vertical one) selected, and d = (1, 1). Then s0 = (0,1) from the moving end, s1 = (1,0) because it is selected, and s2 = 0. The result is (1,1)→(6,1)→(6,5)→(10,5). Without the selected segment it is (1,1)→(5,1)→(5,5)→(10,5), the Phase 2 end follow.

### 25.5 Segment refs after an edit

- **After a move** (`moveSelected`): a ref on a pipe in case (1) or (2) keeps its index (translation and an untouched route do not renumber). For a pipe in case (3), the moved segment's new extent is `[q_k*, q_{k+1}*]`: its two shifted points before normalizing, where the shifted copy `p + s` stands in for a kept fixed end. The ref becomes the first segment of the new route with the same orientation, on the same level, that overlaps that extent by more than a point (the `movedSegmentIndex` rule of P2-T13). If the extent has zero length, or nothing matches (a double-back was removed), the ref is dropped. Duplicates are merged.
- **After any other document edit, undo, redo or load**: a ref is kept only if its pipe still exists with a route equal to the route before the edit (same reference or deep-equal). Otherwise it is dropped. Ids follow `pruneSelection` as before.
- During a drag, the highlight uses the remapped refs of the previewed move (`selectShownSegments`, 29), so the halo stays on the dragged segment.

### 25.6 Undo, refusal and no-ops

- One `moveSelection` call is one history entry (a nudge, or a drag release), whatever the selection holds.
- `refused: true` → no history entry, the doc reference is unchanged, and `notice = NOTICE_MOVE_REFUSED` ("That move would leave the drawing area.") is set once. This replaces the Phase 2 segment-only notice and the silent nudge refusal. Boundary tests: a move that ends exactly at ±1,000,000 is accepted, and one that ends at ±1,000,001 is refused.
- A move that changes nothing (only along parts, or only pipes whose ends are fixed) returns the same doc reference with `refused: false`: no history entry and no notice.

---

## 26. Connector markers (SPEC R11)

- `canvas/nodes/ConnectorMarkers.tsx` (P3-T5): an absolutely positioned SVG over the 80 × 40 node box, with `overflow: visible` and `pointer-events: none`, holding one `<polygon>` per port. For a spot with offset (dx, dy) the anchor in node-local px is `A = ((dx + 2)·20, (dy + 1)·20)`. With u the unit vector the triangle points along (`−normal` for `in`, `+normal` for `out`) and v perpendicular to it, the points are `A + 4u`, `A − 4u + 5v` and `A − 4u − 5v`: base 10 px, length 8 px, centred on the anchor.
- Each polygon keeps `className="port-dot in|out"`, `data-port` and `aria-label` (`in`/`out`), so Phase 2 selectors and tests still find two ports.
- Fill: `var(--component-color, <type outline variable>)`. Stroke: `var(--canvas-bg)` at 1 px. This works in both themes, for every swatch, and over a pipe of any colour.
- Used by `ComponentNode` (with the component's layout) and by the placement ghost (default layout). The Inspector pictures (P3-T8) draw the same polygons from `spotOffset` at their own scale.
- Markers come from the document, so they follow every layout change, move, undo and zoom level. React Flow scales the node layer.

---

## 27. Connector layout changes (SPEC R12)

### 27.1 The operation

`model/layout.ts` (P3-T4, pure):

```ts
export type LayoutChange =
  | { switched: boolean }
  | { arrangement: 'opposite' | 'same' }
  | { sides: ConnectorSides }
export function setConnectorLayout(doc, ids: readonly string[], change: LayoutChange)
  : { doc: SystemDescription; removed: number; refused: boolean }
export function layoutNotice(removed: number): string | null
```

1. **Targets**: the components among `ids`, deduplicated. Junctions, pipes and unknown ids are ignored.
2. **New layout per target** from its current `layoutOf(c)`:
   - `{ switched: v }` sets `switched = v`.
   - `{ sides: v }` sets `sides = v`.
   - `{ arrangement }`: if the arrangement is already that one, nothing changes. To `same`: `left-right` → `left`, `top-bottom` → `top`. To `opposite`: `left` or `right` → `left-right`, `top` or `bottom` → `top-bottom`. The mapping keeps the orientation (Q-P3-5).
   - A target whose layout does not change is untouched.
3. **Switch** (`switched` changed): the component gets the new layout, and every pipe end attached to it swaps `port` (`in` ↔ `out`). This includes a pipe with both ends on that component. Routes do not change, and G3 still holds because the spots swapped with the roles.
4. **Sides** changed: for each port p, it is *moved* when `spotOffset(old, p) ≠ spotOffset(new, p)`. With 24.2 that is always true for both ports. Every pipe end attached to (component, moved port) is marked for **cutting**.
5. **Cutting** a pipe with route p0…pn (n segments) and a set E of marked ends (1 or 2; ends of one pipe can be marked by two targets in one multi-edit):
   - if n ≤ |E|: the whole pipe is deleted. This covers single-segment pipes (spec), and a two-segment pipe with both ends on moved spots. That includes a pipe with both ends on the same component, which a hand-edited file can contain;
   - otherwise: if a ∈ E, drop `p0` and delete key `a`; if b ∈ E, drop `pn` and delete key `b`. The rest of the route is already normalized, and any remaining attached end still sits on its anchor (G3). The new open end shows as an error (16.8) until it is reconnected;
   - `removed` grows by `min(n, |E|)`, the number of segments removed. Junctions left with fewer pipes are kept; the engine reports them.
6. Components are written in canonical form (24.1) with key order kept. The doc goes through the R-VALID gate (`parseDrawing` after a JSON round trip): `refused` returns the input doc and `removed = 0`. No reachable refusal is known (a cut never leaves the drawing area), so the gate needs no refusal test.
7. `layoutNotice(n)`: `null` for 0, `"Connector layout changed: 1 pipe section removed."` for 1, and `"Connector layout changed: N pipe sections removed."` for more. `NOTICE_LAYOUT_REFUSED = "That change would make the drawing invalid."` is exported for the refusal case.

### 27.2 Store and Inspector

- The store action `setConnectorLayout(ids, change)` is **one undo step**, covering the layout and every cut. It sets `notice = layoutNotice(removed)` when that is not null. A refusal shows `NOTICE_LAYOUT_REFUSED`.
- The Inspector **Connectors** group (P3-T8), for a component, or for several of one type (P3-T9), labelled "Connectors":
  1. a checkbox **"Switch in/out"**. With several components that differ it is `indeterminate`, and a click sets all of them to checked;
  2. **Arrangement**: a radiogroup of two picture buttons, "Opposite sides" and "Same side";
  3. **Sides**: a radiogroup of picture buttons for the current arrangement: "Horizontal" (`left-right`) and "Vertical" (`top-bottom`), or "Top", "Right", "Bottom" and "Left".
- Each picture (about 48 × 28 px) shows the box and both markers of the layout it would produce, using the current `switched`, so the pictures update with the switch. In a mixed selection where `switched` differs, the pictures show neutral dots.
- `aria-checked` marks the current choice. In a mixed selection none is checked, and the Sides row shows only when the arrangement is shared.
- Every click is one `setConnectorLayout` call.

---

## 28. Multi-edit (SPEC R13)

- **When**: `selectedObjectIds` has two or more ids, all of them components of one type. Then the Inspector shows a `SameTypeView`:
  - the title "3 coils selected" (or boilers, chillers);
  - the parameter fields of that type;
  - the Connectors group;
  - the colour row and Delete, as now.

  Name and id are not shown. Any other selection of two or more ids keeps the Phase 2 view: count, colour and Delete.
- **Shared value**: for each field, `shared = v` when every selected component has the value v, otherwise **mixed**.
- **Numeric fields** (`MultiNumberField`):
  - the draft starts as `String(shared)`, or as `''` with the placeholder "mixed" when the field is mixed;
  - `onChange(text)`:
    - if the stored values are still mixed and `text.trim() === ''`, the draft means "leave as is": no commit, and the field's `invalidFields` entry is cleared;
    - otherwise `validateField` (unchanged rules) decides. A valid value is committed with `updateParametersMany(ids, {field: v}, key)` when any component differs from v. An invalid value shows the message, is **not** committed, and is registered in `invalidFields`, which keeps Calculate disabled (v1 draft rule);
  - after the first commit the values are equal, so the field is no longer mixed and the single-object rule applies, including "empty is invalid".
- **Keys**:
  - coalesce key `"<ids joined by ,>.<field>"`, giving one undo step per field edit session (E17), ended by blur;
  - `invalidFields` key `fieldKey("multi:" + ids.join(","), field)`, dropped on unmount like the single-object field;
  - the view is keyed on `ids.join(",") + revision`, so drafts re-sync after undo, redo and load.
- **Mode** (coils): a `<select>` that shows a disabled "mixed" option while the values differ. Choosing a mode commits it to all, as one undo step.
- **Model**: `updateParametersMany(doc, ids, patch)` in `ops.ts` (P3-T4) updates every component in `ids` whose type has every key of `patch`, rebuilding through `makeComponent`. It returns the same reference when nothing changes, and goes through the R-VALID gate. The store wraps it as one history entry with the given coalesce key.

---

## 29. Store API changes (Phase 3; P3-T6 is the only task that edits `store.ts`)

Section 16.2 still holds, with these changes:

```ts
// removed: activeSegment; Gesture kind 'segment'
type Gesture =
  | { kind: 'move'; delta: GridPoint }                  // moves ids AND segments (25.4)
  | { kind: 'box'; from: …; to: …; additive: boolean }

interface EditorStore {
  selection: string[]          // whole objects (unchanged)
  segments: SegmentRef[]       // NEW (25.1)

  moveSelection(delta: GridPoint): void      // now moveSelected(doc, selection, segments, delta); remaps segments;
                                             // refused → NOTICE_MOVE_REFUSED once, no history entry
  dragSegment(ref, offset): void             // kept unchanged; the canvas no longer calls it
  deleteSelection(): void                    // deletes selectedObjectIds (pipes of selected segments included)
  setConnectorLayout(ids: string[], change: LayoutChange): void                         // NEW, one undo step + notice
  updateParametersMany(ids: string[], patch: ParameterPatch, coalesceKey?: string): void // NEW, one undo step

  select(id: string | null): void            // plain click on a node: selection = [id] or [], segments = []
  selectSegment(ref: SegmentRef): void       // NEW: plain click on a segment: selection = [], segments = [ref]
  addSegment(ref: SegmentRef): void          // NEW: Ctrl/Cmd
  removeSegment(ref: SegmentRef): void       // NEW: Shift; also removes ref.pipeId from selection
  setSelection(ids: string[], segments?: SegmentRef[]): void   // replaces both; segments default []
  selectAdd(ids), selectRemove(id)           // unchanged; leave segments alone
}
export const NOTICE_MOVE_REFUSED = 'That move would leave the drawing area.'
export function selectedObjectIds(s): string[]                 // memoized
export function selectShownDoc(s): SystemDescription           // move gesture → moveSelected(…).doc
export function selectShownSegments(s): SegmentRef[]           // move gesture → moveSelected(…).segments
```

Every document action keeps segment refs by rule F9 / 25.5. `moveSelection` sets the remapped refs itself.

---

## 30. File layout, CI gate and dependencies (Phase 3)

```
schema/system-description.v2.schema.json, schema/examples/v2/connectors/**, docs/SCHEMA.md       (P3-T1)
ui/src/model/schema.ts  connectors.ts (NEW)  geometry.ts (portAnchor only)  ops.ts (makeComponent) (P3-T1)
engine/src/model.rs, engine/tests/connectors.rs (NEW)                                             (P3-T2)
ui/src/model/routing.ts (moveSelected)  selection.ts (segment helpers)                            (P3-T3)
ui/src/model/layout.ts (NEW)  ops.ts (updateParametersMany)                                       (P3-T4)
ui/src/canvas/nodes/ComponentNode.tsx  nodes/ConnectorMarkers.tsx (NEW)  place/GhostLayer.tsx  canvas.css   (P3-T5)
ui/src/store.ts  canvas/PipeLayer.tsx  canvas/keyboard.ts  inspector/Inspector.tsx (Inspector() only)
   + minimal adaptations in canvas/gestures.ts and canvas/select/segmentGestures.ts                (P3-T6)
ui/src/canvas/gestures.ts  canvas/select/**                                                       (P3-T7)
ui/src/inspector/** (ConnectorsGroup.tsx, ConnectorPicture.tsx NEW)                              (P3-T8)
ui/src/inspector/** (SameTypeView.tsx NEW)                                                        (P3-T9)
docs/OWNER_GUIDE.md, README.md                                                                    (P3-T10)
```

- **CI gate (owner, Phase 3):** a code task is mergeable only with green **`ci`** and **`portability (windows)`** on the PR's **exact head**. `portability (macos)` is ignored. Workflows are unchanged (section 18): `pull_request` + `workflow_dispatch`, `paths-ignore` for Markdown and `docs/**`, and concurrency cancel. Docs-only PRs (this plan, P3-T10) get no checks; their check is the tester's walkthrough. Minutes are free on this public repo, but tasks stay small.
- **Dependencies:** none new (F13). Playwright stays out of the repo (Q-P2-1). Real-browser checks are tester steps, with scripts committed under `docs/tasks/<card>/`.
- **Tests:** new behaviour gets **new** test files where possible, so parallel tasks do not collide in shared test files. A task may edit an existing test only when its own change forces it, and must list each such edit and the reason in the PR.

---

## 31. Risks and open questions (Phase 3)

Open questions. Each has a default that this plan implements unless the owner says otherwise:

| # | Question | Default |
|---|---|---|
| Q-P3-1 | With the 24.2 spots, every change of `sides` moves **both** connectors, so both attached end sections are cut. Should some layouts share a spot (for example `left` using (x−2, y) for one connector) so that one pipe survives some changes? | No. The spots stay symmetric and corner-free on the long sides. Switch in/out never cuts, and the change is one undo step. |
| Q-P3-2 | A drawing saved with a non-default layout cannot be opened by a Phase 2 build (its schema rejects `connectors`). | Accepted. Default-layout drawings are byte-identical to Phase 2 and open in both builds. `release/v1` is unaffected (it reads only v1). |
| Q-P3-3 | Drawing from a top or bottom connector: the pipe tool's L preview still goes horizontal first (16.6), so its first leg can run along the box edge until the user clicks a bend. Should the first leg leave perpendicular to the connector's side? | Not in Phase 3 (`pipeTool.ts` is unchanged). It is a small follow-up if the owner wants it. |
| Q-P3-4 | A box-selected pipe is a whole object, not a set of selected segments. Pressing one of its segments selects only that segment (Phase 2 behaviour) instead of moving the whole selection. | As designed (F5, 25.1). Box selection is unchanged by spec. To move a box selection, press one of its components or junctions. |
| Q-P3-5 | Which side an arrangement change picks: to same side, `left-right` → `left` and `top-bottom` → `top`; to opposite sides, left/right → `left-right` and top/bottom → `top-bottom`. | As designed (27.1). The user then picks the side. Both steps are undoable. |

Risks:
- **P3-T1 waits for owner approval**, and P3-T2, T4, T5 and T6 depend on it. Mitigation: P3-T3 (the move model) does not depend on it and runs in wave 1. P3-T1 is kept to contract plus anchor geometry.
- **The store switch-over (P3-T6) touches several consumers.** Mitigation: all logic is in P3-T3 and P3-T4 with unit tests. P3-T6's acceptance is "Phase 2 behaviour unchanged except the listed changes". `hotspot: ui/src/store.ts`: later tasks flag it rather than edit it.
- **Segment ref remapping edge cases** (merges, double-backs). Mitigation: a deterministic rule (25.5) plus a randomized test. In the rare unmatched case the ref is dropped, never pointed at the wrong segment.
- **Corner connectors** on `left`/`right` layouts sit on box corners. A pipe may leave a corner along the box edge, which is allowed and visible. The markers point sideways, which makes the side clear.
- **Fixture loops**: many existing tests iterate `v2/valid` and `v2/invalid`, and `contract.rs` counts them. Mitigation: all new fixtures live in `v2/connectors/`.

---

## 32. Phase 3 task list

Legend:
- **[OWNER APPROVAL BEFORE MERGE]** is marked only on P3-T1. It fixes the saved file format (a new optional field and the anchor table that G3 checks). Once drawings are saved with it, changing it needs a migration.
- P3-T2 implements that approved contract in the engine parser, with no change to calculation, so it needs no separate approval.
- "Files" lists the only files a task may create or edit. A task that needs another file flags it on its card. Each task's own tester evidence goes under `docs/tasks/<card>/` (accepted convention).
- Every code task must be green on `ci` and `portability (windows)` on its exact head (section 30).
- At most **two tasks run at once**. Tasks in the same wave have disjoint Files lists, so any two of them may run together.

### Waves

| Wave | Tasks | Depends on | Parallel-safe because |
|---|---|---|---|
| 1 | P3-T1 ∥ P3-T3 | – | contract/geometry files vs `routing.ts`/`selection.ts` |
| 2 | P3-T2 ∥ P3-T4 | T1 | `engine/**` vs `ui/src/model/layout.ts`/`ops.ts` |
| 3 | P3-T5 ∥ P3-T6 | T5: T1. T6: T3, T4 | `canvas/nodes/**`, `GhostLayer.tsx`, `canvas.css` vs store, `PipeLayer.tsx`, `keyboard.ts`, `Inspector.tsx`, `segmentGestures.ts`, `gestures.ts` |
| 4 | P3-T7 ∥ P3-T8 | T7: T6. T8: T6, T5, T2 | `canvas/gestures.ts`, `canvas/select/**` vs `inspector/**` |
| 5 | P3-T9 | T8 | `inspector/**` (after T8) |
| 6 | P3-T10 | all | docs |

---

### P3-T1: Contract: `connectors` field and port geometry  **[OWNER APPROVAL BEFORE MERGE]**
- **Depends on:** none
- **Build:** section 24.1, 24.2 and 24.4:
  - the schema `$defs/connectors` on boiler, chiller and coil;
  - the fixtures in `schema/examples/v2/connectors/`;
  - `docs/SCHEMA.md` (1.4 field, canonical form and anchor table; G3 wording; new 6.5);
  - `schema.ts` types;
  - `model/connectors.ts`;
  - `geometry.portAnchor` delegating to `portSpot`;
  - `makeComponent` copying `connectors` in the new key order (and the key-order comment at the top of `ops.ts`).
- **Files:** `schema/system-description.v2.schema.json`, `schema/examples/v2/connectors/**`, `docs/SCHEMA.md`, `ui/src/model/schema.ts`, `ui/src/model/connectors.ts`, `ui/src/model/geometry.ts` (`portAnchor` and its doc comment only), `ui/src/model/ops.ts` (`makeComponent` and the header comment only), new tests `ui/src/model/connectors.test.ts` and `ui/src/model/connectors.contract.test.ts`.
- **Acceptance criteria:**
  1. ajv (2020) accepts every file in `connectors/valid` and `connectors/geometry-invalid` and rejects every file in `connectors/invalid`. Every Phase 2 fixture (`v2/valid`, `engine-invalid`, `invalid`, `results`) gives exactly the same ajv verdict as on main, and the existing suites pass **unedited**.
  2. `CONNECTOR_SIDES` equals the schema enum (test).
  3. `portSpot` returns exactly the 24.2 point and side for all 12 layouts × 2 ports (table test). A component without `connectors` gives (x−2, y) for `in` and (x+2, y) for `out`. All 12 spots of one centre are distinct, on the box edge, and integer.
  4. `parseDrawing` accepts both `connectors/valid` files unchanged (deep-equal, and `JSON.stringify` equal to the file's compact form). It refuses `default-anchor-with-layout.json` with a message naming the pipe and the expected point. Every `v2/valid` fixture still parses to a doc with no `connectors` key (P3-6, "Phase 2 drawing opens unchanged"). `migrateV1` results are unchanged (existing tests).
  5. Layout follows into existing users with no edits to them (new test file):
     - `pipeTool.classify` finds a port at a non-default spot and refuses a non-port box point;
     - a pipe tool click sequence ending on a `top` port commits a route ending at that spot;
     - `moveObjects` keeps a pipe attached to a `right`-layout corner port (end follow);
     - `crossings` is unaffected.
  6. `makeComponent` keeps `connectors`. `rename`, `updateParameters`, `setColor`, copy and paste of a component with a layout keep it (deep-equal), and the key order is `id, type, name, color, connectors, position, parameters`.
  7. `npm run lint && npm run typecheck && npm test && npm run build` pass. The app behaves exactly as main (tester smoke check: Phase 2 drawing, Calculate).
- **Tests required:** `connectors.test.ts` (table, defaults, canonical form, `layoutOf`, `arrangementOf`), `connectors.contract.test.ts` (fixtures × ajv × `parseDrawing`, code list equality, criteria 4–6).

### P3-T2: Engine: accept and ignore `connectors`
- **Depends on:** P3-T1
- **Build:** section 24.3.
- **Files:** `engine/src/model.rs`, `engine/tests/connectors.rs` (new).
- **Acceptance criteria:**
  1. Every `connectors/valid` and `connectors/geometry-invalid` file passes the v2 schema (Rust `jsonschema`) and parses. Every `connectors/invalid` file fails the schema and gives `schema_violation` with a JSON path that names the offending field.
  2. `calculate_json(ac5-layouts)` serialized (`serde_json::to_vec`) is byte-identical to `calculate_json(ac5-parallel-coils)` (P3-6, results do not depend on the layout).
  3. **Layout invariance:** for every `v2/valid` fixture and each of the 12 layouts, adding that `connectors` to every component gives a byte-identical serialized result.
  4. `all-layouts.json` gives `status: "invalid"` with exactly 24 `pipe_open_end` errors and nothing else.
  5. No other engine or API file changes. Every existing engine and API test passes unedited. `cargo fmt --check` and `cargo clippy -D warnings` are clean.
- **Tests required:** `engine/tests/connectors.rs` (criteria 1–4).

### P3-T3: UI model: selected segments and the combined move rule
- **Depends on:** none (parallel with P3-T1)
- **Build:**
  - section 25.4 `moveSelected` and the 25.5 remapping in `routing.ts`;
  - segment selection helpers in `selection.ts`: `sameSegment`, `addSegments`, `removeSegment`, `keepSegments(segments, prevDoc, nextDoc)` (rule 25.5 for non-move edits) and `selectedObjectIds(selection, segments)`.

  Existing exports keep their behaviour.
- **Files:** `ui/src/model/routing.ts`, `ui/src/model/selection.ts`, new tests `ui/src/model/routing.selected.test.ts`, `ui/src/model/selection.segments.test.ts`.
- **Acceptance criteria:**
  1. **Equivalence** (randomized, fixed seed, at least 2,000 cases over every `v2/valid` fixture plus generated docs):
     - `moveSelected(doc, ids, [], d).doc` deep-equals `moveObjects(doc, ids, d)`;
     - `moveSelected(doc, [], [ref], d).doc` deep-equals `dragSegment(doc, ref, across component)`.
  2. **Across/along (P3-2 logic):** Right/Left move selected vertical segments by ±1 in x and leave selected horizontal ones unchanged; Up/Down do the converse. A press that moves nothing returns the same doc reference with `refused: false`.
  3. **Combined rule (P3-1/P3-2 logic)**, hand-built cases, each asserting the exact route:
     - a segment on a pipe whose two ends both move (translated once);
     - a moving end with its first segment selected (shifted once, not twice);
     - the 25.4 worked example;
     - a fixed end with its end segment selected (jog);
     - an open end with its end segment selected;
     - two segments of one pipe, adjacent and not adjacent;
     - segments on two different pipes together with a component and a junction;
     - the single-segment case `[p0+d, p1+s0, p1]`;
     - a pipe in `ids` with segments and no fixed end (translated);
     - two selected junctions carrying the section between them (unchanged).
  4. **Invariants** (randomized, at least 1,000 random selections of ids and segments, deltas −5…5 on both axes):
     - `parseDrawing` accepts every result;
     - pipe ends `a`/`b` never change;
     - for case-(3) pipes, every output point is an input point plus (εx·dx, εy·dy) with εx, εy ∈ {0, 1}.
  5. **Remap:** every returned ref is unique and points at a segment with the moved segment's orientation and new level that overlaps its new extent. A segment that collapses is dropped. A jog at a fixed end moves the ref to the shifted segment.
  6. **R-VALID:** a move whose result reaches ±1,000,001 returns the input doc reference and the input segments, with `refused: true`. The control that reaches exactly ±1,000,000 is accepted.
  7. Selection helpers: add is idempotent and keeps order; Shift-remove semantics (25.2) as pure functions; `keepSegments` drops refs on changed or deleted pipes and keeps refs on untouched pipes; `selectedObjectIds` orders and deduplicates.
- **Tests required:** as above. Existing `routing*.test.ts` and `selection.test.ts` pass unedited.

### P3-T4: UI model: layout change and multi-component parameters
- **Depends on:** P3-T1
- **Build:** section 27.1 (`model/layout.ts`), and `updateParametersMany` in `ops.ts` (section 28).
- **Files:** `ui/src/model/layout.ts`, `ui/src/model/ops.ts` (`updateParametersMany` only), new tests `ui/src/model/layout.test.ts`, `ui/src/model/ops.many.test.ts`, `ui/src/storage/persistence.layouts.test.tsx`.
- **Acceptance criteria:**
  1. **Switch (P3-5 logic):** pipe ends on the component swap `in`↔`out`, and routes and every other object are unchanged. A pipe with both ends on the component swaps both. `parseDrawing` accepts the result. Switching twice returns a deep-equal doc.
  2. **Sides (P3-5 logic)**, for every ordered pair of different `sides` values, with `switched` false and true:
     - each attached pipe of 1, 2 and 3 segments at `in` and at `out` loses exactly its end section;
     - the remaining end becomes open (key deleted);
     - a 1-segment pipe is deleted;
     - pipes on other components are untouched;
     - `removed` is the number of segments removed.
  3. **Edge cases:**
     - a self-pipe (both ends on one component) with 1, 2 and 3 segments;
     - two pipes on one port;
     - a pipe whose two ends are on two components changed in one multi-target call;
     - junctions left with fewer pipes are kept.
  4. **Arrangement mapping** exactly as 27.1. A target already in the requested arrangement is unchanged. A call that changes nothing returns the same doc reference with `removed = 0`.
  5. **Canonical form:** the default layout removes the `connectors` key; `switched` is written only when true; component key order is kept.
  6. `layoutNotice` texts exactly as 27.1.
  7. `updateParametersMany`: every matching component is updated and the others are untouched; nothing to change returns the same reference; the result passes `parseDrawing`.
  8. **P3-6 persistence:** a doc built with all 12 layouts (from `all-layouts.json`, and again through `setConnectorLayout` calls) survives Save to file → Open file (fileio) and autosave → reload with `JSON.stringify` equality. Copy and paste keep the layout.
- **Tests required:** as above.

### P3-T5: Canvas: connector markers
- **Depends on:** P3-T1
- **Build:** section 26. `ConnectorMarkers.tsx`, used in `ComponentNode` and in `GhostLayer` (the default layout, for components only). The theme CSS replaces the Phase 2 `.port-dot` circle rules.
- **Files:** `ui/src/canvas/nodes/ComponentNode.tsx`, `ui/src/canvas/nodes/ConnectorMarkers.tsx` (new), `ui/src/canvas/place/GhostLayer.tsx`, `ui/src/canvas/canvas.css`, new test `ui/src/canvas/nodes/markers.test.tsx`.
- **Acceptance criteria:**
  - **P3-3:**
    - for each of the 12 layouts, a rendered component has exactly two markers with `data-port` `in`/`out`, at the 24.2 spots, and their polygon points match section 26 exactly: `in` points into the box, `out` points out;
    - the placement ghost shows the default-layout markers;
    - existing tests that count `.port-dot` still pass unedited.
  - **Tester, real browser:**
    - all 12 layouts (fixture `all-layouts.json` via Open file) in light and dark themes, at zoom 0.5, 1 and 2;
    - the same with a coloured component (at least three swatches) and with a pipe attached;
    - the placement ghost;
    - screenshots committed under `docs/tasks/<card>/`.
- **Tests required:** `markers.test.tsx` (geometry per layout, ghost, colour variable applied).

### P3-T6: Store switch-over: segments in the selection
- **Depends on:** P3-T3, P3-T4
- **Build:** section 29.
  - **Store:** the `segments` field; remove `activeSegment` and the `segment` gesture; `moveSelection` through `moveSelected` with remap and `NOTICE_MOVE_REFUSED`; `setConnectorLayout` and `updateParametersMany` actions; the selection actions; `selectedObjectIds`, `selectShownDoc` and `selectShownSegments`; segment keeping (25.5) in `applyDoc` and on undo, redo and load.
  - **Consumers**, minimal:
    - `PipeLayer.tsx`: a thick halo on every selected segment, using `selectShownSegments` during a move; a pipe halo for `selectedObjectIds`;
    - `keyboard.ts`: arrows act when `selection` or `segments` is non-empty, and Esc clears both;
    - `segmentGestures.ts`: plain press → `selectSegment` and a `move` gesture on drag, committed with `moveSelection`; Ctrl → `addSegment`; Shift → `removeSegment`;
    - `gestures.ts` `defaultClick`: the same rules;
    - `Inspector()` (top-level function only): reads `selectedObjectIds`.
- **Files:** `ui/src/store.ts`, `ui/src/store.test.ts`, `ui/src/canvas/PipeLayer.tsx`, `ui/src/canvas/keyboard.ts`, `ui/src/canvas/select/segmentGestures.ts`, `ui/src/canvas/gestures.ts` (`defaultClick` only), `ui/src/inspector/Inspector.tsx` (`Inspector()` only), new test `ui/src/store.segments.test.ts`, and existing tests that reference `activeSegment` or the `segment` gesture (`canvas/canvas.test.tsx`, `canvas/select/segmentGestures*.test.tsx`), ported with each change listed in the PR.
- **Acceptance criteria:**
  1. **Store tests:**
     - segment select, add and remove (25.2 Shift rule);
     - `setSelection` clears segments unless given;
     - `deleteSelection` removes the pipes of selected segments;
     - `moveSelection` with segments is one history entry with remapped `segments`;
     - a refused move: no history entry, same doc, `notice === NOTICE_MOVE_REFUSED` exactly once, also for a components-only nudge at the boundary;
     - a no-op move (Right with only a horizontal segment selected): no history entry, no notice;
     - undo and redo keep refs only on unchanged routes;
     - `setConnectorLayout`: one history entry, the notice text, and undo restores everything, including cut pipes (P3-5 undo);
     - `updateParametersMany`: one entry per coalesce key;
     - every document action still clears `result`.
  2. **Nudging selected segments works** (P3-2 core, jsdom test on the real `Canvas`): arrow presses with two segments on different pipes plus a junction selected move each by its across part, and each press is one undo step.
  3. A single selected segment shows its pipe in the Inspector. Two segments of different pipes show "2 objects selected".
  4. **Phase 2 behaviour is otherwise unchanged.** The PR lists the interim gaps, which P3-T7 closes: a plain press on an already selected segment still narrows the selection to it; additive box selection drops `segments`.
  5. The tester confirms in a real browser: segment click and drag (single segment, as in Phase 2), Ctrl+click two segments and nudge them, Delete on a segment removes its pipe, and undo.
- **Tests required:** `store.segments.test.ts`, plus the ported tests.

### P3-T7: Canvas: pressing and dragging a mixed selection (R10)
- **Depends on:** P3-T6
- **Build:** the 25.2 table in full, for nodes and segments together:
  - a plain press on a selected object (component, junction or segment) does not narrow the selection, a drag moves the whole selection, and a release without movement selects only that object;
  - Ctrl+press then drag moves the whole selection;
  - Shift never drags;
  - additive box selection keeps `segments`.

  Node and segment presses may share one press module. `selectGestures.ts` and `segmentGestures.ts` may be merged, keeping the `isCancelled` pattern (Esc or undo during a drag cancels it).
- **Files:** `ui/src/canvas/gestures.ts`, `ui/src/canvas/select/**` (including their existing tests where expectations change, listed in the PR), new test `ui/src/canvas/select/mixedSelection.test.tsx`.
- **Acceptance criteria:**
  - **P3-1** (jsdom pointer-event tests and tester in a real browser):
    - two or more segments selected, on one pipe and on different pipes, with and without components and junctions;
    - pressing any selected object and dragging moves the whole selection, and the selection (ids and segments, by object) is the same afterwards;
    - a click without movement selects only the clicked object;
    - one drag is one undo step, and undo restores the drawing exactly (JSON view equal).
  - **P3-2 (browser):**
    - arrow keys move selected segments one step across their length together with selected components and junctions;
    - presses along a segment leave it in place;
    - routes stay connected, horizontal and vertical;
    - each press is one undo step;
    - a move past ±1,000,000 shows the notice once and changes nothing.
  - Esc during a drag cancels it, and nothing is committed (existing behaviour kept).
- **Tests required:** `mixedSelection.test.tsx` (criteria above via pointer events on the real `Canvas`).

### P3-T8: Inspector: Connectors group
- **Depends on:** P3-T6, P3-T5 (markers visible for the tester), P3-T2 (Calculate with layouts)
- **Build:** section 27.2:
  - `ConnectorsGroup({ ids })`, which derives shared or mixed values itself so that P3-T9 can reuse it unchanged, and `ConnectorPicture` (an SVG built from `spotOffset`);
  - the group shown in the single-component Details view of boilers, chillers and coils, not junctions or pipes.
- **Files:** `ui/src/inspector/Inspector.tsx`, `ui/src/inspector/ConnectorsGroup.tsx` (new), `ui/src/inspector/ConnectorPicture.tsx` (new), `ui/src/inspector/inspector.css`, new test `ui/src/inspector/connectors.test.tsx`.
- **Acceptance criteria:**
  - **P3-4:**
    - the group shows "Switch in/out", the two arrangement pictures, and two or four side pictures to match;
    - the current choice is `aria-checked`;
    - the pictures show the `in`/`out` markers of the layout they would produce, and update when the switch changes;
    - every combination puts the connectors on the documented grid points (canvas check by the tester; unit test of the picture geometry).
  - **P3-5 (browser and jsdom):**
    - Switch keeps every pipe attached at the same spot, and the Inspector's pipe ends now read the other port;
    - changing arrangement or side removes only the end sections at the moved connectors, leaves open ends shown as errors, and shows the notice with the count;
    - one undo restores everything.
  - Mixed rendering (unit test only, used by P3-T9): an indeterminate checkbox; no picture checked; the Sides row hidden when the arrangement is mixed.
  - **P3-6 (tester):**
    - draw AC5 with at least three non-default layouts;
    - Calculate gives the same results as the default-layout AC5;
    - Save to file and Open file, and reload from browser storage, give equal JSON;
    - copy and paste keep the layout.
- **Tests required:** `connectors.test.tsx` (controls, single and mixed, one undo step, notice).

### P3-T9: Inspector: multi-edit of one component type (R13)
- **Depends on:** P3-T8
- **Build:** section 28. `SameTypeView` with `MultiNumberField`, the mode select, `ConnectorsGroup ids={…}`, the colour row and Delete. The Phase 2 count view is kept for every other multi-selection.
- **Files:** `ui/src/inspector/**` (`SameTypeView.tsx` new, `Inspector.tsx`, `validation.ts` only if a helper is needed, `inspector.css`), new test `ui/src/inspector/multiEdit.test.tsx`.
- **Acceptance criteria:**
  - **P3-7:**
    - with several coils (and separately boilers and chillers) selected, every field and the Connectors group show the shared value, or "mixed" (empty) where they differ;
    - one committed edit changes all of them in one undo step, and unedited fields keep each component's own value;
    - an invalid value is refused as for one component: a message, nothing committed, Calculate disabled until it is fixed or the selection changes;
    - an untouched mixed field is not invalid;
    - undo re-syncs the drafts;
    - with mixed types, or with junctions, pipes or segments in the selection, only the count, colour and Delete are shown;
    - name and id are not editable in the multi view.
  - The tester checks all of this in a real browser, including the JSON view after one undo.
- **Tests required:** `multiEdit.test.tsx` (shared and mixed display, commit-to-all with one history entry, coalescing per field, invalid draft and `invalidFields`, the mixed-empty rule, mode select, view selection rules).

### P3-T10: Owner guide and traceability (docs only)
- **Depends on:** all above
- **Build:** a Phase 3 section in `docs/OWNER_GUIDE.md`:
  - selecting, nudging and dragging segments together with components;
  - the Connectors group with the 12 layouts (a picture or table of the spots from 24.2);
  - what happens to pipes on Switch and on a side change;
  - multi-edit and "mixed";
  - Phase 3 limitations (Q-P3-1…5 defaults; a Phase 2 build cannot open a drawing that uses layouts).

  Also a P3-1…P3-8 traceability table (criterion → tests and tester steps) and a README touch-up if any command changed.
- **Files:** `docs/OWNER_GUIDE.md`, `README.md`.
- **Acceptance criteria:** the tester follows the new section on a fresh clone and reproduces each step, and the traceability table covers P3-1…P3-8.
- **Tests required:** none automated (docs).

---

## 33. Traceability: Phase 3 criteria → tasks

| SPEC | Automated (tasks) | Real-browser tester check |
|---|---|---|
| P3-1 drag a mixed selection | P3-T3 (move rule), P3-T6 (store), P3-T7 (gestures) | P3-T7 (P3-T6 for the single-segment and Ctrl cases) |
| P3-2 nudge segments, across/along, undo | P3-T3, P3-T6 | P3-T6, P3-T7 |
| P3-3 triangles, all layouts, themes, preview | P3-T1 (spots), P3-T5 | P3-T5 |
| P3-4 Connectors group and pictures | P3-T1 (table), P3-T8 | P3-T8 |
| P3-5 switch vs side change, cuts, notice, one undo | P3-T4 (op), P3-T6 (store), P3-T8 | P3-T8 |
| P3-6 save/load, copy/paste, Phase 2 files, results unchanged | P3-T1, P3-T2 (layout invariance), P3-T4 (persistence) | P3-T8 |
| P3-7 multi-edit and mixed | P3-T4 (`updateParametersMany`), P3-T6, P3-T9 | P3-T9 |
| P3-8 tests, CI, guide | all; section 30 gate | P3-T10 |

---

# Part 4: Phase 3.1, result text size and visibility

Source: SPEC.md section "Phase 3.1: result text size and visibility" (R14, P3.1-1…P3.1-3), approved by the owner in PR #51. Phase 3 (P3-T1…P3-T10) is complete on main.

Phase 3.1 is UI work only. The engine, the contract (`docs/SCHEMA.md`, the v2 schema) and the drawing data do not change. Section 34 gives the picture, section 35 the decisions, sections 36–37 the design, section 38 the files and CI gate, section 39 the risks, open questions and Part 3 errata, section 40 the tasks and section 41 traceability. Everything in Parts 1–3 still applies unless this part changes it.

---

## 34. What changes, in one picture

```
 Phase 3:   result card (.node-result, .junction-result): HTML in the node, font-size 10px  ─┐ flow px: React Flow's
            pipe label (.pipe-label): SVG <text> in PipeLayer, font-size 10px, centre 12 px ─┘ viewport scale(zoom) applies
            → on screen: 5 px at zoom 0.5, 10 px at zoom 1, 20 px at zoom 2

 Phase 3.1: .canvas carries --result-scale = 1 / zoom (set imperatively from React Flow's store, section 36.1)
            result card:  font-size 10pt, transform … scale(var(--result-scale))   → 10 pt on screen at every zoom
            pipe label:   font-size calc(10pt * var(--result-scale)), placed by its near edge 9 flow px from the pipe
            positions stay in flow px, so cards and labels follow the drawing; arrows, markers, gaps are unchanged

            "Show results" toolbar button (aria-pressed) ─► view/viewPrefs.ts (own zustand store)
                 └─ localStorage "fluid.showResults" = "on" | "off"     not in the doc, the file, the undo history
            showResults = false → cards and pipe labels are not rendered; result, doc and history untouched
```

---

## 35. Phase 3.1 decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| H1 | **Counter-scale in place.** Result text stays where it is (cards in the node, labels in PipeLayer) and is scaled by `1 / zoom` through one CSS custom property `--result-scale` on the `.canvas` element. No screen-space overlay layer. | Positions stay in flow px, so the text follows the drawing with no extra code. An overlay would duplicate the placement logic, re-render every label on each pan and zoom frame, change the stacking order and break the existing `result-<id>` and `.pipe-label` tests. |
| H2 | `--result-scale` is written **imperatively** (`style.setProperty`) by a subscription to React Flow's store (`useStoreApi().subscribe`), not through React state. | A wheel zoom then changes one style value. No node, pipe or React Flow child re-renders. |
| H3 | Result cards scale **as a whole** (`transform: translateX(-50%) scale(var(--result-scale, 1))`, `transform-origin: 50% 0`), designed at screen size (`font-size: 10pt`, padding `1px 3px`). Pipe labels scale by **font size** (`font-size: calc(10pt * var(--result-scale, 1))`, halo `stroke-width: calc(3px * var(--result-scale, 1))`). | A card is a box with padding and a background, so one transform keeps all of it in proportion. An SVG `<text>` keeps its `x`/`y` in flow px only if its font size changes, not its transform. |
| H4 | **Offsets that keep text clear of drawn things stay in flow px**: the card's 6 px gap below the box (P3-T5) and its 4 px junction override, and the label's new 9 px gap from the pipe axis. | The things to clear (connector markers, arrows, halos) are drawn in flow px and scale with the zoom. A gap in flow px clears them at every zoom. |
| H5 | The pipe label is placed by its **near edge**, not its centre: above a horizontal segment with its bottom edge 9 flow px above the axis (`dominant-baseline: text-after-edge`), right of a vertical segment with its start 9 flow px from the axis. | With a fixed 12 px centre offset, the taller zoomed-out text (26.7 flow px at zoom 0.5) would reach across the pipe and its arrow. Edge placement keeps the gap whatever the text height. |
| H6 | `arrowSpot` and every §16.8 crossing rule are unchanged. The label keeps sharing the arrow's spot. | Arrows are not result text (R14: arrows are not affected). The arrow and gap sizes are flow px, so the 13 px clearance is still exact. |
| H7 | The show/hide state lives in a **separate view-preference store** `ui/src/view/viewPrefs.ts`, key **`fluid.showResults`** (`"on"` / `"off"`, default on), and **not** in `store.ts`. | R14 says it is a view preference, not drawing data and not an undo step. A separate store cannot reach the doc, the file or the history, and it survives New drawing and Open file. `theme.ts` (`fluid.theme`) is the precedent, and `store.ts` is a known hotspot. |
| H8 | Hidden text is **not rendered** (conditional rendering in the three result sites), not hidden by CSS. | jsdom tests can check it directly (no element). Vitest does not load CSS, so a CSS-only hide could be tested only in a browser. |
| H9 | The toggle is a toolbar **button with `aria-pressed`** labelled "Show results", placed right after Calculate, not a checkbox. | `isEditableTarget` (`canvas/gestures.ts`) treats any focused `input` as a text field. A focused checkbox would block Ctrl+Z, Delete and the arrow keys until the canvas is clicked (owner backlog item from P3-T10). A button is a toggle with no such effect, as in the theme switch. |
| H10 | No new dependency. | Spec constraint. CSS and a few lines of TypeScript are enough. |

---

## 36. Constant on-screen size (SPEC R14, P3.1-1)

### 36.1 The scale variable

React Flow draws nodes and the `<ViewportPortal>` content inside `.react-flow__viewport`, which has `transform: translate(x, y) scale(zoom)`. Everything there is in flow px, and its on-screen size is flow px × zoom. Result text must instead be 10 pt = 40/3 CSS px ≈ 13.33 px on screen at every zoom (React Flow's default range, 0.5 to 2, which the Canvas does not change).

`ui/src/canvas/resultText.ts` (P3.1-T1, new):

```ts
export const RESULT_FONT_PT = 10
export const RESULT_FONT_PX = 40 / 3                   // 10 pt in CSS px
export const RESULT_SCALE_VAR = '--result-scale'
export const LABEL_GAP = 9                              // flow px, pipe axis → near edge of the label (36.3)

/** 1 / zoom; 1 for a zoom that is not a finite number > 0. */
export function resultScale(zoom: number): number

/** Sets --result-scale on `el` to String(resultScale(zoom)) now and on every zoom change; returns the unsubscribe.
 *  Writes only when the zoom changed (a pan does not write). */
export function bindResultScale(
  el: HTMLElement,
  store: { getState(): { transform: readonly [number, number, number] }; subscribe(l: (s: { transform: readonly [number, number, number] }) => void): () => void },
): () => void

/** Where the label of a pipe goes (36.3). `horizontal` is the arrow's segment orientation, null when there is no arrow. */
export function labelPlacement(spot: { x: number; y: number }, horizontal: boolean | null): {
  x: number; y: number; textAnchor: 'middle' | 'start'; dominantBaseline: 'text-after-edge' | 'central'
}
```

`Canvas.tsx` (`CanvasInner`, which is inside `ReactFlowProvider`): `const rfStore = useStoreApi()` and `useEffect(() => bindResultScale(container.current!, rfStore), [rfStore])`. The variable sits on the `.canvas` element, so nodes and the viewport portal both inherit it. Every CSS use has the fallback `var(--result-scale, 1)`, so text outside a mounted canvas (tests, a future preview) behaves as at zoom 1.

**On-screen size.** Card: 10 pt × (1/zoom) × zoom = 10 pt. Label: calc(10 pt × 1/zoom) × zoom = 10 pt. The same holds at every zoom, not only at 0.5, 1 and 2.

### 36.2 Result cards (`.node-result`, `.junction-result`)

`canvas.css`, the `.node-result` rule (other declarations unchanged):

```css
.node-result {
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%) scale(var(--result-scale, 1));
  transform-origin: 50% 0;
  margin-top: 6px;
  font-size: 10pt;
  /* display, flex column, white-space, line-height 1.2, background, colour, padding 1px 3px,
     border-radius 2px, pointer-events none, tabular-nums: unchanged */
}
.junction-result { margin-top: 4px; }   /* unchanged */
```

**Card geometry at the new size:**
- The scale origin is the card's top centre. The top edge therefore stays exactly where Phase 3 put it, 6 flow px below the 40 px box (y = 46 flow px), and the card grows downward and to both sides from there.
- The bottom connector markers reach y = 44.5 flow px (tip 44 + 0.5 stroke, P3-T5). They are in flow px, so the 6 px flow gap clears them at every zoom: 0.75 screen px at 0.5, 1.5 at 1, 3 at 2. The P3-T5 test (`margin-top` is 6 px, junction 4 px) stays valid unedited.
- A junction card stays 4 flow px below the 20 px junction box. Junctions have no markers.
- The card stays horizontally centred on the node at every zoom (`left: 50%` plus the −50 % translate about the top centre).
- The card is absolutely positioned, so React Flow's measured node size (80 × 40, 20 × 20) does not change.
- On screen the card has a constant size, so relative to the drawing it covers twice as much at zoom 0.5 as at zoom 1, and half as much at zoom 2. A card over a pipe or a neighbour is accepted (SPEC Phase 3.1 out of scope; Q-P3.1-1).
- The card still overlaps the bottom edge of a component's dashed issue outline (outline offset 6 + 2 px). This is unchanged from Phase 3 and needs no fix.

**Pre-approved fallback.** If the tester finds card text visibly blurry in Chromium under the nested scale, the developer may replace the card's `scale(...)` with `font-size: calc(10pt * var(--result-scale, 1))` and `padding: calc(1px * var(--result-scale, 1)) calc(3px * var(--result-scale, 1))`, keeping `transform: translateX(-50%)`. The measured size is the same, and the tests of 36.5 change only in the asserted declarations.

### 36.3 Pipe labels (`.pipe-label` in `PipeLayer.tsx`)

`canvas.css`:

```css
.pipe-label {
  font-size: calc(10pt * var(--result-scale, 1));
  stroke-width: calc(3px * var(--result-scale, 1));   /* the label halo: 3 screen px at every zoom */
  /* fill, stroke var(--label-halo), paint-order stroke, pointer-events none, tabular-nums: unchanged */
}
```

**Placement** (`labelPlacement`, used by `PipeView` for the `<text>` attributes; `x`/`y` in flow px):

| Arrow's segment | `x` | `y` | `text-anchor` | `dominant-baseline` |
|---|---|---|---|---|
| horizontal, or no arrow (`horizontal = null`) | `spot.x` | `spot.y − LABEL_GAP` | `middle` | `text-after-edge` (bottom edge of the text on `y`) |
| vertical | `spot.x + LABEL_GAP` | `spot.y` | `start` | `central` |

`spot` is `arrowSpot(...)` as now. This replaces the §16.8 "12 px above a horizontal segment, 12 px right of a vertical one".

**Why 9 flow px.** The things on the pipe axis reach at most 5 flow px out: the arrow (half-width 4.5 + 0.5 stroke), the selection halos (8 px wide: 4) and the selected-segment halo (10 px: 5). The label halo reaches 1.5 screen px past the glyphs, which is 3 flow px at zoom 0.5. So the label's halo edge is at least 9 − 3 = 6 flow px from the axis, clear of all of them at every zoom. The dashed issue outline (12 px: 6) is drawn under the label and may touch the halo edge at zoom 0.5, which is harmless.

**Crossing and arrow rules (§16.8) at the new size:**
- `arrowSpot`, `CROSSING_GAP` (12), `ARROW_HALF` (7), the 13 px clearance and the fallback order are unchanged, because the arrow and the gap are flow px.
- The label is off the pipe axis by at least 6 flow px (halo edge), so it never paints over its own pipe's gap on the arrow's segment: the gap is on the axis. This keeps the P2-T14 round 1 rule (a pipe's own arrow and label keep its own gaps visible).
- A label is one line of text. At zoom 0.5 it is twice as long relative to the drawing as at zoom 1, so it covers more neighbouring strokes, other pipes' gaps and nodes. This is the §16.8 known limitation (owner decision, 2026-12-03), and SPEC Phase 3.1 keeps card and label placement out of scope. The Show results toggle (section 37) is the owner's remedy on dense drawings.
- The fixed side (above a horizontal arrow segment, right of a vertical one) keeps the label clear of its own arrow and of the segment that carries the arrow. It does not look at the pipe's other segments, so a label in a tight U or next to a return leg may paint over its own pipe there, more so at zoom 0.5 (P7 and P8 of `ac5-layouts.json`, PR #53). This is accepted (Q-P3.1-5).

### 36.4 How "10 pt on screen" is measured (P3.1-1)

The tester measures every result element in a real browser (Chromium) at zoom 0.5, 1 and 2 (React Flow's limits and its start zoom: wheel out until it stops for 0.5, wheel in until it stops for 2, reload for 1), in both themes:
- HTML card `el` (`.node-result`): `parseFloat(getComputedStyle(el).fontSize) × el.getBoundingClientRect().height / el.offsetHeight`.
- SVG label `el` (`text.pipe-label`): `parseFloat(getComputedStyle(el).fontSize) × el.getBoundingClientRect().height / el.getBBox().height`.

Each value must be 13.33 ± 0.5. Both formulas measure the size after every transform, so they stay valid if the 36.2 fallback is used. The zoom itself is read from `.react-flow__viewport`'s transform and recorded with each sample.

### 36.5 Unit-testable rule

Vitest runs in jsdom with no CSS and no layout, so the unit tests check the parts that make up the rule:
1. `resultScale(z) × z = 1` for z ∈ {0.5, 0.75, 1, 1.5, 2} (within 1e-12), and `resultScale` returns 1 for 0, −1, NaN and Infinity.
2. `bindResultScale` with a fake store: it writes `String(1 / z)` at bind and on each zoom change, it does not write on a pan-only change, and after unsubscribe it writes nothing.
3. The real `Canvas` mounted in jsdom has `--result-scale` = `"1"` on `[data-testid=canvas]`.
4. `canvas.css` (read as text, the P3-T5 precedent): the `.node-result` rule has exactly the 36.2 `transform`, `transform-origin`, `font-size: 10pt` and `margin-top: 6px`. The `.pipe-label` rule has exactly the 36.3 `font-size` and `stroke-width`. Neither rule still has `font-size: 10px`.
5. `labelPlacement` gives the 36.3 table for a horizontal spot, a vertical spot and `null`. On the real `Canvas`, the AC5 labels carry those attributes.

---

## 37. Show results (SPEC R14, P3.1-2)

### 37.1 State: `ui/src/view/viewPrefs.ts` (P3.1-T2, new)

```ts
export const RESULTS_STORAGE_KEY = 'fluid.showResults'
export interface ViewPrefsState { showResults: boolean; setShowResults(v: boolean): void }
export const useViewPrefs: UseBoundStore<StoreApi<ViewPrefsState>>   // zustand, like theme.ts
export function readShowResults(): boolean     // "off" → false; "on", missing, any other value or a throwing storage → true
```

- The initial state is `readShowResults()`, read when the module loads. The first render after a reload is already correct, and `App.tsx` needs no init call.
- `setShowResults(v)` writes `"on"` / `"off"` (in a try/catch, as in `theme.ts`) and sets the state. If storage throws, the setting still applies for this session.
- Nothing in `store.ts`, `history.ts`, `storage/**` or the schema changes. The toggle therefore cannot change the document, the file, the autosave key `fluid.drawing.v2` or the undo history, and New drawing, Open file, Undo and Redo do not change it.

### 37.2 The control: `ui/src/view/ResultsToggle.tsx` (P3.1-T2, new)

- `<button type="button" className="results-toggle" aria-pressed={showResults}>Show results</button>` in the toolbar, mounted in `App.tsx` right after `<CalculateButton />`.
- A click flips `showResults`. The label stays "Show results", and the pressed state is shown by `aria-pressed` and a pressed style in `App.css` (it may reuse the look of `.theme-option.active`).
- It is enabled at all times, including before any Calculate. It does not trigger Calculate, does not clear `result` and does not touch the notice.
- The 48 px toolbar has `overflow: hidden`. At a 1280 px wide window every toolbar control must stay visible and clickable (P2-T4 lesson).

### 37.3 What it hides

| Element | `showResults = false` |
|---|---|
| `.node-result` cards in `ComponentNode` and `JunctionNode` | not rendered |
| `text.pipe-label` in `PipeView` | not rendered |
| pipe arrows (`pipe-arrow-*`), open-end caps, crossing gaps, connector markers | unchanged |
| issue outlines and tooltips on nodes and pipes | unchanged |
| Issues panel, the Inspector's Results section (`ObjectResults`), the Calculate status | unchanged: they are not canvas text (R14 defines "result text" as the canvas cards and labels) |
| `result` in the store, `doc`, history, `revision`, the JSON tab | unchanged |

With `showResults = true` the three sites render exactly as in 36.2–36.3 from the current `result`. Showing again needs no Calculate and shows the latest results, or none if an edit has cleared them since.

---

## 38. Files, CI gate and tests (Phase 3.1)

```
ui/src/canvas/resultText.ts (NEW)  canvas/Canvas.tsx (bind only)  canvas/canvas.css (.node-result, .pipe-label only)
   canvas/PipeLayer.tsx (label <text> placement only)                                              (P3.1-T1)
ui/src/view/viewPrefs.ts (NEW)  view/ResultsToggle.tsx (NEW)  App.tsx (mount only)  App.css (toggle style only)
   canvas/nodes/ComponentNode.tsx, canvas/nodes/JunctionNode.tsx, canvas/PipeLayer.tsx (result-text render condition only)
   docs/OWNER_GUIDE.md                                                                              (P3.1-T2)
```

- **Order:** P3.1-T2 depends on P3.1-T1 because both edit the label `<text>` in `PipeLayer.tsx`, and the owner guide describes the finished behaviour of both. Running them one after the other gives the same critical path as a parallel pair plus a separate docs card, with one card fewer.
- **CI gate (owner, Phase 3, unchanged):** each code task is mergeable only with green **`ci`** and **`portability (windows)`** on the PR's **exact head**. `portability (macos)` is ignored. Workflows are unchanged.
- **Tests:** new behaviour gets new test files. Existing tests must pass **unedited**, in particular `canvas/nodes/markers.test.tsx` (card margins), `canvas/pipeRendering.test.tsx` (label beside its arrow, clear of crossings), `canvas/canvas.test.tsx` ("result labels") and `results/results.test.tsx` (cards after Calculate). Tester `*.tester.test.ts(x)` files beside a module on the task's Files list are allowed under the PR #42 ruling (section 39.3). Real-browser scripts, screenshots and reports go under `docs/tasks/<card>/`.
- **Dependencies:** none new (H10).

---

## 39. Risks, open questions and Part 3 errata

### 39.1 Open questions

Each has a default that this plan implements unless the owner says otherwise:

| # | Question | Default |
|---|---|---|
| Q-P3.1-1 | At zoom 0.5, 10 pt text covers twice as much of the drawing as at zoom 1, so cards and labels overlap neighbours more on dense drawings. | Accepted. SPEC Phase 3.1 keeps placement out of scope, and Show results is the remedy. |
| Q-P3.1-2 | Does "result text" include the Inspector's Results section? | No. R14 defines it as the canvas cards and pipe labels, and the side panel is not scaled by zoom. The toggle leaves the Inspector and the Issues panel as they are. |
| Q-P3.1-3 | The toggle is a pressed/unpressed button, not a checkbox (H9). | As designed. It looks and behaves like the theme switch buttons, and keyboard shortcuts keep working after a click. |
| Q-P3.1-4 | With results hidden, Calculate gives no visible numbers on the canvas (the status, arrows and Issues panel still update). | As designed. The button's pressed state shows that results are hidden. No extra cue. |
| Q-P3.1-5 | With a constant on-screen size, a label on its fixed side (36.3) can paint over another segment of its own pipe, for example inside a tight U (P7 and P8 of `ac5-layouts.json` at zoom 1 and 0.5, PR #53). Should the side be chosen away from the neighbouring segments? | **Owner decision (2026-12-07): no.** The fixed-side placement stays. A label must clear its own arrow and the segment that carries the arrow; it may touch its pipe's other segments. Show results is the remedy. AC5 of P3.1-T1 is narrowed to match. |

### 39.2 Risks

- **Text sharpness under nested scale** (card `scale(1/zoom)` inside the viewport `scale(zoom)`). Mitigation: the tester takes screenshots at 0.5, 1 and 2, and 36.2 pre-approves a font-size fallback with the same measured size.
- **`dominant-baseline: text-after-edge`** places the bottom of the label's text box. Chromium, Firefox and WebKit support it. Mitigation: the tester checks at zoom 0.5 that no label touches its arrow or the segment that carries it. The unit tests pin the attribute.
- **The toolbar gets one more button** in a 48 px `overflow: hidden` bar. Mitigation: the tester checks visibility and clicking at 1280 px width (37.2).
- **Hotspot:** `PipeLayer.tsx` is edited by both tasks, one after the other (section 38). Each task edits only the label `<text>` element and its condition.

### 39.3 Part 3 errata (recorded here, so Parts 1–3 stay unchanged as written)

- §24.2 says "the two spots of a layout are always 2 cells apart". That is wrong for `left-right`, whose spots are 4 cells apart. The table governs, and so does the code on main.
- §32 says tester evidence goes under `docs/tasks/<card>/`. That covers non-CI evidence only (reports, browser scripts, screenshots). A tester test file `<module>.tester.test.ts(x)` beside a module on the task's Files list is allowed if: it is new; the tester edits no production, test or fixture file; it is green on the exact head; and it reads no `docs/**` input except a frozen snapshot under its own `docs/tasks/<card>/` (PR #42 ruling, issuecomment-7393852854). The same applies to Phase 3.1.

---

## 40. Phase 3.1 task list

Legend:
- Neither task needs **owner approval before merge**. Both are UI-only and reversible. There is no data or schema change, no credentials and no network access. The new browser key `fluid.showResults` holds only a view preference.
- "Files" lists the only files a task may create or edit. A task that needs another file flags it on its card. Tester evidence goes under `docs/tasks/<card>/`. Tester test files follow 39.3.
- Every code task must be green on `ci` and `portability (windows)` on its exact head (section 38).
- The two tasks run one after the other (section 38).

| Order | Task | Depends on |
|---|---|---|
| 1 | P3.1-T1 Result text: constant 10 pt on screen | – |
| 2 | P3.1-T2 Show results toggle and owner guide (**superseded by Part 5**) | P3.1-T1 |

---

### P3.1-T1: Result text: constant 10 pt on screen

- **Depends on:** none
- **Build:** section 36.
  - `canvas/resultText.ts`: the constants, `resultScale`, `bindResultScale` and `labelPlacement` (36.1, 36.3);
  - `Canvas.tsx`: bind `--result-scale` on the `.canvas` element through `useStoreApi()` (36.1). No other change;
  - `canvas.css`: the `.node-result` declarations of 36.2 and the `.pipe-label` declarations of 36.3. No other rule changes;
  - `PipeLayer.tsx`: the label `<text>` takes `x`, `y`, `textAnchor` and `dominantBaseline` from `labelPlacement(at, flow ? flow.horizontal : null)`, and its doc comment says so. Nothing else in the file changes.
- **Files:** `ui/src/canvas/resultText.ts` (new), `ui/src/canvas/Canvas.tsx`, `ui/src/canvas/canvas.css`, `ui/src/canvas/PipeLayer.tsx`, new test `ui/src/canvas/resultText.test.tsx`.
- **Acceptance criteria:**
  1. **Size rule (unit, 36.5 items 1–4):**
     - `resultScale(z) × z = 1` for z ∈ {0.5, 0.75, 1, 1.5, 2}, and `resultScale` is 1 for 0, −1, NaN and Infinity;
     - `bindResultScale` writes `String(1/z)` at bind and on each zoom change, not on a pan-only change, and nothing after unsubscribe;
     - a mounted real `Canvas` has `--result-scale: 1` on `[data-testid=canvas]`;
     - the `canvas.css` declarations are exactly as in 36.2 and 36.3, and the old `font-size: 10px` is gone from both rules.
  2. **Placement (unit):**
     - `labelPlacement` matches the 36.3 table for horizontal, vertical and `null`;
     - on the real `Canvas` with AC5 (`ac5-parallel-coils.json`) and `AC5_RESULT`, every `text.pipe-label` has the attributes `labelPlacement` gives for its pipe's `arrowSpot`;
     - card and label counts are as before (one card per component and junction, one label per pipe).
  3. **No regressions:** every existing test passes unedited, in particular the P3-T5 margin test (6 px, junction 4 px), the `pipeRendering` crossing and label tests and the "result labels" tests.
  4. `npm run lint && npm run typecheck && npm test && npm run build` pass. `ci` and `portability (windows)` are green on the exact head.
  5. **Tester, real browser (P3.1-1):**
     - with AC5 opened (Open file…) and calculated, at zoom 0.5, 1 and 2, in the light and dark themes, every `.node-result` and `text.pipe-label` measures 13.33 ± 0.5 px by the 36.4 formulas. Record a table of zoom, theme, element id and measured px in `TEST_REPORT.md`;
     - cards and labels stay beside their component, junction and pipe after wheel zoom and middle-button pan;
     - at each zoom, no card covers a bottom connector marker (use `schema/examples/v2/connectors/valid/ac5-layouts.json`, whose boiler B1 is `top-bottom` and so has a marker on its bottom edge), and no label touches its own arrow or the segment of its own pipe that carries the arrow. A label may touch its pipe's other segments (Q-P3.1-5, owner decision 2026-12-07);
     - text is sharp. Screenshots at the three zooms in both themes go under `docs/tasks/<card>/`.
- **Tests required:** `resultText.test.tsx` (criteria 1 and 2).

### P3.1-T2: Show results toggle and owner guide (superseded by Part 5)

> **Superseded by Part 5.** This task is not built. SPEC Phase 3.2 delivers Show results on the preferences store, with the toolbar button in P3.2-T3, the rendering in P3.2-T5 and the owner guide in P3.2-T9. The text below is kept as written.

- **Depends on:** P3.1-T1
- **Build:** section 37, and the owner guide.
  - `view/viewPrefs.ts` and `view/ResultsToggle.tsx` (37.1, 37.2);
  - `App.tsx`: mount `<ResultsToggle />` right after `<CalculateButton />`. No other change;
  - `App.css`: the `.results-toggle` style (normal and `[aria-pressed='true']`). No other rule changes;
  - `ComponentNode.tsx` and `JunctionNode.tsx`: render the `.node-result` card only when `result && showResults`;
  - `PipeLayer.tsx`: render the label `<text>` only when `showResults` (arrow and everything else unchanged);
  - `docs/OWNER_GUIDE.md`:
    - a new section 17, "Phase 3.1: result text size and Show results": 10 pt at every zoom, where the toggle is, what it hides and keeps, that it is remembered in this browser only and is not saved in the file or undone;
    - a new section 18, "Phase 3.1 traceability: P3.1-1 to P3.1-3" (criterion → tests and tester steps, as in section 16);
    - section 5 ("Read the results"): the label sits beside the arrow and the text keeps its size when zooming;
    - section 12 (Limitations): one bullet saying that zoomed out, result text covers more of the drawing, and Show results hides it.
- **Files:** `ui/src/view/viewPrefs.ts` (new), `ui/src/view/ResultsToggle.tsx` (new), `ui/src/App.tsx`, `ui/src/App.css`, `ui/src/canvas/nodes/ComponentNode.tsx`, `ui/src/canvas/nodes/JunctionNode.tsx`, `ui/src/canvas/PipeLayer.tsx`, `docs/OWNER_GUIDE.md`, new tests `ui/src/view/viewPrefs.test.ts` and `ui/src/view/resultsToggle.test.tsx`.
- **Acceptance criteria:**
  1. **Preference (unit):**
     - `readShowResults()` is true with no key, with `"on"`, with any other value and when `localStorage.getItem` throws, and false with `"off"`;
     - `setShowResults` writes `"on"` / `"off"` under `fluid.showResults` and updates the state, and when `setItem` throws the state still updates;
     - a fresh module load (`vi.resetModules()` and re-import) with `"off"` stored starts hidden (the reload case).
  2. **Toggle (jsdom, P3.1-2), with `Canvas`, `ResultsToggle` and the JSON view mounted on AC5 plus `setResult(AC5_RESULT)`:**
     - the button has the accessible name "Show results" and `aria-pressed="true"`;
     - after a click: no `.node-result` and no `text.pipe-label` remain, `aria-pressed="false"`, and the number of `pipe-arrow-*` elements is unchanged;
     - with a result that has an error and a warning, the issue classes on nodes and pipes are unchanged;
     - after a second click: the same cards and labels (count and text) as before;
     - across both clicks, `st().result`, `st().doc` and the history (`past`, `future`) keep the same references, `revision` is unchanged, the JSON view text is unchanged and `fluid.drawing.v2` is not written;
     - after a doc edit, toggling and then pressing Ctrl+Z undoes the edit (not the toggle), and the button stays as set;
     - `resetDocument`, `loadDocument` and New drawing do not change `showResults`.
  3. **No regressions:** every existing test passes unedited (the default is on). `ci` and `portability (windows)` are green on the exact head. `npm run lint && npm run typecheck && npm test && npm run build` pass.
  4. **Tester, real browser (P3.1-2):**
     - after Calculate on AC5, the button hides all cards and pipe labels and shows them again;
     - arrows, issue markers (use a drawing with an open end and with an engine error) and the Issues panel stay;
     - the JSON tab is identical before and after, and Ctrl+Z after a toggle undoes the last drawing edit;
     - with results hidden, a reload keeps them hidden, and Save to file gives a file without any view setting;
     - at a 1280 px wide window every toolbar control is visible and clickable;
     - the P3.1-1 table of P3.1-T1 is re-measured on this head at zoom 1 in one theme (hide/show did not change the size);
     - the tester follows the new guide sections 17 and 18 on a fresh clone. Screenshots go under `docs/tasks/<card>/`.
  5. Section 18 of the guide covers P3.1-1…P3.1-3 with test names and tester folders for both tasks.
- **Tests required:** `viewPrefs.test.ts` (criterion 1) and `resultsToggle.test.tsx` (criterion 2).

---

## 41. Traceability: Phase 3.1 criteria → tasks

| SPEC | Automated (tasks) | Real-browser tester check |
|---|---|---|
| R14 constant size, position follows the drawing | P3.1-T1 (`resultText.test.tsx`: scale, binding, CSS declarations, placement) | P3.1-T1 (pan and zoom) |
| P3.1-1 10 pt at zoom 0.5, 1, 2, both themes, ±0.5 px | P3.1-T1 (rule parts, 36.5) | P3.1-T1 (36.4 measurement table); P3.1-T2 (re-check at zoom 1) |
| R14 show/hide toggle, default on, view preference | P3.1-T2 (`viewPrefs.test.ts`, `resultsToggle.test.tsx`) | P3.1-T2 |
| P3.1-2 hides and shows all; arrows and issue markers stay; results, JSON and undo unchanged; survives reload | P3.1-T2 (`resultsToggle.test.tsx`, `viewPrefs.test.ts` reload case) | P3.1-T2 |
| P3.1-3 unit tests, browser checks, CI, owner guide | P3.1-T1, P3.1-T2; section 38 gate | P3.1-T2 (guide sections 17 and 18 walkthrough) |


---

# Part 5: Phase 3.2, user preferences

Source: SPEC.md section "Phase 3.2: user preferences" (R15–R18, P3.2-1…P3.2-8), approved by the owner in PR #54. Phase 3 is complete on main. Phase 3.1 is delivered by P3.1-T1 (PR #53: constant 10 pt result text through `--result-scale`, `canvas/resultText.ts`). P3.1-T2 is **superseded** by this part (see the marker in section 40).

**Precondition:** PR #53 (P3.1-T1) is merged before any Part 5 card starts. P3.2-T4 and P3.2-T5 edit `PipeLayer.tsx` and `canvas.css` on top of it.

Phase 3.2 is UI work only. The engine, the API, the contract (`docs/SCHEMA.md`, the v2 schema) and the drawing data do not change, and every stored drawing value stays in IP units. Section 42 gives the picture, section 43 the decisions, sections 44–48 the design, section 49 the files, waves, CI gate and tests, section 50 the risks and open questions, section 51 the tasks and section 52 traceability. Everything in Parts 1–4 still applies unless this part changes it. Part 4's section 37 (`view/viewPrefs.ts`, key `fluid.showResults`) is **not built**: section 44 replaces it.

---

## 42. What changes, in one picture

```
 toolbar:  fluid | Calculate | [Show results] | Drawing menu | System Light Dark | [⚙]
                                   │ aria-pressed                     │ theme.ts      │ gear: opens the dialog
                                   ▼                                  ▼ (unchanged)   ▼   (also Ctrl/Cmd+,)
            prefs/prefs.ts  ── usePrefs (zustand) ── localStorage "fluid.preferences.v1" (JSON, per-field validation)
              │   resultTextPt, showResults, cardValues, decimals, labelTextPt, showGrid,
              │   defaultLayout, nudgeStep, confirmDeletes, confirmDeleteOver, units
              │                                   theme stays in theme.ts ("fluid.theme"); the dialog shows <ThemeSwitch/>
              ├─ bindPrefsCss(<html>) → --result-font: 10pt, --label-font: 8pt   (CSS, with --result-scale = 1/zoom)
              ├─ canvas cards / pipe labels / node labels / grid read the store (render conditions, text)
              ├─ keyboard.ts: Shift+arrow → moveSelection(dir × nudgeStep); Delete → canvas/deleteGuard.ts (confirm)
              ├─ placeTool / GhostLayer: new components get defaultLayout (stored canonically: default = no field)
              └─ units/units.ts: one conversion module, IP ⇄ SI, used for every display and every input
                     doc, file, autosave, undo history, engine request: IP, byte-identical whatever the preferences

 dialog (portal on <body>, role="dialog", aria-modal="true"): Display | Editing | Units | [Reset to defaults] [Close]
        Esc, Close, a click on the backdrop close it; Tab is trapped; focus returns to the gear.
        canvas shortcuts ignore every key event from inside [aria-modal="true"] (isEditableTarget).
```

---

## 43. Phase 3.2 decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| K1 | **One preferences module** `ui/src/prefs/prefs.ts`: a zustand store `usePrefs` holding every preference except the theme, persisted as one JSON object under **`fluid.preferences.v1`**. | One place for defaults, validation and storage. One key is written atomically, so Reset is a single write. The `.v1` suffix follows `fluid.drawing.v2` and leaves room for a later schema. |
| K2 | **Per-field validation with fallback.** Each field is read separately. A missing or invalid field takes its default, and unknown keys are ignored. Unparsable JSON, a non-object value or a throwing storage gives all defaults. | SPEC R15: "Invalid or missing stored values fall back to the defaults." One bad field should not reset the other ten. |
| K3 | **The theme stays in `theme/theme.ts`** (key `fluid.theme`, unchanged). The dialog renders the existing `<ThemeSwitch/>`, and Reset calls `useTheme.getState().setPreference('system')`. | Toolbar and dialog then use the same store and agree by construction (P3.2-4). No key migration, and the 126-line theme test stays valid unedited. |
| K4 | **Show results lives in `usePrefs`** (`showResults`). The toolbar button (`prefs/ResultsToggle.tsx`, Part 4's 37.2 design: an `aria-pressed` button) and the dialog checkbox both read and write that one field. | Same reason as K3: one source of truth, so they always agree. `fluid.showResults` was never shipped, so nothing needs migrating. |
| K5 | Text sizes reach CSS through **custom properties on `<html>`**: `--result-font` and `--label-font` (for example `12pt`), written imperatively by `bindPrefsCss`, which is called once in `App.tsx`. The CSS multiplies by Phase 3.1's `--result-scale`. | It reuses the `--result-scale` approach. A size change re-renders nothing. Every use has a fallback (`var(--result-font, 10pt)`), so a canvas mounted without `App` (tests) looks as it does today. |
| K6 | **Component labels are counter-scaled as a block**: a new `.node-label` wrapper around `.node-type` and `.node-name`, centred on the box, with `transform: translate(-50%, -50%) scale(var(--result-scale, 1))`. | It is the same technique as the result cards (H3), so it is constant on screen at every zoom. The box keeps its 80 × 40 flow size, so geometry and hit testing do not change. |
| K7 | The dialog is a **React portal on `document.body`** with `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, its own focus trap and Esc handling. It is not the native `<dialog>`. | jsdom does not implement `showModal()`, so a native dialog could not be unit-tested. A portal also escapes the 48 px toolbar's `overflow: hidden` (P2-T4 lesson). |
| K8 | **`isEditableTarget` also returns true inside `[aria-modal="true"]`.** | Both canvas keyboard paths (`installKeyboard` and the GhostLayer Esc listener) already skip editable targets. One selector change stops Ctrl+Z, Delete, arrows and Esc in the dialog from editing the drawing behind it. |
| K9 | **Ctrl/Cmd+, has its own window listener**, installed by the gear button component. It works even when a text field has focus, and it is not added to `keyboard.ts`. | Ctrl+, has no text-editing meaning, so it is safe from fields. `keyboard.ts` stays the canvas shortcut table, and the dialog task does not touch it. |
| K10 | Bounded number preferences use **`<select>` controls** (8–16, 2–10, 2–50, decimals). | A select can only hold valid values, so there are no invalid drafts, and no validation UI or tests are needed for them. |
| K11 | **Units: one pure module `ui/src/units/units.ts`** (factors, `fromIP`/`toIP`, formatting, input text and parsing) and **`units/messages.ts`** (SI rewrite of engine issue messages). Conversion is applied only at display and at input commit. | SPEC R18: the file and the engine request stay IP. One module means one set of factors for every place that shows or reads a value. |
| K12 | **SI input is converted to IP at commit with no rounding**, and validation runs **on the IP value** against the existing IP limits. The limits are only *shown* converted. | It is the same physical rule in both systems, with one implementation. Exact conversion makes round trips deterministic (80 °C → 176 F exactly). |
| K13 | **Issue messages are converted in one place:** `useShownResult()` in `results/issues.ts` returns the store result with messages rewritten for the active units (the same reference in IP). `useObjectResult`, `IssuesPanel` and `PipeLayer` read it. | Node tooltips and the Inspector's Issues list already go through `useObjectResult`, so `ComponentNode`/`JunctionNode`/`ObjectResults` need no edit for messages. Result numbers are untouched. |
| K14 | **Shift+arrow is one `moveSelection(dir × nudgeStep)` call**, which is the same operation as a drag by that many cells. | It gives one undo step, it is refused as a whole at ±1,000,000, and it follows R4/R10 exactly as a drag does (25.4). No store change. |
| K15 | **Delete confirmation is a guard module** `canvas/deleteGuard.ts` that every Delete path calls (keyboard Delete/Backspace and the three Inspector Delete buttons). It uses `window.confirm`. | `store.ts` stays untouched. `window.confirm` is the app's existing confirmation (New drawing, Open file), and tests already mock it. |
| K16 | **The default connector layout is passed in, not read by the model.** `placeTool` passes `usePrefs.getState().defaultLayout` to `store.addObject(object, at, layout?)`, which passes it to `ops.addObject`. That stores `canonicalConnectors(layout)`. | `ops.ts` stays pure. With the default layout the component has no `connectors` field, so files are byte-identical to today. Paste and copy keep their own layouts (R17). |
| K17 | No new dependency. | Spec constraint. React, zustand and CSS are enough. |

---

## 44. Preferences store (SPEC R15, P3.2-2)

### 44.1 `ui/src/prefs/prefs.ts` (P3.2-T1, new)

```ts
import type { Layout } from '../model/connectors'

export const PREFS_STORAGE_KEY = 'fluid.preferences.v1'
export const RESULT_FONT_VAR = '--result-font'
export const LABEL_FONT_VAR = '--label-font'

export interface CardValues { massFlow: boolean; flow: boolean; temperature: boolean }

export interface Preferences {
  resultTextPt: number                       // integer 8..16                     default 10   (R16.1)
  showResults: boolean                       //                                   default true (R16.2)
  cardValues: CardValues                     //                                   default all true (R16.3)
  decimals: 'standard' | 0 | 1 | 2 | 3       // 'standard' = today's formatting   default 'standard' (R16.4)
  labelTextPt: number                        // integer 8..16                     default 8    (R16.5, Q-P3.2-1)
  showGrid: boolean                          //                                   default true (R16.7)
  defaultLayout: Layout                      // { sides, switched }               default DEFAULT_LAYOUT (R17.8)
  nudgeStep: number                          // integer 2..10                     default 5    (R17.9)
  confirmDeletes: boolean                    //                                   default false (R17.10)
  confirmDeleteOver: number                  // integer 2..50 (N)                 default 5    (R17.10)
  units: 'ip' | 'si'                         //                                   default 'ip' (R18.11)
}
// R16.6 Theme: theme/theme.ts, unchanged (K3).

export const DEFAULT_PREFERENCES: Readonly<Preferences>
export const PREF_RANGES: { resultTextPt: [8, 16]; labelTextPt: [8, 16]; nudgeStep: [2, 10]; confirmDeleteOver: [2, 50] }

/** Pure: parse a stored string (or null) into complete preferences, field by field (44.2). */
export function readPreferences(raw: string | null): Preferences
/** True when `value` is valid for `key` (the same rules as readPreferences). */
export function isValidPref<K extends keyof Preferences>(key: K, value: unknown): value is Preferences[K]

export interface PrefsState extends Preferences {
  /** Sets one preference. An invalid value is ignored (no state change, no write). */
  setPref<K extends keyof Preferences>(key: K, value: Preferences[K]): void
}
export const usePrefs: UseBoundStore<StoreApi<PrefsState>>   // initial state = readPreferences(localStorage value), read at module load

/** Every preference back to its default (one write), and the theme back to 'system' (K3). */
export function resetPreferences(): void

/** Writes --result-font = `${resultTextPt}pt` and --label-font = `${labelTextPt}pt` on `el` now and on every change. Returns the unsubscribe. */
export function bindPrefsCss(el: HTMLElement): () => void
```

- `units` and `decimals` use the same literal unions as `units/units.ts` (`UnitSystem`, `Decimals`, section 48). TypeScript types are structural, so values pass between the two modules without casts. P3.2-T1 and P3.2-T2 run in parallel, so neither imports the other.
- Reading happens once, when the module loads. The first render after a reload is already correct, and `App.tsx` needs no init call for the values (only `bindPrefsCss`).
- Every `setPref` and `resetPreferences` writes the complete object, with its keys in the interface order, as `JSON.stringify` inside a try/catch (as in `theme.ts`). If storage throws, the change still applies for this session.
- Nothing in `store.ts`, `history.ts`, `storage/**` or the schema reads or writes preferences. A preference change therefore cannot change `doc`, `revision`, the history, the autosave key `fluid.drawing.v2` or a saved file. New drawing, Open file, Undo and Redo do not change preferences.
- Preferences are not synced live between tabs. Each tab reads at load, and the last write wins (Q-P3.2-5).

### 44.2 Validation rules (`readPreferences`, `isValidPref`)

| Field | Valid | Otherwise |
|---|---|---|
| `resultTextPt`, `labelTextPt`, `nudgeStep`, `confirmDeleteOver` | `Number.isInteger(v)` and inside `PREF_RANGES` | default |
| `showResults`, `showGrid`, `confirmDeletes` | `typeof v === 'boolean'` | default |
| `cardValues` | an object. Each of `massFlow`, `flow` and `temperature` is checked on its own: a boolean, or else that sub-field's default (true). | `{ true, true, true }` |
| `decimals` | `'standard'`, 0, 1, 2 or 3 | `'standard'` |
| `defaultLayout` | an object with `sides` ∈ `CONNECTOR_SIDES` and `switched` boolean | `DEFAULT_LAYOUT` |
| `units` | `'ip'` or `'si'` | `'ip'` |
| whole value | `JSON.parse` succeeds and gives a non-null, non-array object | all defaults |

Unknown keys are ignored, and the next write drops them.

### 44.3 How the toolbar and the dialog share state (P3.2-4)

| Setting | Single source | Toolbar control | Dialog control |
|---|---|---|---|
| Theme | `useTheme` (`theme.ts`) | `<ThemeSwitch/>` (unchanged) | the same `<ThemeSwitch/>` component |
| Show results | `usePrefs.showResults` | `<ResultsToggle/>`: an `aria-pressed` button "Show results" | a checkbox "Show results" |

Both controls of a pair subscribe to the same store field, so neither copies the other's value. While the dialog is open the toolbar is behind the modal backdrop, but the rule holds anyway.

---

## 45. The Preferences dialog (SPEC R15, P3.2-1)

### 45.1 Components (P3.2-T3)

- `prefs/PrefsButton.tsx`: the gear `<button type="button" aria-label="Preferences" title="Preferences (Ctrl+,)" aria-haspopup="dialog" aria-expanded={open}>` (glyph ⚙, `aria-hidden`), placed last in the toolbar. It owns `open` (React state) and a ref to itself. It also installs the Ctrl/Cmd+, listener (45.3) and renders `<PreferencesDialog onClose=…/>` while it is open.
- `prefs/PreferencesDialog.tsx`: the dialog, rendered by `createPortal` into `document.body`:

```
<div class="prefs-backdrop" data-testid="prefs-backdrop">              fixed, inset 0, translucent; a click on itself closes
  <div class="prefs-dialog" role="dialog" aria-modal="true" aria-labelledby="prefs-title">
    <h2 id="prefs-title">Preferences</h2>
    <fieldset><legend>Display</legend> … </fieldset>
    <fieldset><legend>Editing</legend> … </fieldset>
    <fieldset><legend>Units</legend>   … </fieldset>
    <div class="prefs-actions"><button>Reset to defaults</button> <button>Close</button></div>
  </div>
</div>
```

- `prefs/ResultsToggle.tsx`: Part 4 37.2, with `usePrefs` in place of `useViewPrefs`. It is mounted right after `<CalculateButton/>`.
- `prefs/LayoutPicker.tsx`: the R12 controls for one `Layout` value (45.4).
- `prefs/prefs.css`: dialog, backdrop, gear and toggle styles. It uses only the theme custom properties that already exist (panel background, text, border and accent), so both themes work (P3.2-1).
- `App.tsx`: mounts `<ResultsToggle/>` and `<PrefsButton/>`, and adds `useEffect(() => bindPrefsCss(document.documentElement), [])` next to `initTheme`.

### 45.2 Open, close and focus

| Event | Effect |
|---|---|
| gear click, or Ctrl/Cmd+, while closed | opens. Focus goes to the first focusable control in the dialog. |
| Ctrl/Cmd+, while open | nothing (focus stays) |
| Esc with focus inside the dialog | closes (`preventDefault`) |
| Close button | closes |
| `click` whose target is the backdrop itself (not the dialog or its children) | closes. The canvas does not receive the event, because the backdrop covers it. *(Amended by Part 6, 63.3: this row said `pointerdown`; P3.2-T3 built and tested `click`, which this plan now states.)* |
| any close | focus returns to the gear button, however the dialog was opened |
| Tab on the last focusable / Shift+Tab on the first | wraps to the first / last (focus trap) |

Changes apply at once: every control calls `setPref` (or `setPreference` for the theme) in its change handler. There is no Save button and no draft state. **Reset to defaults** calls `resetPreferences()`, and the dialog stays open with focus on the Reset button.

### 45.3 Keyboard interplay

- **Ctrl/Cmd+,** (K9): a `keydown` listener on `window`, installed by `PrefsButton` in a `useEffect`. It matches when `(ctrlKey || metaKey) && !altKey && !shiftKey && (key === ',' || code === 'Comma')`. It calls `preventDefault()` and opens the dialog. It runs whether or not the focus is in a text field. `keyboard.ts` returns false for this key (its `default:` branch), so nothing else happens.
- **Canvas shortcuts while the dialog is open** (K8): `isEditableTarget` (`canvas/gestures.ts`) gains `[aria-modal="true"]` in its `closest(...)` selector, and its doc comment says so. Every key event whose target is inside the dialog is then skipped by `installKeyboard` (undo, redo, copy, cut, paste, Delete, arrows, Esc) and by GhostLayer's Esc listener. The focus trap keeps every key event inside the dialog. `closest` also works after the dialog is unmounted, because the detached target keeps its ancestors inside the removed subtree.
- Esc while the dialog is open closes only the dialog. A pending placement, a live gesture and the selection stay as they were.

### 45.4 Contents (labels are the accessible names the tests use)

| Group | Control | Kind | Preference |
|---|---|---|---|
| Display | "Result text size" | select 8…16, shown as "10 pt" | `resultTextPt` |
| Display | "Show results" | checkbox | `showResults` |
| Display | group "Values on result cards": "Mass flow", "Flow", "Temperature" | 3 checkboxes | `cardValues.*` |
| Display | "Decimal places" | select: "Standard", "0", "1", "2", "3" | `decimals` |
| Display | "Component label size" | select 8…16 pt | `labelTextPt` |
| Display | "Theme" | `<ThemeSwitch/>` (System / Light / Dark) | `theme.ts` |
| Display | "Show grid" | checkbox | `showGrid` |
| Editing | group "Default connector layout" | `<LayoutPicker/>`: "Switch in/out" checkbox, "Arrangement" radiogroup, "Sides" radiogroup, with the `ConnectorPicture` images of ConnectorsGroup | `defaultLayout` |
| Editing | "Shift+arrow step" | select 2…10 ("5 grid steps") | `nudgeStep` |
| Editing | "Confirm large deletes" | checkbox | `confirmDeletes` |
| Editing | "Ask when deleting more than" | select 2…50 objects, disabled while "Confirm large deletes" is off | `confirmDeleteOver` |
| Units | radiogroup "Unit system": "IP (F, BTU/hr, lb/hr, GPM)", "SI (°C, kW, kg/s, L/s)" | 2 radio inputs | `units` |

`LayoutPicker` uses the same arrangement and sides rule as the Inspector. P3.2-T3 exports `nextLayout` from `model/layout.ts` (it is private today; only the `export` keyword changes) and the picker calls `setPref('defaultLayout', nextLayout(current, change))`. `ConnectorsGroup.tsx` is not edited.

Between P3.2-T3 and the tasks that add each effect (T4–T8), some controls store a value that nothing reads yet. This is an expected interim gap, not a defect (section 49).

---

## 46. Display preferences on the canvas (SPEC R16, P3.2-3, P3.2-5)

### 46.1 Result text size (item 1) (P3.2-T5)

`canvas.css` changes only these declarations from P3.1-T1:

```css
.node-result { font-size: var(--result-font, 10pt); }                                   /* was 10pt */
.pipe-label  { font-size: calc(var(--result-font, 10pt) * var(--result-scale, 1)); }     /* was calc(10pt * …) */
```

Everything else in 36.1–36.3 stays as it is: the card's scale and transform origin, the 6/4 flow px gaps, `LABEL_GAP = 9` (near-edge placement does not depend on the text height) and the halo `stroke-width`. On-screen size = `resultTextPt` pt at every zoom, by the 36.1 argument. The 36.2 pre-approved fallback becomes `font-size: calc(var(--result-font, 10pt) * var(--result-scale, 1))` with scaled padding.

The two `toContain` assertions on `font-size` in `canvas/resultText.test.tsx` (`'font-size: 10pt;'` for `.node-result` and `'font-size: calc(10pt * var(--result-scale, 1));'` for `.pipe-label`) are **updated by P3.2-T5** to the new declarations. This edit is forced by R16. It is the only edit to an existing test that Part 5 allows besides 49.4's list.

### 46.2 Component label size (item 5) (P3.2-T5; the ghost in P3.2-T8)

`ComponentNode.tsx` wraps the two existing spans: `<span className="node-label"><span className="node-type">…</span><span className="node-name">…</span></span>`. Classes, text and order do not change.

```css
.node-label {
  position: absolute; left: 50%; top: 50%;
  transform: translate(-50%, -50%) scale(var(--result-scale, 1));
  transform-origin: 50% 50%;
  display: flex; flex-direction: column; align-items: center;
  font-size: var(--label-font, 8pt); line-height: 1.2; white-space: nowrap;
  pointer-events: none;
}
.component-node .node-name { max-width: calc(72px / var(--result-scale, 1)); }   /* was 72px */
```

- On screen the label is `labelTextPt` pt at every zoom (the 36.1 argument), centred on the box.
- The name is still cut with an ellipsis at the box's inner width: 72 flow px = 72 × zoom screen px, which is the pre-scale width written above.
- `pointer-events: none`: only the 80 × 40 box is a hit target, as today. Text that spills past the box when zoomed out does not catch clicks meant for a neighbour.
- At zoom 0.5 a two-line label (2 × 1.2 × 8 pt × 2 ≈ 51 flow px) is taller than the 40 px box and overlaps the top and bottom connector markers. The text has no background, so the markers stay visible. This is accepted (Q-P3.2-10), as Q-P3.1-1 is for result text.
- The default is **8 pt** (10.67 px), not today's 10 px (7.5 pt), because SPEC sets the range to 8–16 pt (Q-P3.2-1).
- The placement ghost uses the same wrapper (P3.2-T8), so a new component looks like its ghost.

### 46.3 Show results (item 2) (P3.2-T5)

The same as Part 4 37.3, with `usePrefs((s) => s.showResults)`: `ComponentNode` and `JunctionNode` render the `.node-result` card only when `result && showResults`, and `PipeView` renders `text.pipe-label` only when `showResults`. Arrows, open-end caps, gaps, markers, issue outlines and tooltips, the Issues panel, the Inspector's Results and the Calculate status do not change.

### 46.4 Values on result cards and decimal places (items 3, 4) (P3.2-T7)

`results/format.ts` gets an options argument, and the defaults reproduce today's output exactly:

```ts
import type { CardValues } from '../prefs/prefs'
import type { Decimals, UnitSystem } from '../units/units'
export interface DisplayOptions { units: UnitSystem; decimals: Decimals }
export const IP_STANDARD: DisplayOptions = { units: 'ip', decimals: 'standard' }
export const ALL_VALUES: CardValues = { massFlow: true, flow: true, temperature: true }

export function resultLines(r: ObjectResult, opts = IP_STANDARD, values = ALL_VALUES): string[]
export function pipeLabel(r: ObjectResult, opts = IP_STANDARD, values = ALL_VALUES): string   // lines joined by ' · '; '' when none
export function resultRows(r: ObjectResult, opts = IP_STANDARD): [string, string][]          // the Inspector rows, always all values
export function useDisplayOptions(): DisplayOptions                                          // from usePrefs (units, decimals)
// formatMassFlow / formatGpm / formatTemp / formatLoad and their *Unit forms keep their signatures and IP output.
```

| Value (checkbox) | Component card line | Junction card line | Pipe label part |
|---|---|---|---|
| Mass flow | `2,995 lb/hr` | `2,995 lb/hr` | `2,995 lb/hr` |
| Flow | `6.16 GPM` | (junctions have none) | `6.16 GPM` |
| Temperature | `180.0 → 160.0 F` | `164.7 F` | `180.0 F` |

- Lines keep this order. An unticked value is left out. When no line is left for an object, its card or label is **not rendered** (no empty box).
- **Decimal places:** with `'standard'` every value uses the standard decimals of its quantity and unit system (48.2). With 0–3 every result value (mass flow, flow, temperatures, load) uses that number of decimals, keeping the en-US thousands separators. It applies to canvas cards, pipe labels and the Inspector's Results rows, in both unit systems.
- **Inspector Results** (`ObjectResults.tsx`) always shows every row (R16.3). It uses `resultRows(r, useDisplayOptions())`, so decimals and units apply there.
- Inputs are not affected by Decimal places (48.3).
- Load is not a card value today and is not offered as a checkbox (Q-P3.2-2).

### 46.5 Grid (item 7) (P3.2-T6)

`Canvas.tsx` renders `<Background variant={BackgroundVariant.Lines} gap={GRID}/>` only when `showGrid`. The canvas draws grid lines, not dots, so the control is called "Show grid" (Q-P3.2-3). Snapping, placement and every grid computation are unchanged, because they never read the background.

---

## 47. Editing preferences (SPEC R17, P3.2-6)

### 47.1 Default connector layout for new components (item 8) (P3.2-T8)

- `model/ops.ts`: `addObject(doc, object, at, layout?: Layout)`. For a component it passes `connectors: canonicalConnectors(layout ?? DEFAULT_LAYOUT)` to `makeComponent`. Junctions ignore `layout`. The R-VALID gate stays as it is (a layout whose spots would leave ±1,000,000 is refused like any placement).
- `store.ts`: `addObject: (object, at, layout?) => string` passes `layout` through. Nothing else in the store changes.
- `canvas/place/placeTool.ts`: `s.addObject(s.tool.object, p.grid, usePrefs.getState().defaultLayout)`.
- `canvas/place/GhostLayer.tsx`: `<ConnectorMarkers layout={defaultLayout}/>` (subscribed) and the `.node-label` wrapper of 46.2.
- Paste (`pasteComponents`), copy, cut and every existing component keep their own `connectors` (R17). Changing the preference never touches the drawing.
- With the default layout, a placed component has **no `connectors` key**, so the file is byte-identical to Phase 3.

### 47.2 Shift+arrow nudge step (item 9) (P3.2-T6)

`keyboard.ts`, arrow branch:

```ts
const step = ev.shiftKey ? usePrefs.getState().nudgeStep : 1
s.moveSelection({ x: dir.x * step, y: dir.y * step })
```

- Plain arrows still move 1 step.
- Shift+arrow is **one** `moveSelection` call, so it is one history entry and one undo step. It is the same operation as dragging the selection by `step` cells, so it follows the R4 move rules and the 25.4 combined R10 rule, including segments.
- With segments selected, it is not necessarily equal to `step` single presses, because a jog made by the first press would be moved by the next ones (Q-P3.2-9).
- If any point would leave ±1,000,000, the whole move is refused with the existing `NOTICE_MOVE_REFUSED` and nothing moves. It is not clamped to a shorter step.
- Ctrl/Cmd/Alt+arrow behave as today (the earlier branches return first).

### 47.3 Confirm large deletes (item 10) (P3.2-T6)

`ui/src/canvas/deleteGuard.ts` (new):

```ts
/** Objects a Delete of the current selection would remove: components + junctions + pipes, including pipes removed because they were attached. */
export function deleteCount(doc: SystemDescription, ids: readonly string[]): number   // = size(doc) − size(deleteObjects(doc, ids))
export function deleteConfirmText(n: number): string   // `Delete ${n} objects? You can undo this with Ctrl+Z.`
/** The Delete command: asks first when confirmDeletes && count > confirmDeleteOver; cancelling changes nothing. */
export function deleteSelectionGuarded(): void
```

- `deleteSelectionGuarded` reads `useFluidStore.getState()` and computes `deleteCount(s.doc, selectedObjectIds(s))`. If confirmation is on and the count is greater than N, it asks `window.confirm(deleteConfirmText(count))`. On cancel it returns with no state change: `doc`, `selection`, `segments`, history and notice are all unchanged. Otherwise it calls `s.deleteSelection()` (one undo step, as today).
- Call sites: `keyboard.ts` (Delete/Backspace), `Inspector.tsx` (`Details` and `MultiView` Delete buttons) and `SameTypeView.tsx` (Delete button).
- "More than N" counts every object that disappears. With N = 5, deleting 5 objects never asks, and deleting 6 asks.
- Cut (Ctrl/Cmd+X) is not guarded (Q-P3.2-4). The pipe tool, layout cuts and undo are not deletes.

---

## 48. Units (SPEC R18, P3.2-7)

### 48.1 Conversion module `ui/src/units/units.ts` (P3.2-T2, new)

```ts
export type UnitSystem = 'ip' | 'si'
export type Decimals = 'standard' | 0 | 1 | 2 | 3
export type Quantity = 'temp' | 'deltaT' | 'load' | 'massFlow' | 'volFlow'

export const KW_PER_BTU_HR   = 1055.05585262 / 3_600_000    // International Table BTU (exact J); = 2.930710701722222e-4
export const KG_S_PER_LB_HR  = 0.45359237 / 3600            // avoirdupois pound (exact)
export const L_S_PER_GPM     = 3.785411784 / 60             // US gallon = 231 in³ (exact)

export const UNIT_LABEL: Record<UnitSystem, Record<Quantity, string>>
//   ip: temp 'F',  deltaT 'F', load 'BTU/hr', massFlow 'lb/hr', volFlow 'GPM'      (today's labels)
//   si: temp '°C', deltaT 'K', load 'kW',     massFlow 'kg/s',  volFlow 'L/s'
export const STANDARD_DECIMALS: Record<UnitSystem, Record<Quantity, number>>
//   ip: temp 1, deltaT 1, load 0, massFlow 0, volFlow 2                               (today's formatting)
//   si: temp 1, deltaT 1, load 2, massFlow 3, volFlow 3

export function fromIP(q: Quantity, ip: number, system: UnitSystem): number
export function toIP(q: Quantity, shown: number, system: UnitSystem): number
export function formatNumber(v: number, decimals: number): string                       // en-US grouping, '–' if not finite, never '-0'
export function formatQuantity(q: Quantity, ip: number, system: UnitSystem, decimals: Decimals): string   // number only
export function formatQuantityUnit(q: Quantity, ip: number, system: UnitSystem, decimals: Decimals): string // `${n} ${label}`
export function inputText(q: Quantity, ip: number, system: UnitSystem): string          // 48.3
export function parseInput(q: Quantity, text: string, system: UnitSystem): number | null // 48.3: IP value or null
```

**Exact conversions.** In IP, `fromIP` and `toIP` return their argument unchanged.

| Quantity | IP → SI | SI → IP |
|---|---|---|
| temperature | °C = (F − 32) × 5 / 9 | F = °C × 9 / 5 + 32 |
| temperature difference (dT) | K = ΔF × 5 / 9 | ΔF = K × 9 / 5 |
| load | kW = BTU/hr × `KW_PER_BTU_HR` | BTU/hr = kW / `KW_PER_BTU_HR` |
| mass flow | kg/s = lb/hr × `KG_S_PER_LB_HR` | lb/hr = kg/s / `KG_S_PER_LB_HR` |
| volumetric flow | L/s = GPM × `L_S_PER_GPM` | GPM = L/s / `L_S_PER_GPM` |

The engine's own constants agree: `KJ_PER_KG_PER_BTU_LB = 2.326` = 1055.05585262 J / 0.45359237 kg, and `GAL_PER_FT3 = 7.4805…` = 1728 / 231. Reference values for the tests: 32 F → 0 °C; 212 F → 100 °C; 180 F → 82.2222… °C; −40 F → −40 °C; ΔT 18 F → 10 K; 10,000 BTU/hr → 2.930710701722… kW; 3,600 lb/hr → 0.45359237 kg/s; 60 GPM → 3.785411784 L/s.

### 48.2 Display

`formatQuantity` = `formatNumber(fromIP(q, ip, system), decimals === 'standard' ? STANDARD_DECIMALS[system][q] : decimals)`. In IP with `'standard'` the output equals today's `format.ts` output for every value (a test checks this against `formatMassFlow`/`formatGpm`/`formatTemp`/`formatLoad`). P3.2-T7 makes `format.ts` use `formatNumber` and removes its private `fixed`.

Where SI shows (P3.2-7, "everywhere values appear"):

| Place | Task |
|---|---|
| result cards, pipe labels (`resultLines`, `pipeLabel`) | P3.2-T7 |
| Inspector Results rows (`ObjectResults` through `resultRows`) | P3.2-T7 |
| Inspector input fields and their labels: "Supply temperature (°C)", "Load (kW)", "Design dT (K)" (IP labels unchanged) | P3.2-T4 |
| Inspector field validation messages | P3.2-T4 |
| issue messages (Issues panel, Inspector Issues, node and pipe tooltips) | P3.2-T4 |

### 48.3 Input (P3.2-T4)

- `inputText(q, ip, 'ip')` = `String(ip)` (today's draft). `inputText(q, ip, 'si')` = `fromIP` rounded to **4 decimals** with trailing zeros and a trailing point removed, with no grouping. For example 180 F gives `82.2222`, 10,000 BTU/hr gives `2.9307` and dT 20 F gives `11.1111`.
- `parseInput(q, text, system)`: trim; empty or `Number(text)` not finite → null; else `toIP(q, Number(text), system)`. There is no rounding (K12), so typing `80` °C stores `176`, `10` K stores `18` and `3` kW stores `3 / KW_PER_BTU_HR`.
- `NumberField` (`Inspector.tsx`) and `MultiNumberField` (`SameTypeView.tsx`) start with `inputText(...)` as the draft, commit `parseInput(...)` through `validateField`, and compare `parseInput(draft) === value` in the "follow external changes" effect. They keep the draft text as typed while the object stays selected ("inputs keep the precision the user typed"). *(Amended by Part 6, 63.5: the commit now happens on Enter or blur only, never per keystroke; see 48.7.)*
- The Inspector keys `Details` and `SameTypeView` on `units` as well (`${id}:${revision}:${units}`). A unit switch therefore re-syncs every draft to the new units, drops any invalid draft and clears its `invalidFields` entry (the existing unmount cleanup).
- Viewing a value in SI never commits anything. A commit happens only from an `onChange`, as today. *(Amended by Part 6, 63.5: a commit happens only on Enter or blur, 48.7.)*

### 48.4 Validation limits in each unit system (P3.2-T4)

`validation.ts`: `validateField(field, text, system: UnitSystem = 'ip')` parses with `parseInput` for the field's quantity (`supply_temp_f` → temp, `load_btu_hr` → load, `dt_f` → deltaT) and checks the **IP value** against the existing IP rules:

| Field | Rule (IP value) | IP message (unchanged) | SI message |
|---|---|---|---|
| any | finite number | `Enter a number.` | `Enter a number.` |
| `load_btu_hr`, `dt_f` | > 0 | `Must be greater than 0.` | `Must be greater than 0.` |
| `supply_temp_f` | 32 ≤ v ≤ 250 | `Must be between 32 and 250 F.` | `Must be between 0 and 121.1 °C.` |

- The SI limits are `fromIP` of the IP limits, printed with 1 decimal and a trailing `.0` removed. They are not separate constants.
- Before the range check, an IP value within 1e-9 of 32 or 250 is snapped to that limit **in both unit systems**, so the round-off of a converted boundary is never refused. In IP this also stores, for example, 250.0000000001 as 250. *(Amended by Part 6, 63.3: the original text did not say which systems the snap applies to. This states what P3.2-T4 built, Option A of Q-P3.2-11, which the owner confirmed on 2026-12-07.)*
- 121.1 °C (249.98 F) is accepted, 121.12 °C (250.016 F) is refused and 0 °C (32 F exactly) is accepted. The committed value is the snapped IP value.

### 48.5 Issue messages (`units/messages.ts`, P3.2-T2; wired in P3.2-T4)

```ts
/** IP: returns `message` unchanged (same string). SI: every quantity token rewritten by the rules below. */
export function messageInUnits(message: string, system: UnitSystem): string
```

Engine messages are free text (no structured values), so the rewrite is lexical. A token is a number `-?\d+(\.\d+)?`, preceded by the start, a space or `(`, followed by one space and a unit `F`, `BTU/hr`, `lb/hr` or `GPM`, and then a space, `.`, `,`, `)` or the end. The rules are applied in this order:
1. **Ranges.** `A to B F` and `A..=B F` (both absolute temperatures) become `A′ to B′ °C` and `A′..=B′ °C`.
2. **Temperature differences.** An `F` token is ΔT (→ K) when the text right before its number ends with `dT of `, `dT is ` or `dT must be a number greater than `, or when the token is followed by ` entered`. Every other `F` token is an absolute temperature (→ °C).
3. `BTU/hr` → kW, `lb/hr` → kg/s, `GPM` → L/s.
4. **`(got N)`.** A unit-less `(got N)` right after a converted token is converted as the same quantity and gets its unit: `(got 126.7 °C)`.

Numbers are printed with `STANDARD_DECIMALS.si` (the Decimal places preference applies to result values only, Q-P3.2-6). The tests cover every value-quoting engine template (file:line as of main 8541076):

| Engine source | Template (values) | Kinds |
|---|---|---|
| `flow.rs:257` flow_conflict | `needs {x} lb/hr while … sets {y} lb/hr` | mass flow ×2 |
| `flow.rs:224` internal | `was given a flow of {f} lb/hr` | mass flow |
| `flow.rs:424`, `orient.rs:1106` zero_flow | `the solved flow is {f} lb/hr` | mass flow |
| `orient.rs:1125` reverse_flow | `needs {f} lb/hr to run backwards` | mass flow |
| `orient.rs:247`, `validate.rs:212` invalid_parameter | `from 32 to 250 F (got {t})` | range °C, got °C |
| `orient.rs:260`, `validate.rs:225` invalid_parameter | `greater than 0 BTU/hr (got {l})` | kW, got kW |
| `orient.rs:272`, `validate.rs:237` invalid_parameter | `design dT must be a number greater than 0 F (got {d})` | K, got K |
| `solve.rs:111` temperature_out_of_range | `inlet of {a} F and a dT of {d} F the outlet would be {b} F, outside the supported 32 to 250 F range` | °C, K, °C, range °C |
| `solve.rs:130` invalid_parameter | `load {l} BTU/hr with a dT of {d} F` | kW, K |
| `solve.rs:354` source_load_reversed | `{did} {q} BTU/hr of heat … return water is {a} F against a supply of {b} F` | kW, °C, °C |
| `solve.rs:421` series_dt_adjusted | `actual dT is {a} F instead of the {d} F entered` | K, K |
| `thermal.rs:134` temperature_out_of_range | `outside the supported 32 to 250 F range … within 32 to 250 F` | range °C ×2 |
| `water.rs:24` (inside an internal error) | `(32..=250 F)` | range °C |

Wiring (K13): `results/issues.ts` adds `useShownResult(): CalculationResult | null`, which is the store's `result` with `message` rewritten on every error and warning, memoized on `[result, units]`. Its `results` map and every other field keep their references, so result numbers and card identity do not change. In IP it returns the store's `result` reference itself. `useObjectResult` uses it (this covers node tooltips and the Inspector's Issues list). `IssuesPanel` and `PipeView` read `useShownResult()` instead of `s.result`. `issueTooltip`, `OPEN_END_MESSAGE` and the drawing group (no values) are unchanged.

### 48.6 What never changes

The `doc`, the autosave `fluid.drawing.v2`, a saved file, the clipboard, the history and the `POST /api/v1/calculate` body are identical in IP and SI. Switching units changes only text. Switching back to IP shows the stored values exactly as before (P3.2-7).

### 48.7 Typed Inspector fields commit on Enter or blur (owner decision, 2026-12-07; amended by Part 6, 63.5)

The owner's words: "Save fields only after hitting enter or clicking off the field." Card t_67a784a1 builds it (`ui/src/inspector/**`, test `inspector/commitOnEnterBlur.test.tsx`). It replaces the commit from `onChange` in 48.3 and the live commit per keystroke of E17. It covers every typed Inspector field (numbers, names and other text) in the single-object view, `SameTypeView` and the multi view.

- **Draft only while typing.** Typing or deleting changes only the field's draft. `doc` and the history stay unchanged until the draft is committed, so typing `130` °C never stores 1 or 13 on the way.
- **Commit.** **Enter** commits, and so does **blur** (focus leaving the field for any reason: the canvas, another field, the toolbar or Calculate). A valid draft stores only its final value (converted from SI by 48.3) as **one** undo step. A value equal to the stored one adds no history entry.
- **Invalid draft.** It is never stored, and the stored value stays as it was. The 48.4 message shows, Calculate stays disabled while it is present, and after blur the draft and its message stay visible so the user can fix them.
- **Esc** in a field reverts the draft to the stored value and clears its message. It does not also trigger the canvas Esc.
- **Right object.** A blur caused by selecting another object commits to the object that was being edited. Calculate commits a pending valid draft first, so the calculation uses it.
- **Unchanged.** Selects, checkboxes, radio and picture groups still apply at once. The multi-edit "mixed" state, the 48.4 limits and messages, and the Preferences dialog are unchanged. E17's coalescing stays, but each commit is now a single step anyway.
- **Later phases.** Every new typed Inspector field follows this rule (for example the Part 6 fields of V2.1-T11).

---

## 49. Files, waves, CI gate and tests (Phase 3.2)

### 49.1 File ownership

```
P3.2-T1  ui/src/prefs/prefs.ts (NEW)
P3.2-T2  ui/src/units/units.ts (NEW)  ui/src/units/messages.ts (NEW)
P3.2-T3  ui/src/prefs/PreferencesDialog.tsx, PrefsButton.tsx, ResultsToggle.tsx, LayoutPicker.tsx, prefs.css (NEW)
         ui/src/App.tsx (mount + bindPrefsCss)  ui/src/App.css (toolbar spacing only)
         ui/src/canvas/gestures.ts (isEditableTarget selector only)  ui/src/model/layout.ts (export nextLayout only)
P3.2-T4  ui/src/inspector/validation.ts, Inspector.tsx (NumberField, keys), SameTypeView.tsx (MultiNumberField)
         ui/src/results/issues.ts (useShownResult)  results/IssuesPanel.tsx (1 line)  canvas/PipeLayer.tsx (1 line: calc source)
P3.2-T5  ui/src/canvas/canvas.css (.node-result, .pipe-label font-size; .node-label; .node-name max-width)
         canvas/nodes/ComponentNode.tsx, canvas/nodes/JunctionNode.tsx, canvas/PipeLayer.tsx (render condition)
         canvas/resultText.test.tsx (the two forced assertions of 46.1)
P3.2-T6  ui/src/canvas/keyboard.ts  canvas/Canvas.tsx (Background condition)  canvas/deleteGuard.ts (NEW)
         inspector/Inspector.tsx, inspector/SameTypeView.tsx (Delete buttons only)
P3.2-T7  ui/src/results/format.ts  results/ObjectResults.tsx  canvas/nodes/ComponentNode.tsx, JunctionNode.tsx,
         canvas/PipeLayer.tsx (result text call sites only)
P3.2-T8  ui/src/model/ops.ts (addObject)  ui/src/store.ts (addObject signature)  canvas/place/placeTool.ts
         canvas/place/GhostLayer.tsx
P3.2-T9  docs/OWNER_GUIDE.md
```

### 49.2 Waves (at most two cards at once; the two cards of a wave share no file)

| Wave | Cards | Why this order |
|---|---|---|
| 1 | P3.2-T1 ‖ P3.2-T2 | pure modules, no dependency between them |
| 2 | P3.2-T3 ‖ P3.2-T4 | T3 needs T1; T4 needs T1 and T2. Files are disjoint. |
| 3 | P3.2-T5 ‖ P3.2-T6 | T5 needs T3 (`bindPrefsCss` in App) and T4 (PipeLayer, file order). T6 needs T3 and T4 (Inspector files, file order). Files are disjoint. |
| 4 | P3.2-T7 ‖ P3.2-T8 | T7 needs T5 (node files, PipeLayer) and T2. T8 needs T5 (`.node-label`) and T3. Files are disjoint. |
| 5 | P3.2-T9 | the guide describes the finished behaviour |

Hotspots, sequenced by the waves: `PipeLayer.tsx` (T4 → T5 → T7, one small region each), `ComponentNode.tsx`/`JunctionNode.tsx` (T5 → T7) and `Inspector.tsx`/`SameTypeView.tsx` (T4 → T6). A card that finds it needs a file outside its list flags it on its card and does not edit it.

### 49.3 CI gate (owner, unchanged)

Each code task is mergeable only with green **`ci`** and **`portability (windows)`** on the PR's **exact head**. `portability (macos)` is ignored. Workflows are unchanged. P3.2-T9 is docs only, so CI skips it (`paths-ignore`), and it is checked by review and the tester's walkthrough.

### 49.4 Tests

- New behaviour gets new test files beside its module. Existing tests must pass **unedited**, except for the two assertions named in 46.1 (P3.2-T5). In particular: `theme/theme.test.ts`, `results/format.test.ts` (the default output is today's), `results/results.test.tsx`, `canvas/canvas.test.tsx` (the background is present by default), `canvas/keyboard.test.tsx`, `canvas/place/place.test.tsx`, `canvas/nodes/markers.test.tsx`, `canvas/pipeRendering.test.tsx`, `inspector/*.test.tsx` (IP labels and messages are unchanged) and every `*.tester.test.ts(x)`.
- Every UI test that changes a preference resets it in `afterEach` (`resetPreferences()` and `localStorage.clear()`), so test order does not matter.
- Tester `*.tester.test.ts(x)` files beside a module on the task's Files list are allowed under the PR #42 ruling (section 39.3). Real-browser scripts, screenshots and reports go under `docs/tasks/<card>/`.
- **Interim gaps (not defects):** after P3.2-T3 some dialog controls store values that only later cards apply. Show results and the text sizes take effect with T5, units input and messages with T4, grid, nudge and delete with T6, card values, decimals and SI result values with T7, and the default layout with T8. Assessors check only each card's own criteria.
- **Dependencies:** none new (K17).

---

## 50. Risks and open questions (Phase 3.2)

### 50.1 Open questions

Each has a default that this plan implements unless the owner says otherwise:

| # | Question | Default |
|---|---|---|
| Q-P3.2-1 | SPEC R16.5 sets the label range to 8–16 pt with a default of "the size labels have at zoom 1 today". Today that is 10 px = **7.5 pt**, which is below the range. | Default **8 pt** (10.67 px), the in-range value nearest today's size. The other option is to widen the range to 7.5–16 in 0.5 steps. |
| Q-P3.2-2 | R16.3 lists "load" as an example card value, but cards do not show load today. Adding it with "default all on" would change every default card. | Three checkboxes: Mass flow, Flow, Temperature. Load stays in the Inspector Results. |
| Q-P3.2-3 | R16.7 says "grid dots", but the canvas grid is drawn as lines. | Keep lines. The control is "Show grid" and hides or shows that grid. |
| Q-P3.2-4 | Does "deleting more than N objects" include Cut (Ctrl/Cmd+X)? | No. Only Delete/Backspace and the Inspector Delete buttons. Cut keeps the objects on the clipboard. |
| Q-P3.2-5 | Two open tabs. | Preferences are read at load. There is no live sync, and the last write wins. |
| Q-P3.2-6 | Does Decimal places apply to numbers inside issue messages? | No. It applies to result values (canvas and Inspector Results), as R16.4 says. IP messages are shown verbatim, and SI messages use the standard SI decimals. |
| Q-P3.2-7 | Cmd+, on macOS may be taken by the browser before the page sees it (Firefox opens its own settings). | Accepted. The gear always works, and Ctrl+, works on Windows and Linux. The tester checks Chromium on Linux. macOS is not gated (owner). |
| Q-P3.2-8 | SI input fields show a stored IP value converted to SI, for example 180 F as 82.2222 °C. | 4 decimals, trailing zeros removed. The text the user types is kept while the object stays selected. |
| Q-P3.2-9 | Shift+arrow by N moves as one move by N (like a drag), not N single presses. With selected segments the two can differ (a jog made by the first press moves again). | As designed (K14). It is one undo step and follows R10 as a drag does. |
| Q-P3.2-10 | Constant-size component labels are taller than the 40 px box when zoomed out (at zoom 0.5) and overlap the top and bottom markers. | Accepted, like Q-P3.1-1. Names are cut at the box width, and the text does not catch clicks. |
| Q-P3.2-11 | (Added by Part 6, 63.3.) Does the 48.4 snap of 1e-9 apply only to converted SI input? | **Closed (owner, 2026-12-07): Option A.** The snap applies in both systems, as built. No code change. |

### 50.2 Risks

- **Engine message wording.** `messages.ts` depends on the engine's phrasing. If an engine message changes, the SI view shows its IP number unchanged (wrong unit, but nothing breaks). Mitigation: the 48.5 table is a test fixture with file:line references, and the owner guide states the limitation.
- **User names inside messages.** A component name containing for example `20 F` is rewritten too. This is cosmetic and accepted.
- **Text sharpness** under the nested scale for labels at large sizes. The 36.2 fallback is pre-approved for `.node-label` as well (font-size and padding scaled by `var(--result-scale)` instead of `scale()`), with the same measured size.
- **Toolbar width.** The toolbar gains two buttons (Show results, gear) in a 48 px `overflow: hidden` bar. The tester checks every control is visible and clickable at a 1280 px wide window.
- **Focus trap edge cases.** Disabled controls (the N select while confirmation is off) are skipped by the focusable query (`:not([disabled])`). The tester checks Tab and Shift+Tab wrap in a real browser.

---

## 51. Phase 3.2 task list

Legend:
- No task needs **owner approval before merge**. All are UI-only and reversible. There is no contract, data or schema change, no credentials and no network access. The new browser key `fluid.preferences.v1` holds only view and editing preferences.
- "Files" lists the only files a task may create or edit, plus new test files beside them. Tester evidence goes under `docs/tasks/<card>/`. Tester test files follow 39.3.
- Every code task must be green on `ci` and `portability (windows)` on its exact head, and must pass `npm run lint && npm run typecheck && npm test && npm run build` (section 49.3).
- Precondition for all: PR #53 (P3.1-T1) is merged.

| Wave | Task | Depends on |
|---|---|---|
| 1 | P3.2-T1 Preferences store | – |
| 1 | P3.2-T2 Units conversion module | – |
| 2 | P3.2-T3 Preferences dialog, gear, Ctrl/Cmd+, and toolbar Show results | T1 |
| 2 | P3.2-T4 Units: Inspector input and issue messages | T1, T2 |
| 3 | P3.2-T5 Canvas text: result text size, component label size, Show results | T3, T4 |
| 3 | P3.2-T6 Editing: Shift+arrow step, confirm large deletes, grid | T3, T4 |
| 4 | P3.2-T7 Result values: card values, decimal places, SI results | T2, T5 |
| 4 | P3.2-T8 Default connector layout for new components | T3, T5 |
| 5 | P3.2-T9 Owner guide and traceability (docs only) | T1–T8 |

---

### P3.2-T1: Preferences store

- **Depends on:** none
- **Build:** section 44.1–44.2: `prefs/prefs.ts` with the exact names of 44.1, `readPreferences`, `isValidPref`, `usePrefs` (`setPref`), `resetPreferences` (including `useTheme.getState().setPreference('system')`) and `bindPrefsCss`. No UI.
- **Files:** `ui/src/prefs/prefs.ts` (new), new test `ui/src/prefs/prefs.test.ts`.
- **Acceptance criteria:**
  1. **Defaults:** `readPreferences(null)` deep-equals `DEFAULT_PREFERENCES`, which is exactly the 44.1 defaults (resultTextPt 10, labelTextPt 8, nudgeStep 5, confirmDeleteOver 5, decimals `'standard'`, units `'ip'`, all booleans as listed, `defaultLayout` equal to `DEFAULT_LAYOUT`).
  2. **Validation (44.2), one test row per case:** for every field, a wrong type, an out-of-range or non-integer number (7, 17, 9.5, `"10"`) and an unknown enum value each give that field's default while the other fields keep their valid stored values. A `cardValues` with one bad sub-field keeps the other two. Unparsable JSON, `null`, an array, a number and a string each give all defaults. Unknown keys are ignored.
  3. **Persistence:** `setPref` writes the complete object under `fluid.preferences.v1`, and a fresh module load (`vi.resetModules()` + re-import) reads it back. `setPref` with an invalid value changes neither the state nor the storage. When `getItem` throws the module loads defaults, and when `setItem` throws the state still updates.
  4. **Reset:** `resetPreferences()` restores every default in state and storage and sets the theme preference to `'system'`.
  5. **CSS binding:** `bindPrefsCss(el)` sets `--result-font: 10pt` and `--label-font: 8pt` at bind, updates them on `setPref('resultTextPt', 14)` and `setPref('labelTextPt', 12)`, and writes nothing after unsubscribe.
  6. **Isolation:** a `setPref` sequence leaves `useFluidStore`'s `doc`, `revision` and history references unchanged, and `fluid.drawing.v2` is not written.
  7. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
- **Tests required:** `prefs.test.ts` (criteria 1–6).

### P3.2-T2: Units conversion module

- **Depends on:** none
- **Build:** section 48.1, 48.2 (module part), 48.3 (`inputText`, `parseInput`) and 48.5 (`messageInUnits`). Pure: no React, no stores.
- **Files:** `ui/src/units/units.ts` (new), `ui/src/units/messages.ts` (new), new tests `ui/src/units/units.test.ts`, `ui/src/units/messages.test.ts`.
- **Acceptance criteria:**
  1. **Factors:** the 48.1 reference values hold (within 1e-12 relative, or exactly where 48.1 says exact). The three constants equal their defining expressions. In IP, `fromIP` and `toIP` return the argument unchanged (`Object.is`).
  2. **Round trip:** for 1,000 seeded random values per quantity in a physical range, `toIP(q, fromIP(q, v, 'si'), 'si')` equals `v` within 1e-12 relative.
  3. **Formatting:** `formatQuantity` with `'standard'` in IP equals `format.ts`'s `formatMassFlow`/`formatGpm`/`formatTemp`/`formatLoad` for a table of values (including 0, negatives, −0.04 → `0.0`, and 1,234,567.891). The SI standard decimals follow 48.1. Decimals 0–3 override in both systems. `formatQuantityUnit` appends `UNIT_LABEL`.
  4. **Input:** the `inputText` examples of 48.3 hold, and IP gives `String(v)`. `parseInput` returns null for `''`, `'  '`, `'abc'` and `'1e999'`, and returns the 48.3 IP values for `80` °C, `10` K and `3` kW.
  5. **Messages:** for every row of the 48.5 table, one rendered sample message (real engine wording, sample numbers) converts to its expected SI string. Every message is returned unchanged (`toBe`) in IP. A message without quantities is unchanged in SI. Ids such as `B1`, `CH2` or `P10` and percentages are never converted.
  6. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
- **Tests required:** `units.test.ts` (criteria 1–4), `messages.test.ts` (criterion 5).

### P3.2-T3: Preferences dialog, gear, Ctrl/Cmd+, and toolbar Show results

- **Depends on:** P3.2-T1
- **Build:** section 45 and 44.3.
  - `prefs/PrefsButton.tsx`, `prefs/PreferencesDialog.tsx`, `prefs/ResultsToggle.tsx`, `prefs/LayoutPicker.tsx` and `prefs/prefs.css` as in 45.1–45.4;
  - `App.tsx`: mount `<ResultsToggle/>` right after `<CalculateButton/>` and `<PrefsButton/>` after `<ThemeSwitch/>`, and call `bindPrefsCss(document.documentElement)` in a `useEffect`. No other change;
  - `App.css`: toolbar spacing for the two new buttons only;
  - `canvas/gestures.ts`: add `[aria-modal="true"]` to the `isEditableTarget` selector and update its doc comment. Nothing else;
  - `model/layout.ts`: `export` on `nextLayout`. Nothing else.
- **Files:** the four new `ui/src/prefs/*.tsx` files and `ui/src/prefs/prefs.css` (new), `ui/src/App.tsx`, `ui/src/App.css`, `ui/src/canvas/gestures.ts`, `ui/src/model/layout.ts`, new tests `ui/src/prefs/dialog.test.tsx`, `ui/src/prefs/resultsToggle.test.tsx`.
- **Acceptance criteria (jsdom, with `App` mounted unless stated):**
  1. **Open and close (P3.2-1):**
     - the gear (accessible name "Preferences") opens a `role="dialog"` named "Preferences" with `aria-modal="true"`, and focus is on its first control;
     - Ctrl+, and Meta+, open it, including while the Inspector name field has focus, and both call `preventDefault`;
     - Esc, the Close button and a click on `prefs-backdrop` each close it, and focus is then on the gear. A click inside the dialog does not close it (amended by Part 6, 63.3: was "pointer-down");
     - Tab from the last control goes to the first, and Shift+Tab from the first goes to the last.
  2. **Shortcuts blocked while open:** with a component selected, a pending placement and one history entry, pressing Delete, ArrowRight, Ctrl+Z, Ctrl+X, Ctrl+V and Esc with focus inside the dialog leaves `doc`, `selection`, `tool` and the history unchanged, and Esc closes only the dialog. `isEditableTarget` is true for a button inside `[aria-modal="true"]` and false for a button outside.
  3. **Controls:** every control of the 45.4 table exists with its accessible name and writes its preference (one assertion per control, read back from `usePrefs`). The N select is disabled while "Confirm large deletes" is off. The layout picker produces each of the 12 layouts through its controls, following `nextLayout`.
  4. **Agreement (P3.2-4):** the toolbar "Show results" button (`aria-pressed`) and the dialog checkbox always show the same value after a change on either side. The dialog's theme group and the toolbar's theme group show the same pressed option after a change on either side.
  5. **Reset:** after changing every preference and the theme, "Reset to defaults" restores `DEFAULT_PREFERENCES` and the theme `'system'`. Every control shows its default, and the dialog stays open.
  6. **No drawing effect:** across 1–5, `doc`, `revision` and the history references are unchanged, and `fluid.drawing.v2` is not written.
  7. **No regressions:** every existing test passes unedited. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  8. **Tester, real browser (Chromium):** P3.2-1 in the light and dark themes (gear, Ctrl+,, Esc, Close, outside click, Tab wrap, focus return, with screenshots); at 1280 px width every toolbar control is visible and clickable; the dialog fits and scrolls at a 1280 × 720 window.
- **Tests required:** `dialog.test.tsx` (criteria 1–3, 5, 6), `resultsToggle.test.tsx` (criterion 4).

### P3.2-T4: Units: Inspector input and issue messages

- **Depends on:** P3.2-T1, P3.2-T2
- **Build:** section 48.3, 48.4 and the 48.5 wiring.
  - `validation.ts`: `validateField(field, text, system = 'ip')` as in 48.4, with the 1e-9 snap;
  - `Inspector.tsx`: `NumberField` uses `inputText`/`parseInput`/`validateField(…, units)` and the unit labels of 48.2. `Details` and `SameTypeView` are keyed on `units` as well;
  - `SameTypeView.tsx`: the same changes in `MultiNumberField` (the mixed placeholder is unchanged);
  - `issues.ts`: `useShownResult()`, used by `useObjectResult`;
  - `IssuesPanel.tsx` and `PipeLayer.tsx` (`PipeView`'s `calc`): read `useShownResult()`. No other change in either file.
- **Files:** `ui/src/inspector/validation.ts`, `ui/src/inspector/Inspector.tsx`, `ui/src/inspector/SameTypeView.tsx`, `ui/src/results/issues.ts`, `ui/src/results/IssuesPanel.tsx`, `ui/src/canvas/PipeLayer.tsx`, new tests `ui/src/inspector/units.test.tsx`, `ui/src/results/messagesInUnits.test.tsx`.
- **Acceptance criteria:**
  1. **Input (P3.2-7):** in SI, a selected boiler at 180 F shows `82.2222` under "Supply temperature (°C)". Typing `80` makes `doc` hold `supply_temp_f: 176`. On a coil, `3` under "Load (kW)" stores `3 / KW_PER_BTU_HR` and `10` under "Design dT (K)" stores `18`. Each edit session is one undo step (coalesced as today). The same holds in the multi-edit view for two coils.
  2. **Limits (48.4):** in SI, `0` and `121.1` are accepted, while `-0.01`, `121.12` and `130` show `Must be between 0 and 121.1 °C.`, are not committed and disable Calculate. `0` kW and `0` K show `Must be greater than 0.` In IP every message and label is exactly as today.
  3. **Switching:** with an invalid SI draft, switching to IP re-syncs the field to the stored IP value, clears `invalidFields` and re-enables Calculate. Switching IP → SI → IP never changes `doc` (same reference) or the history.
  4. **Round trip and request:** after an SI edit, `drawingFileText` contains the expected IP number. With `fetch` mocked, Calculate on the same document sends a byte-identical request body in IP and in SI.
  5. **Messages:** with a result containing one sample of each 48.5 row, in SI the Issues panel, the Inspector Issues list, the node `title` and the pipe `<title>` show the converted text, and in IP they show the engine text verbatim. `useShownResult()` returns the store's `result` reference in IP.
  6. **No regressions:** every existing test passes unedited. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  7. **Tester, real browser:** P3.2-7 input part: switch to SI, edit the AC5 inputs in SI, Save to file and check the IP numbers in the file; switch back to IP and see the original values; capture the Calculate request bodies in IP and SI (DevTools/HAR) and show they are identical. Also produce an engine error that quotes values (for example a coil dT that drives the outlet out of range) and capture its SI text in the Issues panel and the tooltip.
- **Tests required:** `units.test.tsx` (criteria 1–4), `messagesInUnits.test.tsx` (criterion 5).

### P3.2-T5: Canvas text: result text size, component label size, Show results

- **Depends on:** P3.2-T3, P3.2-T4
- **Build:** section 46.1, 46.2 (canvas part) and 46.3.
  - `canvas.css`: the two `font-size` declarations of 46.1, the `.node-label` rule and the `.node-name` `max-width` of 46.2. No other rule changes;
  - `ComponentNode.tsx`: the `.node-label` wrapper, and the card rendered only when `result && showResults`;
  - `JunctionNode.tsx`: the card rendered only when `result && showResults`;
  - `PipeLayer.tsx`: the label `<text>` rendered only when `showResults`;
  - `canvas/resultText.test.tsx`: only the two assertions named in 46.1.
- **Files:** `ui/src/canvas/canvas.css`, `ui/src/canvas/nodes/ComponentNode.tsx`, `ui/src/canvas/nodes/JunctionNode.tsx`, `ui/src/canvas/PipeLayer.tsx`, `ui/src/canvas/resultText.test.tsx` (two assertions), new test `ui/src/canvas/prefsText.test.tsx`.
- **Acceptance criteria:**
  1. **CSS rule (unit, read as text):** `.node-result` has `font-size: var(--result-font, 10pt);`, `.pipe-label` has `font-size: calc(var(--result-font, 10pt) * var(--result-scale, 1));`, `.node-label` has exactly the 46.2 declarations, and `.component-node .node-name` has `max-width: calc(72px / var(--result-scale, 1));`. The other P3.1-T1 assertions in `resultText.test.tsx` pass unedited.
  2. **Label markup:** every component node has one `.node-label` containing `.node-type` and `.node-name` with today's text.
  3. **Show results (P3.2-2, P3.2-4)**, with `Canvas` on AC5 plus `AC5_RESULT`:
     - with `showResults` false there is no `.node-result` and no `text.pipe-label`, and the `pipe-arrow-*` count and the issue classes are unchanged;
     - back to true, the same cards and labels return (count and text);
     - `result`, `doc` and the history keep their references, and `fluid.drawing.v2` is not written;
     - after a doc edit, toggling and then Ctrl+Z undoes the edit, not the toggle.
  4. **No regressions:** every other existing test passes unedited (default on, default sizes). Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  5. **Tester, real browser (P3.2-3):**
     - with AC5 calculated, and result text set to 8, 10 and 16 pt in turn, every `.node-result` and `text.pipe-label` measures the chosen size (pt × 4/3 px ± 0.5) at zoom 0.5, 1 and 2 by the 36.4 formulas;
     - with component labels at 8, 12 and 16 pt, every `.node-label` measures the chosen size at the same zooms (HTML formula);
     - one theme for the full table and a zoom-1 re-check in the other theme, with a table in `TEST_REPORT.md` and screenshots;
     - Show results from the toolbar and from the dialog hides and shows all result text, and the setting survives a reload;
     - names are cut with an ellipsis inside the box at every zoom.
- **Tests required:** `prefsText.test.tsx` (criteria 1–3).

### P3.2-T6: Editing: Shift+arrow step, confirm large deletes, grid

- **Depends on:** P3.2-T3, P3.2-T4
- **Build:** section 47.2, 47.3 and 46.5.
  - `keyboard.ts`: the Shift step, and Delete/Backspace call `deleteSelectionGuarded()`;
  - `canvas/deleteGuard.ts` (47.3);
  - `Inspector.tsx` (`Details`, `MultiView`) and `SameTypeView.tsx`: the Delete buttons call `deleteSelectionGuarded`. No other change in these files;
  - `Canvas.tsx`: `<Background>` only when `showGrid`. No other change.
- **Files:** `ui/src/canvas/keyboard.ts`, `ui/src/canvas/deleteGuard.ts` (new), `ui/src/canvas/Canvas.tsx`, `ui/src/inspector/Inspector.tsx`, `ui/src/inspector/SameTypeView.tsx`, new tests `ui/src/canvas/nudgeStep.test.tsx`, `ui/src/canvas/deleteGuard.test.tsx`.
- **Acceptance criteria:**
  1. **Shift+arrow (P3.2-6):**
     - with `nudgeStep` 5, Shift+ArrowRight on a selected component moves it +5 x, adds exactly one history entry, and one Ctrl+Z restores the previous `doc`;
     - with steps 2 and 10 and all four directions, the move is step × direction;
     - plain arrows still move 1;
     - with a mixed selection (component + segments), the result equals `moveSelected(doc, sel, segs, {x: 5, y: 0})`;
     - a Shift move that would cross ±1,000,000 is refused as a whole with `NOTICE_MOVE_REFUSED` and `doc` unchanged;
     - Shift+arrow with nothing selected does nothing.
  2. **Delete guard (P3.2-6):**
     - `deleteCount` counts removed attached pipes (a component with 2 attached pipes gives 3, and a selected segment counts its pipe once);
     - with confirmation off, `window.confirm` is never called;
     - with N = 5, deleting 5 objects does not ask, and deleting 6 asks with `deleteConfirmText(6)`;
     - cancel leaves `doc`, `selection`, `segments` and the history unchanged (same references), and accept deletes as one undo step;
     - the same holds from Delete, Backspace and each of the three Inspector Delete buttons.
  3. **Grid:** `.react-flow__background` is present by default and absent with `showGrid` false. Placement at a grid point gives the same `doc` either way.
  4. **No regressions:** every existing test passes unedited. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  5. **Tester, real browser:**
     - Shift+arrow with steps 2, 5 and 10 on a component, a junction and a segment selection, with one Ctrl+Z after each;
     - delete confirmation on, with N = 2, from the keyboard and the Inspector, in cancel and accept cases;
     - grid on and off, both persisting across a reload.
- **Tests required:** `nudgeStep.test.tsx` (criterion 1), `deleteGuard.test.tsx` (criteria 2–3).

### P3.2-T7: Result values: card values, decimal places, SI results

- **Depends on:** P3.2-T2, P3.2-T5
- **Build:** section 46.4 and 48.2.
  - `format.ts`: the 46.4 API on `units.ts` (`formatNumber` replaces the private `fixed`). Today's exports keep their signatures and output;
  - `ObjectResults.tsx`: rows from `resultRows(r, useDisplayOptions())`. The Issues list is untouched;
  - `ComponentNode.tsx`, `JunctionNode.tsx`: lines from `resultLines(result, opts, cardValues)`, and no card when there are no lines;
  - `PipeLayer.tsx`: `pipeLabel(result, opts, cardValues)`, and no `<text>` when it is `''`. Nothing else in these three files.
- **Files:** `ui/src/results/format.ts`, `ui/src/results/ObjectResults.tsx`, `ui/src/canvas/nodes/ComponentNode.tsx`, `ui/src/canvas/nodes/JunctionNode.tsx`, `ui/src/canvas/PipeLayer.tsx`, new tests `ui/src/results/displayOptions.test.ts`, `ui/src/results/cardValues.test.tsx`.
- **Acceptance criteria:**
  1. **Formatting (unit):**
     - `resultLines` and `pipeLabel` with defaults equal today's output (`format.test.ts` passes unedited);
     - for each of the 8 checkbox combinations, a component, a junction and a pipe give the 46.4 lines in order, and all-off gives `[]` / `''`;
     - decimals 0–3 and `'standard'` in IP and SI give the expected strings for one component, junction and pipe result (a table);
     - `resultRows` always has every row of today's Inspector.
  2. **Canvas (P3.2-5):**
     - on AC5 + `AC5_RESULT`, unticking Flow removes the GPM line from every card and the GPM part from every label;
     - unticking all three removes every `.node-result` and `text.pipe-label`;
     - decimals 3 shows 3 decimals on every value, and SI shows `kg/s`, `L/s` and `°C`;
     - the Inspector Results section of a selected coil shows all five rows in every case, with decimals and units applied.
  3. **No drawing effect:** across 2, `doc`, history and `result` keep their references.
  4. **No regressions:** every existing test passes unedited. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  5. **Tester, real browser:**
     - P3.2-5 on AC5: each checkbox, decimals 0 and 3, and the Inspector Results unchanged in content;
     - P3.2-7 display part: SI on cards, labels and Inspector Results, with screenshots of the same drawing in IP and SI;
     - Calculate results in SI equal the IP results converted by the 48.1 factors (spot-check three values by hand in `TEST_REPORT.md`).
- **Tests required:** `displayOptions.test.ts` (criterion 1), `cardValues.test.tsx` (criteria 2–3).

### P3.2-T8: Default connector layout for new components

- **Depends on:** P3.2-T3, P3.2-T5
- **Build:** section 47.1, and the ghost part of 46.2.
- **Files:** `ui/src/model/ops.ts` (`addObject` only), `ui/src/store.ts` (`addObject` signature and pass-through only), `ui/src/canvas/place/placeTool.ts`, `ui/src/canvas/place/GhostLayer.tsx`, new test `ui/src/canvas/place/defaultLayout.test.tsx`.
- **Acceptance criteria:**
  1. **Model:**
     - `addObject(doc, 'coil', at, L)` stores `canonicalConnectors(L)` for each of the 12 layouts;
     - with `DEFAULT_LAYOUT` or no layout, the component has no `connectors` key and `JSON.stringify` of the doc equals today's;
     - a junction ignores the layout;
     - a placement whose layout would put a port spot past ±1,000,000 is refused (returns null) while the default layout at the same point is accepted, where such a point exists. Otherwise there is a control and a refusal at the edge.
  2. **Tool (P3.2-6):**
     - with `defaultLayout` `{sides: 'top', switched: true}`, placing a boiler, a chiller and a coil gives that layout, one undo step each;
     - the ghost's markers equal `markerPoints` for that layout, and the ghost has a `.node-label`;
     - pasting a copied default-layout component keeps no `connectors`, and pasting a copied `right` component keeps `right` whatever the preference;
     - changing the preference does not change `doc`.
  3. **No regressions:** every existing test passes unedited (`place.test.tsx`, `place.tester.test.tsx`, `ops` tests, layout tests). Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  4. **Tester, real browser:**
     - set three different defaults in the dialog and place each component type;
     - the ghost matches the placed component, and pipes attach to the new spots;
     - Save to file shows the `connectors` field only for non-default layouts.
- **Tests required:** `defaultLayout.test.tsx` (criteria 1–2).

### P3.2-T9: Owner guide and traceability (docs only)

- **Depends on:** P3.2-T1…T8
- **Build:** `docs/OWNER_GUIDE.md`:
  - a new section 17, "Phase 3.1 and 3.2: result text and preferences":
    - result text constant on screen (P3.1) and its size preference;
    - the toolbar Show results button and the gear / Ctrl+, (Cmd+, on macOS, which some browsers keep for themselves);
    - every preference with its range and default (the 45.4 table in owner words);
    - that preferences are stored in this browser only, not in files, not undone, and reset with Reset to defaults;
    - units: SI shows and accepts °C, K, kW, kg/s and L/s, the file stays IP, with the exact factors and the limits in both systems;
    - the 50.1 defaults the owner should know (8 pt labels, three card values, "Show grid", Cut not confirmed, Shift step = one move);
  - a new section 18, "Phase 3.1 and 3.2 traceability: P3.1-1…P3.1-3 and P3.2-1…P3.2-8": criterion → test files and tester folders, as in section 16;
  - section 5 ("Read the results"): the label sits beside the arrow, the text keeps its size when zooming, and card values and decimals can be chosen;
  - section 7.2 and 7.3: Shift+arrow step and the delete confirmation;
  - section 8: the theme is also in Preferences;
  - section 9.1: the `fluid.preferences.v1` key, and how to clear it;
  - section 12 (Limitations):
    - zoomed out, text covers more of the drawing;
    - SI issue messages depend on the engine's wording;
    - preferences do not sync between tabs.
- **Files:** `docs/OWNER_GUIDE.md` only.
- **Acceptance criteria:**
  1. Every SPEC item R15–R18 (1–11) and every P3.1 and P3.2 criterion is described or traced in sections 17–18, with the real test file names from the merged tasks and their `docs/tasks/<card>/` folders.
  2. Every instruction can be followed literally on a fresh clone (the P2-T17 and P3-T10 lessons). The tester follows sections 17 and 18 in a real browser and records each step in `TEST_REPORT.md`.
  3. The diff touches only `docs/OWNER_GUIDE.md` (plus tester evidence under `docs/tasks/<card>/`). The `check_docs_vs_workflow.sh` helper passes as in P3-T10.
- **Tests required:** none (docs only). The tester's walkthrough is the check.

---

## 52. Traceability: Phase 3.2 criteria → tasks

| SPEC | Automated (tasks) | Real-browser tester check |
|---|---|---|
| R15 dialog: gear, Ctrl/Cmd+,, Esc/Close/outside, focus, immediate, Reset, groups | P3.2-T3 (`dialog.test.tsx`) | P3.2-T3 |
| R15 browser storage, not in files, not undo, invalid → defaults | P3.2-T1 (`prefs.test.ts`); P3.2-T3 (no drawing effect) | P3.2-T4 (saved file), P3.2-T5 (reload) |
| R16.1 result text size 8–16 pt, constant on screen | P3.2-T1 (CSS var); P3.2-T5 (`prefsText.test.tsx`) | P3.2-T5 (measurement table) |
| R16.2 Show results = toolbar button | P3.2-T3 (`resultsToggle.test.tsx`); P3.2-T5 (render) | P3.2-T5 |
| R16.3 values on cards; Inspector keeps all | P3.2-T7 (`displayOptions.test.ts`, `cardValues.test.tsx`) | P3.2-T7 |
| R16.4 decimal places 0–3, default today's | P3.2-T2 (`units.test.ts`); P3.2-T7 | P3.2-T7 |
| R16.5 component label size, constant on screen | P3.2-T5 | P3.2-T5 |
| R16.6 theme = toolbar switch | P3.2-T3 (agreement test) | P3.2-T3 |
| R16.7 grid show/hide | P3.2-T6 (`deleteGuard.test.tsx` grid part) | P3.2-T6 |
| R17.8 default connector layout, ghost, paste keeps own | P3.2-T8 (`defaultLayout.test.tsx`) | P3.2-T8 |
| R17.9 Shift+arrow step, R4/R10, one undo step | P3.2-T6 (`nudgeStep.test.tsx`) | P3.2-T6 |
| R17.10 confirm large deletes, cancel changes nothing | P3.2-T6 (`deleteGuard.test.tsx`) | P3.2-T6 |
| R18.11 units: display, input, messages, limits; IP stored | P3.2-T2 (`units.test.ts`, `messages.test.ts`); P3.2-T4 (`units.test.tsx`, `messagesInUnits.test.tsx`); P3.2-T7 | P3.2-T4, P3.2-T7 |
| P3.2-1 dialog behaviour, both themes | P3.2-T3 | P3.2-T3 |
| P3.2-2 each item immediate, persists, no JSON/undo change, Reset, corrupt → defaults | P3.2-T1, P3.2-T3, P3.2-T5…T8 (each "no drawing effect" criterion) | P3.2-T3…T8 |
| P3.2-3 text and labels at chosen pt, zoom 0.5/1/2, ±0.5 px | P3.2-T5 (rule parts) | P3.2-T5 (36.4 formulas) |
| P3.2-4 toolbar and dialog agree | P3.2-T3 | P3.2-T3 |
| P3.2-5 card values and decimals; Inspector keeps all | P3.2-T7 | P3.2-T7 |
| P3.2-6 default layout, Shift step one undo, delete confirmation | P3.2-T6, P3.2-T8 | P3.2-T6, P3.2-T8 |
| P3.2-7 SI everywhere, round trip to IP, same request, back to IP | P3.2-T2, P3.2-T4, P3.2-T7 | P3.2-T4 (file, request), P3.2-T7 (display) |
| P3.2-8 unit tests, browser checks, CI, owner guide | all; section 49 gate | P3.2-T9 (guide walkthrough) |
| P3.1-1…P3.1-3 (Phase 3.1, with P3.1-T2 superseded) | P3.1-T1; P3.2-T3, P3.2-T5 (toggle) | P3.1-T1; P3.2-T5; P3.2-T9 (guide) |

---

# Part 6: v2 Phase 1, air side (sensible only)

Source: SPEC.md section "v2 Phase 1: air side (sensible only)" (R19–R24, owner decisions D1–D6, acceptance criteria V2.1-1…V2.1-9, open questions 1–4; R19.3, R21.2–R21.6 and V2.1-10 as amended by PR #77 and PR #82, section 67). Phase 3.2 is complete on main except P3.2-T9, which runs in parallel and edits only `docs/OWNER_GUIDE.md`. No Part 6 card touches that file except V2.1-T13, and V2.1-T13 starts only after P3.2-T9 is merged.

Section 53 gives the picture, section 54 the decisions, sections 55–58 the engine design, section 59 the schema and compatibility, section 60 the UI, section 61 attribution, section 62 the files, waves, CI gate and test strategy, section 63 the risks and open questions (including the owner's answers to the SPEC open questions, the two deferred Part 5 amendments and the amendments made after the owner's review), section 64 the tasks, section 65 traceability, section 66 the engine id pattern check (an amendment after the owner's review, task V2.1-T14), and section 67 rooms in series (transfer air) and the room airflow mode (owner decision of 2026-12-08, task V2.1-T15). Everything in Parts 1–5 still applies unless this part changes it.

**Owner review, 2026-12-07:** "For v2 all approved except 2. For which a coil should have a setable maximum flow, it can default to 2x design for now." Open question 2 is therefore answered by a new optional Air side coil input, the maximum water flow (L14, 57.5). Every other proposal of this part stands as approved. 63.5 lists the amendments made after the review.

Units in this part are IP unless stated. "lb/hr" is mass flow, "BTU/hr" is heat flow, "F" is temperature, "BTU/hr·F" is a thermal conductance (UA).

---

## 53. What changes, in one picture

```
 UI (one doc, one undo history)                               engine (one network core)
 ┌──────────────────────────────────────────┐               ┌───────────────────────────────────────────────┐
 │ toolbar: [Water | Airside]  view switch  │               │ parse v1 / v2 ──► today's path, result v2     │
 │                                          │  POST v3 doc  │ parse v3 ──► Drawing                          │
 │ doc v3 = water objects (as today)        │ ────────────► │   ├─ air network  (Medium::Air)               │
 │        + rooms, ducts, duct_nodes        │               │   │    sources = Air side coil air outlets    │
 │        + coil.airside {position}         │               │   │    loads   = rooms                        │
 │        + coil.parameters.coil_type       │               │   │    solve once (air does not need water)   │
 │                                          │               │   │    → each coil: m_air, T_air,in, Q        │
 │ viewDoc(doc, view)  ◄── lens ──►         │               │   └─ water network (Medium::Water)            │
 │ applyViewDoc(doc, view, edited)          │               │        sources = boilers, chillers            │
 │   Water view: components, nodes, pipes   │               │        loads   = Direct load coils (v1 rule)  │
 │   Airside view: rooms + coils (airside   │               │                + Air side coils: m_w from the │
 │     position), duct_nodes, ducts         │               │                  dry-coil port (inverse ε-NTU)│
 │ every Phase 2/3 editing tool works on    │  result v3    │        outer fixed-point iteration (as v1)    │
 │ the view doc unchanged                   │ ◄──────────── │   one graph / orient / flow / thermal / solve │
 └──────────────────────────────────────────┘               │   drycoil.rs: port of Buildings v14.0.0       │
                                                            │   DryCoilEffectivenessNTU (steady state)      │
                                                            └───────────────────────────────────────────────┘
```

---

## 54. v2 Phase 1 decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| L1 | **One network core, two media.** `engine/src/medium.rs` defines `enum Medium { Water, Air }`. The graph carries its medium, and orient, validate, flow, thermal and solve call `medium.enthalpy_btu_lb(t)` and the other property methods instead of `water::…`. No second copy of any step exists. | R19.1. An enum needs no generic parameters threaded through five modules, and the cost of one `match` per property call is negligible. |
| L2 | **Roles, not object types, drive the core.** A component is a *source* (fixes its outlet temperature) or a *load* (fixes its own mass flow from a flow rule). Boilers, chillers and Air side coil air outlets are sources. Direct load coils, Air side coils on the water side and rooms are loads (55.4). | R19.3 maps air objects onto the v1 roles. The flow and thermal solves already work this way, so the new objects reuse them as they are. |
| L3 | **Golden results first.** V2.1-T1 records today's `calculate_json` output for every existing fixture, byte for byte, before any engine change. Every later engine card must leave those files byte-identical. | R19.1 and V2.1-2: a refactor must not change a single number, and only a byte comparison proves that. |
| L4 | **v1 and v2 requests keep today's result (`version: 2`) byte for byte. v3 requests get `version: 3`.** | Existing callers, fixtures and tests see no change. The new result kinds exist only where the new request exists. |
| L5 | **Schema v3 adds three arrays (`rooms`, `duct_nodes`, `ducts`) and two coil fields (`airside`, `parameters.coil_type`).** The water part of a v3 document is a v2 document. | A v2 → v3 migration is additive, and the water network of a v3 document is exactly a v2 document, so L4 holds by construction. |
| L6 | **Duct junctions are the existing junction type in their own array** (`duct_nodes`), and ducts are the existing pipe type in their own array (`ducts`). There is no `medium` field. (SPEC open question 4.) | The array fixes the network, so a junction can never mix media, and no rule has to check it. The UI and the engine reuse the junction and pipe code unchanged. |
| L7 | **Ports keep the names `in` and `out` on both networks.** A pipe end `{id: "C1", port: "in"}` is the water inlet and a duct end with the same value is the air inlet. | The network that the pipe or duct belongs to says which port is meant. No new port names, and the Phase 3 connector code works unchanged. |
| L8 | **Air properties: `Buildings.Media.Air` as dry air** (constant cp = 1006 J/(kg·K), h = 0 at 0 °C), with **density from `Buildings.Utilities.Psychrometrics.Functions.density_pTX`** (ideal gas at 101,325 Pa, X_w = 0). Valid range 200–423.15 K (−99.67 to 302 F), the `Buildings.Media.Air` asserts. | R19.2 asks for ideal-gas density. `Buildings.Media.Air.density` itself returns a constant 1.2 kg/m³ (its gas law is ρ/ρ_stp = p/p_stp), and the Buildings library points to `density_pTX` for a temperature-dependent density. Density only affects CFM. |
| L9 | **The coil's water side uses the engine's water** (IAPWS-IF97 at 50 psia, cp at the inlet temperature), not `Buildings.Media.Water` (constant cp 4184 J/(kg·K)). The nominal cp is taken at the nominal entering water temperature. | One water model in the app (R19.1). The difference in C_w is at most 0.4 % between 32 and 250 F. Evaluating the nominal cp at the nominal EWT makes the coil reproduce its nominal capacity exactly (V2.1-5). |
| L10 | **The flow regime is fixed from the nominal condition**, as in Modelica's default (`use_dynamicFlowRegime = false`). | It is the library's own default behaviour, and it avoids switching equations during the iteration. |
| L11 | **Five configurations:** `parallel_flow`, `counter_flow` (default), `cross_flow_unmixed`, `cross_flow_water_mixed_air_unmixed`, `cross_flow_water_unmixed_air_mixed`. `ConstantTemperaturePhaseChange` is not offered. | These are the five that `PartialEffectivenessNTU` accepts. Its `else` branch asserts that the configuration is one of them, so Modelica itself rejects phase change for this model. |
| L12 | **`drycoil.rs` computes in SI (W/K, kg/s, K) internally,** exactly as the Modelica code. IP is converted at its API edge only. | The regularization constants (`delta = 1E-3`, `1E-10*dMin`, `0.1` in `regNonZeroPower`) then mean what they mean in Modelica, so the port can be compared line by line. |
| L13 | **Water flow for a load: bisection on [0, m_max].** Q(m_w) is non-decreasing (a test checks it on a fine grid), Q(0) = 0, and bisection needs only that. It stops when the bracket is ≤ 1e-14·m_max, or after 100 halvings. | It is deterministic and cannot diverge. At about 50 evaluations per coil per pass the cost is negligible. |
| L14 | **Maximum water flow is an Air side coil input** (owner decision, 2026-12-07, SPEC open question 2): the optional `parameters.max_water_gpm`, an **absolute** flow in GPM on the same basis as `nominal.water_gpm`. When it is absent the limit is **2 × the nominal water flow**. When present it must be > 0 and at least the nominal water flow. | The owner asked for a settable maximum flow with a 2 × design default. An absolute GPM is what a designer reads off a valve, pump or tube-velocity limit, it sits in the same unit as the nominal water flow, and it converts to L/s with the existing `volFlow` quantity. Leaving it absent keeps the default tied to the nominal flow, so editing the nominal flow moves the default with it, while a value the user typed stays put (57.5). |
| L15 | **Coupling: air first, once; then the water network with today's outer fixed-point iteration** (successive substitution on load flows, at most `MAX_ITERATIONS = 50` passes, converged when every load flow changes by less than `CONVERGENCE_TOLERANCE = 1e-10` relative). | Coils fix their leaving air temperature, so the air side never needs the water side (R23.2). The water side is then a v1 problem with one new flow rule, so the existing iteration and its constants apply unchanged. |
| L16 | **A coil that cannot reach its setpoint is clamped at m_max while the iteration runs.** The error is reported only if it is still clamped at the converged state. | An early pass can see a less favourable entering water temperature than the final one. The error should describe the solution, not an intermediate guess. |
| L17 | **Series rule:** two or more Air side coils in one water stream give `airside_coils_in_series` on each of them. A Direct load coil in series with anything keeps the v1 rule (`flow_conflict` beyond 0.5 %, `series_dt_adjusted` otherwise). | R23.4, read literally. The mixed case needs no new rule, because the v1 series rule already decides it. |
| L18 | **Six new error codes** (59.3). Everything else reuses an existing code with air wording (for example "Room R1 is not connected to any Air side coil" is `no_source`). | The contract grows only where the meaning is new. The UI already handles every reused code. |
| L19 | **The coil result keeps its v2 fields** (water side) and gains an `air_side` block when it is an Air side coil. Rooms, ducts and duct junctions get new kinds `room`, `duct`, `duct_junction`. | Water view cards read the same fields as today. Air values have one obvious place. |
| L20 | **The UI keeps one `doc` and one history.** The current view, each view's viewport and the other view's selection live in the store outside the history. A pure lens, `viewDoc(doc, view)` and `applyViewDoc(doc, view, edited)`, presents either network in today's `{components, nodes, pipes}` shape. | Undo covers both views (R20.1) for free. Every Phase 2/3 tool (place, pipe drawing, segments, moves, multi-select, connectors) works on the Airside view without a second implementation, which is what R20.5 asks for. |
| L21 | **Coils are placed only in the Water view.** A new coil's Airside position is its Water position. Direct load coils appear in the Airside view dimmed, with no air ports. | R20.2 and R20.3: every coil appears in both views, and a Direct load coil has no air side to connect. |
| L22 | **Id prefixes:** `R` rooms, `DJ` duct junctions, `D` ducts (existing: `B`, `CH`, `C`, `J`, `P`). New ids are checked against the whole document, not only the current view. | Ids stay unique across both networks, which the engine requires (`duplicate_id`), even for files written by hand. |
| L23 | **Autosave key `fluid.drawing.v3`.** It reads `v3`, then `v2`, then `v1` (migrating), and writes only `v3`. The old keys are left untouched. | An older build can still open its own key, so the change can be rolled back without losing a drawing. |
| L24 | **New coils default to Direct load** (SPEC open question 1; confirmed by the owner, 2026-12-07). | A coil placed on the water canvas works at once, as today. A new Air side coil would raise "no air flow" until the user draws its air side. |
| L25 | **Attribution:** a root `THIRD_PARTY_NOTICES.md` with the Modelica Buildings Library licence (verbatim from `Buildings/legal.html`, v14.0.0), and a comment on every ported function naming its Modelica class and file. | R22.6 and the BSD licence terms. |
| L26 | **Reference values come from an independent script** (`docs/reference/airside_ref.py`, `airside_ref_extra.py`, outputs beside them). Engine tests compare to them at 1e-6 relative, which is stricter than the SPEC's 0.5 %. | SPEC open question 3, confirmed by the owner (2026-12-07): hand calculation from the Modelica equations now; a Modelica-generated value can be added later (63.1). |
| L27 | No new runtime or dev dependency (Rust or npm). | Earlier parts' rule. The port is plain arithmetic, and the UI work reuses React Flow and zustand. |
| L28 | **A room needs |T_room − T_supply| ≥ 0.1 F** (`ROOM_MIN_DT_F`). Below that it gets `room_dt_too_small`. | R21.4 asks for a guard against an unbounded flow. 0.1 F is a numerical guard, not a design rule: it already means about 200 times the flow of a 20 F design. |
| L29 | **SI limit text is rounded inward** (lower limit up, upper limit down, 1 decimal). | −99.67 F is −73.15 °C, and the Part 5 rule would print `-73.2`, which is outside the range. Rounded inward it prints `-73.1`. Every existing limit text stays the same (0 and 121.1 °C). |

L30–L34 (the engine id check) are in 66.1. L35–L47 (rooms in series and the three room airflow modes) are in 67.1.

---

## 55. Engine: one network core, two media (R19)

### 55.1 Pipeline

```
calculate_json(json)
  probe version ─ 1 or 2 ─► today's path, unchanged (parse → orient → validate → iterate → result v2)
                │            (after V2.1-T5 it runs on the generic core with Medium::Water; output byte-identical)
                └─ 3 ──────► drawing::parse → Drawing
                             system::calculate(&Drawing)
                               1. structure: ids unique across all arrays; per-object parameters;
                                  pipe ends only on water objects, duct ends only on air objects
                               2. build two net::Network values (55.4), orient + validate each
                                  (structural errors of both networks reported together, then stop)
                               3. air network: iterate (rooms are loads) → AirSolution
                                  then coil checks: setpoint side, air flow (58.2)
                               4. water network: iterate (Air side coils are loads with the rated rule) → WaterSolution
                                  then clamp checks: capacity, water temperature (58.3)
                               5. result v3: every object of both networks, plus coil air_side blocks
```

Any error at a step ends the calculation with `status: "invalid"` and no numbers, as today.

### 55.2 `Medium` (V2.1-T2)

```rust
// engine/src/medium.rs
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Medium { Water, Air }

impl Medium {
    pub fn t_min_f(self) -> f64;                 // Water 32.0, Air −99.67
    pub fn t_max_f(self) -> f64;                 // Water 250.0, Air 302.0
    pub fn range_text(self) -> &'static str;     // "32 to 250 F", "-99.67 to 302 F" (messages)
    pub fn enthalpy_btu_lb(self, t_f: f64) -> Result<f64, OutOfRange>;
    pub fn temperature_from_enthalpy_f(self, h: f64) -> Result<f64, OutOfRange>;
    pub fn cp_btu_lb_f(self, t_f: f64) -> Result<f64, OutOfRange>;
    pub fn density_lb_ft3(self, t_f: f64) -> Result<f64, OutOfRange>;
    pub fn volumetric_flow(self, m_lb_hr: f64, rho_lb_ft3: f64) -> f64; // Water: GPM, Air: CFM
}
```

`Medium::Water` delegates to `water.rs`, which is **unchanged**. `Medium::Air` delegates to the new `air.rs`. These property functions (h, T(h), cp, ρ, range) are the only medium-specific code in the engine.

### 55.3 Air properties (`engine/src/air.rs`, V2.1-T2)

| Constant | Value | Source |
|---|---|---|
| `CP_J_KG_K` | 1006.0 | `Buildings.Utilities.Psychrometrics.Constants.cpAir` (used by `Buildings.Media.Air.dryair.cp`) |
| `CP_BTU_LB_F` | 1006.0 / 4186.8 = 0.240278972… | the engine's `KJ_PER_KG_K_PER_BTU_LB_F = 4.1868` |
| `R_J_KG_K` | 8.314510 / 0.0289651159 = 287.0525369… | `Modelica.Media.IdealGases.Common.SingleGasesData.Air`: `R_s = R_NASA_2002/Air.MM`, MSL 4.1.0 |
| `P_PA` | 101,325 | `Buildings.Media.Air.reference_p` (sea level, D6) |
| `T_REF_K` | 273.15 (h = 0 at 0 °C = 32 F) | `Buildings.Media.Air.reference_T` |
| `T_MIN_F`, `T_MAX_F` | −99.67, 302.0 (200 K and 423.15 K) | `Buildings.Media.Air.BaseProperties` asserts `T >= 200.0` and `T <= 423.15` |

Functions (US units in and out, `Err(OutOfRange)` outside −99.67…302 F, the same strict style as `water.rs`):

- `enthalpy_btu_lb(t) = CP_BTU_LB_F · (t − 32)`, from `Buildings.Media.Air.specificEnthalpy` with X_w = 0;
- `temperature_from_enthalpy_f(h) = 32 + h / CP_BTU_LB_F`, from `temperature_phX` with X_w = 0;
- `cp_btu_lb_f(t) = CP_BTU_LB_F`;
- `density_lb_ft3(t) = P_PA / (R_J_KG_K · (t_K)) · LB_FT3_PER_KG_M3`, from `Buildings.Utilities.Psychrometrics.Functions.density_pTX` with X_w = 0;
- `cfm_from_mass_flow(m_lb_hr, rho) = m / rho / 60`, added to `units.rs` beside `gpm_from_mass_flow`.

Humidity is ignored (sensible only, R19.2). Each function's doc comment names the Modelica source it follows.

Reference values (`docs/reference/airside_ref.out.txt`): cp = 0.240278972 BTU/(lb·F); R = 287.0525369 J/(kg·K); ρ(55 F) = 0.0770686979, ρ(60 F) = 0.07632718215, ρ(68 F) = 0.07516998645, ρ(75 F) = 0.07418584688 lb/ft³; h(55 F) = 5.526416356, h(75 F) = 10.3319958 BTU/lb.

### 55.4 Network roles (V2.1-T5 core, V2.1-T6 air, V2.1-T7 coupling)

`engine/src/net.rs` (new) holds the medium-neutral network that orient, validate, flow, thermal and solve consume: components (each with a role and the kind used in messages), junctions and links (pipes or ducts) with `a`/`b` ends. `graph::ComponentData` keeps its three existing variants with the same fields and gains the new ones:

| Network | Object | `ComponentData` | Role | Flow rule (load) or fixed outlet (source) | Thermal row (`thermal.rs`) |
|---|---|---|---|---|---|
| water | boiler, chiller | `Boiler`, `Chiller` (existing) | source | outlet T = supply | h = h_w(T_supply) |
| water | Direct load coil | `Coil {load_btu_hr, dt_f, mode}` (existing) | load | m = Q / \|h_w(T_in) − h_w(T_in ∓ dT)\| | h = h_in ∓ Q/m |
| water | Air side coil | `RatedCoil {coil: CoilIdx, mode}` (new) | load | m = water flow for Q from the dry-coil model (57.5) | h = h_in ∓ Q/m, with Q from the air side |
| air | Air side coil, air side | `CoilAirOutlet {setpoint_f}` (new) | source | outlet T = leaving-air setpoint | h = h_a(T_set) |
| air | room | `Room {load_btu_hr, setpoint_f, mode}` (new) | load | m = Q / \|h_a(T_room) − h_a(T_in)\| = Q / (cp·\|T_room − T_in\|) | heating room h = h_in − Q/m; cooling room h = h_in + Q/m |
| both | junction, duct junction | junction (existing) | mixing | — | h = Σ(m_i/M)·h_i |

- **Sign convention.** A heating room takes heat out of the air and a cooling room adds heat to it. These are the same signs as a heating and a cooling coil on the water side, so the existing `CoilMode` branches serve rooms unchanged.
- **Consistency.** At convergence the room's thermal row gives h_out = h_in ± Q/m = h_a(T_room) to round-off. The return air therefore leaves at the setpoint (R21.3), and a test checks this within 1e-9 F.
- **Shared helpers.** `ComponentData::is_source()`, `is_load()` and `load_btu_hr()` replace the matches on concrete variants inside flow, orient, thermal and `seed_temperature`. The only place that knows each load's flow rule is `required_flow` in `solve.rs`.
- **Amended by 67 (V2.1-T15).** A room has an airflow mode. The table's room row is the Calculated mode. A User airflow room needs m = airflow × ρ_a(T_in) × 60 and has the same thermal row. A Transfer room is not a load (`is_load()` is false): it fixes no flow, and only its thermal row applies its load (L44). `ComponentData::series_rule()` gives flow-setting rooms the must-match series rule, while water loads keep the v1 rule (67.2).
- **Errors in the right words.** Each component carries a `kind` (`Boiler`, `Chiller`, `Coil`, `Room`), and pipes and junctions carry `Pipe`/`Junction` or `Duct`/`Duct junction`. Messages are built from the kind and from `Medium::range_text`, so water messages stay byte-identical and air messages name rooms and ducts.

### 55.5 What stays byte-identical, and the only text that changes

- Every v1 and v2 request gives the same response bytes as main at `eba6d50`. The goldens of V2.1-T1 cover every fixture under `schema/examples/` (v1 and v2: valid, engine-invalid, invalid, results inputs, connectors). A unit test also runs the generic core on every existing `engine/tests` water case through the old entry points (`validate::validate`, `solve::calculate_with_max_iter`, `flow::solve_flows`), and those tests pass **unedited**.
- **One deliberate text change:** the `unsupported_version` message becomes "This engine understands system description versions 1, 2 and 3 …". It appears only for versions the engine rejects, so no existing drawing is affected. The tests that use version 3 as the unsupported example move to version 4 (59.6).

---

## 56. Room: steady-state MixingVolume (R21, V2.1-T6)

The Modelica reference is `Buildings.Fluid.MixingVolumes.MixingVolume` in steady state (`energyDynamics = SteadyState`), whose energy balance is `Buildings.Fluid.Interfaces.ConservationEquation`:

```
0 = Σ ports_H_flow + Q_flow,  ports_H_flow = semiLinear(m_flow, inStream(h), h_outflow)
```

- **Well mixed.** The outflow enthalpy is the volume's enthalpy, and pressure drop is zero.
- **One inlet, one outlet.** This gives m_in = m_out = m and m·(h_out − h_in) = Q_flow, where Q_flow is the heat added to the air: −load for a heating room and +load for a cooling room.
- **What fixes the flow.** The room's setpoint fixes h_out = h_a(T_room). Together with the balance this gives m = load / (cp·|T_room − T_supply|) (R21.3).
- **Room inputs:**

| Field | Rule (IP value) | Issue when broken |
|---|---|---|
| `parameters.mode` | `heating` or `cooling` | schema |
| `parameters.load_btu_hr` | finite, > 0 | `invalid_parameter` |
| `parameters.setpoint_f` | finite, −99.67…302 F | `invalid_parameter` |

- **Room errors.** These are raised by the room's flow rule, in each pass of the air iteration:
  - **Wrong side.** A cooling room needs T_supply < T_room, and a heating room needs T_supply > T_room. Otherwise it gets `setpoint_wrong_side` (field `parameters.setpoint_f`).
  - **Too close.** |T_room − T_supply| < 0.1 F gives `room_dt_too_small` (L28).
  - **No coil.** A room with no path to a coil gets `no_source` with air wording (58.2).

Results (`kind: "room"`): `mass_flow_lb_hr`; `cfm`, at the **supply** temperature (R21.5); `supply_temp_f` (the room's inlet duct temperature after mixing); `return_temp_f` (its outlet, equal to the setpoint); and `load_btu_hr` (the input).

**Amended by 67 (V2.1-T15).** Everything above is the **Calculated** airflow mode, the default. A room also has the optional inputs `parameters.airflow_mode` (`calculated`, `user` or `transfer`) and `parameters.airflow_cfm` (> 0, CFM at its supply temperature, used only in user mode). In **User airflow** mode, the room's flow is its airflow, and its return air is its resulting room temperature. In **Transfer** mode, the room fixes no flow: it carries the flow of its duct stream, and its return air is its resulting room temperature. Neither mode gets the wrong-side or too-close errors. When the result misses its setpoint by more than 0.5 F (0.28 K), the room gets the `room_setpoint_missed` warning. Rooms in series (transfer air), a Calculated room after Transfer rooms, and a stream whose rooms are all Transfer follow 67.2. The room result gains `airflow_mode`.

---

## 57. Rated dry coil: port of `DryCoilEffectivenessNTU` (R22, V2.1-T3)

### 57.1 Sources (Modelica Buildings Library v14.0.0, released 2026-10-05, uses MSL 4.1.0)

| Modelica class | File | Used for |
|---|---|---|
| `Buildings.Fluid.HeatExchangers.DryCoilEffectivenessNTU` | `Buildings/Fluid/HeatExchangers/DryCoilEffectivenessNTU.mo` | `UA = 1/(1/hA.hA_1 + 1/hA.hA_2)`, defaults `r_nominal = 2/3` (min 0, max 1), `n_w = 0.85`, `n_a = 0.8`, and `HADryCoil` with `waterSideTemperatureDependent = false`, `airSideTemperatureDependent = false` |
| `…BaseClasses.PartialEffectivenessNTU` | `…/BaseClasses/PartialEffectivenessNTU.mo` | nominal derivation (initial equations), `flowRegime_nominal`, `use_dynamicFlowRegime = false`, `eps = epsilon_C(...)`, `Q1_flow = eps*QMax_flow` |
| `…BaseClasses.PartialEffectiveness` | `…/BaseClasses/PartialEffectiveness.mo` | `C1_flow = abs(m1_flow)*cp(state_a1_inflow)`, `QMax_flow = CMin_flow*(T_in2 − T_in1)`, `delta = 1E-3` |
| `…BaseClasses.HADryCoil` | `…/BaseClasses/HADryCoil.mo` | `hA_nominal_w = UA_nominal*(r_nominal+1)/r_nominal`, `hA_nominal_a = r_nominal*hA_nominal_w`, `hA_1 = hA_nominal_w*regNonZeroPower(m1_flow/m_flow_nominal_w, n_w, 0.1)`, the same for air with `n_a` |
| `…BaseClasses.epsilon_C` | `…/BaseClasses/epsilon_C.mo` | smoothed CMin/CMax, Z, NTU, and the gains near zero flow |
| `…BaseClasses.epsilon_ntuZ` | `…/BaseClasses/epsilon_ntuZ.mo` | ε(NTU, Z) for each flow regime |
| `…BaseClasses.ntu_epsilonZ` | `…/BaseClasses/ntu_epsilonZ.mo` | NTU(ε, Z) for the nominal point |
| `Buildings.Fluid.Types.HeatExchangerConfiguration`, `HeatExchangerFlowRegime` | `Buildings/Fluid/Types.mo` | the enumerations and their order |
| `Buildings.Utilities.Math.Functions.regNonZeroPower`, `smoothMin`, `smoothMax`, `regStep` (also `Modelica.Fluid.Utilities.regStep`), `spliceFunction` | `Buildings/Utilities/Math/Functions/*.mo` | the regularizations, ported exactly |

In `DryCoilEffectivenessNTU`, stream 1 is **water** (`m1_flow`, `n_w`) and stream 2 is **air** (`m2_flow`, `n_a`). The port keeps this numbering in its comments.

### 57.2 Inputs (stored IP, R22.2)

| Field (`parameters.…`) | Meaning | Rule |
|---|---|---|
| `coil_type` | `"air_side"` | — |
| `mode` | `heating` or `cooling` | — |
| `leaving_air_temp_f` | leaving-air setpoint, the supply air temperature (D3) | −99.67…302 F |
| `nominal.capacity_btu_hr` | Q_flow_nominal, magnitude | > 0 |
| `nominal.water_gpm` | m1_flow_nominal as volume flow at `nominal.entering_water_temp_f` | > 0 |
| `nominal.air_cfm` | m2_flow_nominal as volume flow at `nominal.entering_air_temp_f` | > 0 |
| `nominal.entering_water_temp_f` | T_a1_nominal | 32…250 F |
| `nominal.entering_air_temp_f` | T_a2_nominal | −99.67…302 F |
| `configuration` | one of the five of L11 | — |
| `r_nominal` | air-to-water convective coefficient ratio | 0 < r ≤ 1 (Modelica `min=0, max=1`) |
| `n_w`, `n_a` | flow exponents | 0 < n ≤ 1 |
| `max_water_gpm` (**optional**) | maximum water flow for the setpoint solve (L14, 57.5), as volume flow at `nominal.entering_water_temp_f` (the same basis as `nominal.water_gpm`). Absent means 2 × `nominal.water_gpm`. | finite, > 0 when present |

Cross-field rules, with the message saying what to change:
- in heating, `entering_water_temp_f > entering_air_temp_f`; in cooling, `entering_water_temp_f < entering_air_temp_f` (field `parameters.nominal`);
- **`max_water_gpm ≥ nominal.water_gpm`** when present (field `parameters.max_water_gpm`): "Coil C1: its maximum water flow of 8.00 GPM is below its nominal water flow of 10.00 GPM. Enter at least the nominal flow, or clear the field to use 2 × nominal." A maximum below the rated flow means the coil could not run at its own rating point, which is almost always a stale value after the nominal flow was raised or a unit slip, so it is an input error. Equal is allowed.

The nominal effectiveness must be below what the configuration allows at the nominal Z (57.3).

### 57.3 Nominal derivation (once per coil, `RatedCoil::new`)

From `PartialEffectivenessNTU` (initial equations), in SI:

```
m_w,nom = water_gpm → lb/hr at ρ_w(T_w,nom) → kg/s        m_a,nom = air_cfm → lb/hr at ρ_a(T_a,nom) → kg/s
m_w,max = max_water_gpm → lb/hr at ρ_w(T_w,nom), or 2·m_w,nom if absent   (57.5; same density, so m_w,max/m_w,nom = max_water_gpm/water_gpm)
C1_nom = m_w,nom·cp_w(T_w,nom)      C2_nom = m_a,nom·cp_a           (L9: cp_w at the nominal EWT)
CMin_nom = min(C1_nom, C2_nom), CMax_nom = max(...), Z_nom = CMin_nom/CMax_nom
eps_nom = |Q_nom / ((T_w,nom − T_a,nom)·CMin_nom)|
flowRegime_nom: ParallelFlow, CounterFlow, CrossFlowUnmixed map directly;
  cross_flow_water_mixed_air_unmixed  → C1 < C2 ? CrossFlowCMinMixedCMaxUnmixed : CrossFlowCMinUnmixedCMaxMixed
  cross_flow_water_unmixed_air_mixed  → C1 < C2 ? CrossFlowCMinUnmixedCMaxMixed : CrossFlowCMinMixedCMaxUnmixed
NTU_nom = ntu_epsilonZ(eps_nom, Z_nom, flowRegime_nom)     UA_nom = NTU_nom·CMin_nom
hA_w,nom = UA_nom·(r+1)/r          hA_a,nom = r·hA_w,nom   (HADryCoil)
```

Validity check (`invalid_parameter`, field `parameters.nominal.capacity_btu_hr`): 0 < eps_nom < eps_max, where eps_max depends on the regime:

| Regime | eps_max |
|---|---|
| parallel flow | 1/(1+Z) |
| counter flow, cross flow unmixed | 1 |
| CMin mixed | 1 − e^(−1/Z) |
| CMin unmixed | (1 − e^(−Z))/Z |

The message quotes the largest capacity the coil can have at its nominal flows (eps_max·CMin·ΔT). For example, coil C as parallel flow at 200,000 BTU/hr gives "at most 181,910 BTU/hr" (`airside_ref_extra.out.txt`). Modelica asserts the same bound (`eps_nominal < 1`, and the `ntu_epsilonZ` asserts).

### 57.4 Operating point (`RatedCoil::operate`)

Inputs are m_w, m_a (lb/hr), T_w,in and T_a,in (F). All internals are in SI:

```
hA_w = hA_w,nom·regNonZeroPower(m_w/m_w,nom, n_w, 0.1)      hA_a = hA_a,nom·regNonZeroPower(m_a/m_a,nom, n_a, 0.1)
UA   = 1/(1/hA_w + 1/hA_a)
C1   = m_w·cp_w(T_w,in)            C2 = m_a·cp_a                (inflow state, PartialEffectiveness)
eps  = epsilon_C(UA, C1, C2, flowRegime_nom, CMin_nom, CMax_nom, delta = 1E-3)
Q    = eps·CMin·|T_w,in − T_a,in|, CMin = min(C1, C2)            (PartialEffectiveness: QMax_flow = CMin_flow*(T_in2 − T_in1); sign from the mode)
```

`epsilon_C` is ported line for line:
- smoothed CMin and CMax (`smoothMin`/`smoothMax` with `deltaCMin/4`, `deltaCMax/4`);
- the non-zero guards CMinNZ and CMaxNZ;
- `Z = CMin/CMaxNZ + 1E-10*deltaCMin`;
- the `spliceFunction` gains on ε and NTU;
- `NTU = gai_NTU·UA/CMinNZ`;
- `eps = gai_eps·epsilon_ntuZ(NTU, Z, flowRegime)`.

`epsilon_ntuZ` by regime:

| Regime (enum order) | ε(NTU, Z) |
|---|---|
| 1 ParallelFlow | (1 − e^(−NTU(1+Z)))/(1+Z) |
| 2 CounterFlow | a = Z if Z < 0.97 else smoothMin(Z, 0.98, 0.01); (1 − e^(−NTU(1−a)))/(1 − a·e^(−NTU(1−a))) |
| 3 CrossFlowUnmixed | a = NTU^(−0.22); 1 − exp((e^(−NTU·Z·a) − 1)/(Z·a)) |
| 4 CrossFlowCMinMixedCMaxUnmixed | 1 − exp(−(1 − e^(−Z·NTU))/Z) |
| 5 CrossFlowCMinUnmixedCMaxMixed | (1 − exp(−Z(1 − e^(−NTU))))/Z |

`ntu_epsilonZ` uses the closed-form inverses, with the same `a` guards, for regimes 1, 2, 4 and 5. For regime 3 (no closed form) it solves ε(NTU) = eps_nom by bisection on NTU in [1.5e-10, 1e6], to a relative bracket of 1e-14. Modelica uses a nonlinear solve there too. The function vectors of `airside_ref.out.txt` ("eps/NTU function vectors") are the unit-test table. They show ε at 4 (NTU, Z) points per regime, with `ntu_back` = NTU for every row.

Results from one operating point:
- Q (BTU/hr);
- ε;
- UA (BTU/hr·F);
- water outlet, from h_w,out = h_w,in ∓ Q/m_w, inverted with the water medium;
- air outlet, T_a,in ± Q/(m_a·cp_a).

### 57.5 Water flow for a load, and the maximum water flow (R22.3, R22.4, SPEC open question 2, owner decision 2026-12-07)

`RatedCoil::water_flow_for(q_req, m_a, t_w_in, t_a_in) -> Rated` returns `Flow(m_w)`, `CapacityExceeded { q_max, t_air_out_max }` or `WaterTempUnusable`:

1. **Water temperature check.** Heating needs T_w,in > T_set, and cooling needs T_w,in < T_set. Otherwise the result is `WaterTempUnusable`: no flow can carry the air past the water temperature.
2. **Capacity check.** m_max = **the coil's maximum water flow** m_w,max (57.3): `max_water_gpm` converted at the nominal EWT density, or **2 × m_w,nom** when the field is absent. If Q(m_max) < q_req, the result is `CapacityExceeded`, with q_max = Q(m_max) and the leaving air temperature that q_max gives.
3. **Solve.** Otherwise, bisection on [0, m_max] for Q(m_w) = q_req (L13). The result is the midpoint of the final bracket.

**The input (owner decision).** The owner asked for "a setable maximum flow", defaulting to 2 × design. It is the optional `parameters.max_water_gpm` (57.2), shown in the Inspector's Advanced section (60.3).

**Stored as an absolute flow, not a ratio.**
- *Clear in the Inspector.* The field reads "Maximum water flow" in GPM (L/s in SI), the same unit as the nominal water flow above it and as the `coil_capacity_exceeded` message. A ratio would show a bare `2` whose meaning needs explaining, and it would have no SI form to convert.
- *What a designer knows.* A real limit (a control valve, a pump, a tube-velocity or erosion limit) is a flow, not a multiple of the rating.
- *Edits to the nominal flow behave sensibly.* While the field is empty, the limit is 2 × whatever the nominal flow currently is, so the default follows every nominal edit. A value the user typed is a physical limit and stays put. If a later nominal edit raises the nominal flow above it, the engine reports the 57.2 cross-field error on `parameters.max_water_gpm` and says to raise or clear it. Nothing changes silently.
- *Same basis as nominal.* Both GPM values are volume flows at the nominal EWT, so the mass-flow limit is exactly m_w,nom × `max_water_gpm` / `water_gpm`, independent of the operating water temperature, and the message can quote the number the user typed.

**Relation to the nominal flow.** `max_water_gpm` must be > 0 (field rule, Inspector and engine) and ≥ `nominal.water_gpm` (engine cross-field rule, 57.2). There is no upper bound. The owner guide (V2.1-T13) notes that far above 2 × nominal the n_w law is an extrapolation of the rating data.

**Why 2 × nominal is the default:**
- `HADryCoil` scales hA with (m/m_nom)^n_w, a law fitted around the rating point. Well beyond twice the rated flow it is an extrapolation.
- Twice the selected flow is a common upper limit in coil selection (tube velocity, erosion and pressure drop rise steeply).
- Q gains little beyond it. For coil C at 1,600 CFM, 65 F air and 170 F water, Q(2×) = 89,211 BTU/hr, a maximum leaving air temperature of 116.2 F. A 95 F setpoint needs only 0.365 × nominal.
- One documented constant (`DEFAULT_MAX_WATER_FLOW_RATIO = 2.0` in `drycoil.rs`) is easy to state in the Inspector placeholder, the error message and the owner guide.

**In the message.** `coil_capacity_exceeded` quotes the limit as GPM on the nominal basis, followed by where it came from: "20.00 GPM (2 × nominal)" when the field is absent, "15.00 GPM (set on the coil)" when present (58.3).

### 57.6 Deliberate differences from the Modelica model

| Modelica | This port | Effect |
|---|---|---|
| `cp1_nominal` from `Medium1.T_default` (20 °C) and constant cp 4184 in `Buildings.Media.Water` | IF97 cp at the nominal EWT (nominal) and at the actual inlet (operating) | ≤ 0.4 % in C_w. The nominal capacity is reproduced exactly (V2.1-5). |
| water density, needed only to turn GPM into mass flow | IF97 at the nominal EWT | Modelica takes mass flow directly. GPM is the designer's unit. |
| transient model with optional dynamics | steady state only | D1, R23.1 |
| flow reversal handling (`allowFlowReversal`, `fra_a1`) | flows are positive by construction (orient) | none in steady forward flow |
| `use_dynamicFlowRegime` (a constant, false) | always the nominal regime | identical to the default |

### 57.7 Module API (`engine/src/drycoil.rs`, pure, no graph knowledge)

```rust
pub const DEFAULT_MAX_WATER_FLOW_RATIO: f64 = 2.0;   // used when max_water_lb_hr is None (57.5)
pub enum Configuration { ParallelFlow, CounterFlow, CrossFlowUnmixed,
                         CrossFlowWaterMixedAirUnmixed, CrossFlowWaterUnmixedAirMixed }
pub struct Nominal { capacity_btu_hr, water_lb_hr, air_lb_hr, entering_water_f, entering_air_f,
                     cp_water_btu_lb_f, cp_air_btu_lb_f, configuration, r_nominal, n_w, n_a,
                     max_water_lb_hr: Option<f64> }   // max_water_gpm at ρ_w(T_w,nom); None = 2 × water_lb_hr
pub struct RatedCoil { /* SI: UA_nom, NTU_nom, Z_nom, CMin_nom, CMax_nom, hA_w,nom, hA_a,nom, regime, m_w,nom, m_a,nom, m_w,max */ }
pub enum NominalError { WrongDirection, EffectivenessTooHigh { max_capacity_btu_hr: f64 }, NotFinite,
                        MaxWaterBelowNominal }   // Some(m) with m < water_lb_hr (this covers m ≤ 0)
pub struct Operating { pub q_btu_hr: f64, pub effectiveness: f64, pub ua_btu_hr_f: f64 }
pub enum Rated { Flow(f64), CapacityExceeded { q_max_btu_hr: f64 }, WaterTempUnusable }

impl RatedCoil {
    pub fn new(n: &Nominal) -> Result<RatedCoil, NominalError>;
    pub fn operate(&self, m_w_lb_hr: f64, m_a_lb_hr: f64, cp_w: f64, t_w_in_f: f64, t_a_in_f: f64) -> Operating;
    pub fn water_flow_for(&self, q_req_btu_hr: f64, m_a_lb_hr: f64, cp_w_at_inlet: f64,
                          t_w_in_f: f64, t_a_in_f: f64, t_set_f: f64) -> Rated;
    pub fn nominal_water_lb_hr(&self) -> f64;
    pub fn max_water_lb_hr(&self) -> f64;          // m_w,max, the bisection bracket and the clamp flow
}
// The regularization and ε-NTU functions are `pub(crate)` with their own unit tests.
```

The caller (`solve.rs`) supplies the water cp, density and enthalpy from `Medium::Water`, so `drycoil.rs` depends on no medium module and can be built and tested on its own (wave 2).

---

## 58. Calculation order and coupling (R23, V2.1-T6, V2.1-T7)

### 58.1 Stages

Air first (R23.2), then water (R23.3). Steady state only (R23.1). Structural checks of both networks run before either solve, so a drawing with problems in both views reports them together.

### 58.2 Air network

- **Contents.** It is built from rooms, Air side coils (one `CoilAirOutlet` each: air `in` and `out` ports), duct junctions and ducts. Direct load coils are not part of it. A duct end on a Direct load coil, a boiler or a chiller is `invalid_port`, with the message "Duct D3 ends at coil C2, which is a Direct load coil and has no air ports."
- **When it is skipped.** A v3 drawing with no rooms, no ducts, no duct junctions and no Air side coil has no air network, and the air stage is skipped.
- **The solve.** It is the same orient → validate → iterate code as water, with `Medium::Air`. Seeds come from the nearest upstream source, which is a coil's setpoint. Rooms are loads. **Amended by 67.2 (V2.1-T15):** a flow-setting room after the first one of its stream (rooms in series) is not seeded and not compared during the iteration. It carries the stream's flow, and its own demand is checked once, at convergence, at its real supply temperature. Transfer rooms are not loads; a Calculated governor with Transfer rooms just upstream uses the lead-in rule (67.2.8), and a stream whose flow nothing sets gives `flow_undetermined` on its Transfer rooms (67.2.9, in `map_air_flow_issues`).
- **Error mapping on the air network.** The tests check each of these:
  - `no_source` → "Room R1 is not connected to any Air side coil. Connect it with ducts to a coil's air ports." (and "Duct D2 is in a part of the Airside drawing with no Air side coil …" for ducts and duct junctions);
  - an Air side coil with **neither** air port connected → one `coil_no_air_flow` (not two `port_unconnected`);
  - a `flow_undetermined` or `zero_flow` stream that passes through an Air side coil and no room → replaced by one `coil_no_air_flow` on that coil, with `related_ids` the ducts of the stream;
  - temperatures outside −99.67…302 F → `temperature_out_of_range` with the air range text.
- **Coil checks after the air solve.** For each Air side coil, m_a = its air flow and T_a,in = its inlet duct temperature (the mixed return air, R23.2). Heating needs T_set > T_a,in, and cooling needs T_set < T_a,in. Otherwise the coil gets `setpoint_wrong_side`, field `parameters.leaving_air_temp_f` ("Coil C1: it is set to heating with a leaving air temperature of 60.0 F, but the air entering it is already 72.0 F. …"). Its load is then Q = m_a·cp_a·|T_a,in − T_set| (R22.3).

### 58.3 Water network with Air side coils

- **Same iteration.** It is the existing `iterate` with the same constants (50 passes, 1e-10 relative). Each Air side coil is a `RatedCoil` load whose `required_flow(t_in)` is `water_flow_for(Q, m_a, cp_w(t_in), t_in, T_a,in, T_set)`.
- **Clamp (L16).** On `CapacityExceeded` or `WaterTempUnusable`, the pass uses m = m_max and records the coil as *saturated*. The thermal row still uses Q, so the energy balance of the pass stays consistent.
- **At convergence.** Any coil still saturated gets its error:
  - `coil_capacity_exceeded` (field `parameters.leaving_air_temp_f`): "Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) it can only heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise the supply water temperature, increase the nominal capacity or the maximum water flow, or lower the setpoint." For cooling: "… cool the air to X F, above its Y F leaving air temperature." The quoted flow is the limit on the nominal basis (57.5), with 2 decimals: `2 × nominal.water_gpm` followed by "(2 × nominal)" when `max_water_gpm` is absent, or `max_water_gpm` followed by "(set on the coil)" when it is present, for example "of 15.00 GPM (set on the coil)".
  - `coil_water_temp_unusable` (field `null`, `related_ids` the upstream sources): "Coil C2: its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature."
- **Non-convergence.** `not_converged` keeps its code. Its object depends on the drawing:

| Drawing | `object_id` | `related_ids` | Message |
|---|---|---|---|
| no Air side coil (every v1/v2 drawing) | `null` (today) | — | today's, byte-identical |
| with Air side coils, water stage | the Air side coil with the largest last relative change | the other loads still above tolerance | "Coil C1: its water flow did not settle after 50 iterations. Check for loops where mixed water feeds back into Air side coils, and simplify the arrangement." |
| air stage | the room with the largest change | as above | (air wording) |

- **`mode_conflict` and `series_dt_adjusted`.** `mode_conflict` (a warning) applies to Air side coils as it does today. `series_dt_adjusted` applies only to Direct load coils, because an Air side coil's dT is a result.

### 58.4 Series rule (R23.4, L17)

After the water network's streams are built (orient), any stream that contains two or more Air side coils gives `airside_coils_in_series` on each of them. The field is `null`, and `related_ids` are the other Air side coils of the stream. The message: "Coil C2: it is in series with Air side coil C1 on the water side. Air side coils in series are not supported yet; put them in parallel." This is a structural error, so no iteration runs.

### 58.5 Results of an Air side coil

- **Water side.** `mass_flow_lb_hr`, `gpm`, `inlet_temp_f` and `outlet_temp_f` are the water side, exactly like a Direct load coil. `load_btu_hr` = Q.
- **`air_side` block:**
  - `air_mass_flow_lb_hr`;
  - `air_cfm`, at the entering air temperature (the same inlet basis as the water GPM);
  - `entering_air_temp_f`;
  - `leaving_air_temp_f` (the outlet duct temperature, equal to the setpoint);
  - `water_dt_f` = |T_w,in − T_w,out|;
  - `effectiveness` and `ua_btu_hr_f`, from `operate` at the converged flows. Its Q equals the load within 1e-9 relative, which a test asserts.

---

## 59. Schema v3 and compatibility (R24, V2.1-T4)

### 59.1 Request: `schema/system-description.v3.schema.json`

```json
{
  "version": 3,
  "components": [
    { "type": "chiller", "id": "CH1", "position": { "x": 0, "y": 0 }, "parameters": { "supply_temp_f": 44 } },
    { "type": "coil", "id": "C1", "position": { "x": 10, "y": -4 },
      "airside": { "position": { "x": 10, "y": -4 } },
      "parameters": { "coil_type": "air_side", "mode": "cooling", "leaving_air_temp_f": 55,
        "nominal": { "capacity_btu_hr": 60000, "water_gpm": 12, "air_cfm": 2500,
                     "entering_water_temp_f": 44, "entering_air_temp_f": 78 },
        "configuration": "counter_flow", "r_nominal": 0.6666666666666666, "n_w": 0.85, "n_a": 0.8,
        "max_water_gpm": 20 } },
    { "type": "coil", "id": "C3", "position": { "x": 10, "y": 6 }, "airside": { "position": { "x": 10, "y": 6 } },
      "parameters": { "coil_type": "direct_load", "load_btu_hr": 10000, "dt_f": 20, "mode": "cooling" } }
  ],
  "nodes": [], "pipes": [],
  "rooms": [ { "id": "R1", "name": "Office", "position": { "x": 20, "y": -4 },
               "parameters": { "mode": "cooling", "load_btu_hr": 24000, "setpoint_f": 75 } } ],
  "duct_nodes": [ { "id": "DJ1", "position": { "x": 15, "y": -4 } } ],
  "ducts": [ { "id": "D1", "a": { "id": "C1", "port": "out" }, "b": { "id": "DJ1" }, "route": [ … ] } ]
}
```

- **Top level.** `version` is 3. `components`, `nodes` and `pipes` are exactly as in v2 (water network), except for the coil changes below. `rooms`, `duct_nodes` and `ducts` are **required** arrays (possibly empty).
- **Coil.**
  - `airside: { position: GridPoint, connectors?: Connectors }` is **required** on every coil. It holds the coil's Airside placement and its air-port connector layout, with the Phase 3 rules.
  - `parameters` is one of two closed shapes, selected by `coil_type`. `direct_load` takes `load_btu_hr`, `dt_f` and `mode`, the v2 fields and rules. `air_side` takes the fields of 57.2. Every field is required, with **one exception**: `max_water_gpm` is optional (`"type": "number", "exclusiveMinimum": 0`, not in `required`; `null` is invalid). Its absence is the documented default, 2 × `nominal.water_gpm` (57.5), not a hidden one. The UI never writes the default value into the file, so a drawing that has never set the field keeps following its nominal flow. The engine checks `max_water_gpm ≥ nominal.water_gpm` (57.2), which JSON Schema cannot express.
- **Room.** `id`, optional `name`, `color` and `connectors`, `position`, and `parameters { mode, load_btu_hr, setpoint_f }`. It has no `type` field: the array says what it is. Ports: `in` = supply air, `out` = return air. **Amended by 67.4.1 (V2.1-T15):** `parameters` also takes the optional `airflow_mode` and `airflow_cfm`.
- **Duct junction.** The v2 junction shape (`id`, optional `name`, `position`).
- **Duct.** The v2 pipe shape (`id`, optional `name` and `color`, optional `a`/`b` ends, `route`), with the same route invariants G1–G3.
- **Ids.** Unique across all six arrays (`duplicate_id`). The prefixes of L22 are a UI convention, not a schema rule. The id pattern (`$defs/id`) is a schema rule, and from V2.1-T14 the engine checks it at parse time for every version (66).
- **Ends.** A pipe end may reference only a boiler, chiller, coil or junction. A duct end may reference only a room, a coil or a duct junction. A wrong-network end is `invalid_port`: the id exists but has no port on that network.

### 59.2 Result: `schema/calculation-result.v3.schema.json`

`version` is 3. The status, issue and top-level rules of v2 are unchanged. `results[id]` adds:

| `kind` | Fields |
|---|---|
| `coil` | the v2 fields, plus `air_side` (58.5), present if and only if it is an Air side coil |
| `room` | `mass_flow_lb_hr`, `cfm` (at supply temperature), `supply_temp_f`, `return_temp_f`, `load_btu_hr`, and from V2.1-T15 `airflow_mode` (67.4.2) |
| `duct_junction` | `mass_flow_lb_hr`, `temp_f` |
| `duct` | `direction` (`a_to_b`/`b_to_a`, as for pipes), `mass_flow_lb_hr`, `cfm` (at the duct temperature), `temp_f` |

Every number is a raw `f64` in IP (lb/hr, CFM, F, BTU/hr, BTU/hr·F, ε dimensionless).

### 59.3 Issue codes (v3 adds six errors: 29 errors and 3 warnings, 32 in all)

**Amended by 67.4.3 (V2.1-T15):** v3 adds a seventh code, the warning `room_setpoint_missed`, for 29 errors and 4 warnings, 33 in all. `V3_ONLY` has 7 codes. `flow_conflict` is also raised on rooms in series that need different flows, and `flow_undetermined` on Transfer rooms whose flow nothing sets (67.2.9); neither adds a code. The table and counts below are the state after V2.1-T4.

| Code | Severity | Attached to | Raised when |
|---|---|---|---|
| `setpoint_wrong_side` | error | room (`parameters.setpoint_f`) or Air side coil (`parameters.leaving_air_temp_f`) | room: the supply air is not below (cooling) or above (heating) the setpoint; coil: the leaving-air setpoint is not below (cooling) or above (heating) the entering air |
| `room_dt_too_small` | error | room | \|T_room − T_supply\| < 0.1 F |
| `coil_capacity_exceeded` | error | Air side coil | the setpoint cannot be reached even at the coil's maximum water flow (`max_water_gpm`, or 2 × the nominal water flow when absent) |
| `coil_water_temp_unusable` | error | Air side coil (`related_ids`: upstream sources) | the entering water is not warmer (heating) or colder (cooling) than the setpoint |
| `coil_no_air_flow` | error | Air side coil (`related_ids`: the ducts involved) | no duct on either air port, or no room on its air loop |
| `airside_coils_in_series` | error | each Air side coil of the stream (`related_ids`: the others) | two or more Air side coils share one water stream |

The v2 result schema and its 26 codes are **unchanged**, because a v1 or v2 request can never raise a new code. `result.rs` `IssueCode::ALL` lists 32 codes. The contract test checks that the v3 schema enum equals `ALL`, and that the v2 enum equals `ALL` minus these six.

### 59.4 Versions on each side

| | v1 request | v2 request | v3 request |
|---|---|---|---|
| engine | accepted (converted), result `version: 2`, byte-identical | accepted, result `version: 2`, byte-identical | accepted, result `version: 3` |
| `GET /api/v1/health` `schema_version` | 3 (the newest request version accepted; was 2) | | |
| UI | opens and migrates v1 → v2 → v3 | opens and migrates v2 → v3 | native; files and autosave are written as v3 |

**Interim between V2.1-T4 and V2.1-T7.** A v3 document whose air network is empty and whose coils are all Direct load calculates through today's water path, with a v3 envelope. A v3 document with rooms, ducts, duct junctions or Air side coils returns `invalid_parameter` on each such object: "… the Airside calculation is not available in this build yet." V2.1-T6 and V2.1-T7 remove this. Assessors treat it as an interim gap, not a defect.

### 59.5 Migration v2 → v3 (engine `Drawing::from_v2`, UI `model/migrate.ts`, the same rule)

1. `version: 3`.
2. Every coil gets `parameters.coil_type: "direct_load"` (its other parameters are unchanged) and `airside: { position: <its water position> }`, with no air `connectors`.
3. `rooms`, `duct_nodes` and `ducts` are added as `[]`.
4. Nothing else changes: same ids, order, names, colours, connectors and routes.

The engine test **V2.1-2** checks, for every v1 and v2 request fixture that parses (valid, engine-invalid, connectors), that `calculate(migrate(doc))` has the same `status`, the same issues (code, object, field, related ids, message) and, for every object, every v2 field bit for bit, with `version: 3` in the envelope. The UI test checks that `migrate` is idempotent on v3, keeps every v2 field (deep-equal), and that a migrated v2 file saved again opens unchanged.

### 59.6 Existing tests that change because of the version bump (and only these)

| File | Change | Card |
|---|---|---|
| `engine/tests/contract.rs` (~601–680) | code lists: v3 schema = `ALL` (29 + 3); v2 schema = `ALL` minus the six | T4 |
| `engine/tests/contract.rs` (1125–1129), `engine/tests/orient.rs` (95–103) | the unsupported example becomes version 4; message text "versions 1, 2 and 3" | T4 |
| `engine/tests/validation.rs` (988) | the "invalid in a different way" example uses version 4 instead of 3 | T4 |
| `api/tests/http.rs:74`, `api/tests/live_binary_tester.rs:52`, `api/tests/v2_live_binary_tester.rs:114` | `schema_version` 3 | T4 |
| `api/tests/v2_live_binary_tester.rs` (221–231) | the unsupported example becomes version 4; message text | T4 |
| `ui/src/model/schema.v2.test.ts` (477–480), `ui/src/model/schema.v2.tester.test.ts` (115–132) | TS code lists compared with the **v3** result schema (29 + 3 = 32); `SCHEMA_VERSION` is 3 | T8 |
| `ui/src/storage/persistence.test.tsx:108`, `ui/src/model/checkDrawing.test.ts:90` | the unsupported example becomes version 4 | T8 |

Not affected (checked): `engine/tests/validation.rs:140` (a v1-shaped document through the v1 validator), and `ui/src/model/schema.v2.test.ts:225` (it validates against the v2 schema, which is unchanged). `docs/SCHEMA.md` keeps every existing heading (`schema.v2.test.ts:528` looks for `## 7. Version 1` and `26`). Version 3 is added as a new `## 8. Version 3` at the end.

Any other existing test that needs an edit is a defect in the card. The developer flags it on the card instead of editing the test.

The test edits of V2.1-T15 (the seventh v3 code and the room changes) are listed in 67.4.6.

---

## 60. UI (R20, R21, R22 inputs and results, R24.3; V2.1-T8…T12)

### 60.1 Views, store and the lens (V2.1-T9)

`ui/src/model/views.ts` (new, pure):

```ts
export type View = 'water' | 'airside'
export interface ViewDoc { version: 3; components: ViewComponent[]; nodes: Junction[]; pipes: Pipe[] }
// ViewComponent = Component (boiler | chiller | coil) | RoomComponent ({ type: 'room', …Room })
export function viewDoc(doc: SystemDescription, view: View): ViewDoc          // memoized per (doc, view)
export function applyViewDoc(doc: SystemDescription, view: View, edited: ViewDoc): SystemDescription
export function viewOf(doc: SystemDescription, id: string): View | 'both' | null
```

- **Water view.** `components`, `nodes` and `pipes` are the doc's own arrays (same references), so every Water view code path sees exactly today's objects.
- **Airside view.** `components` = rooms (as `type: 'room'`) followed by every coil, with `position` and `connectors` taken from `coil.airside`. `nodes` = `duct_nodes` and `pipes` = `ducts`.
- **`applyViewDoc` writes back:**
  - rooms → `rooms`;
  - coil `position`/`connectors` → `airside` (Airside view) or the water fields (Water view);
  - coil `name`, `color` and `parameters` → the coil (either view);
  - `nodes`/`pipes` → that view's arrays.
- **Deleting a coil in either view.** A coil missing from `edited` is removed from `components`, and every pipe **and** duct that ends on it is removed too (R20.3).
- **A coil added in the Water view** gets `airside: { position: <its position> }` (L21).
- **Coils cannot be added in the Airside view.** Coils that appear in an Airside `edited` doc but not in `doc` are ignored, and the copy rule below makes this unreachable.

Store (`ui/src/store.ts`):

- `view: View` (default `'water'`), `viewports: Record<View, {x, y, zoom}>` and `stash: Record<View, {selection, segments}>`. None of these are in the history, the autosave or files.
- `setView(v)`:
  - saves the current `selection` and `segments` into `stash[view]` and restores `stash[v]` (pruned against the doc);
  - sets the tool to select and clears any gesture, pending placement or pipe draft;
  - changes neither `doc`, `revision` nor the history.
- **Document actions run through the lens:** `commit(applyViewDoc(doc, view, op(viewDoc(doc, view), …)))`. The `ops.ts` functions are unchanged except for id allocation: `nextId` receives the set of every id in the full doc (L22). In the Airside view the junction prefix is `DJ`, the pipe prefix is `D` and the room prefix is `R`.
- `selectViewDoc(s)` replaces direct `s.doc` reads in canvas and Inspector code. `selectShownDoc` (the move preview) works on the view doc. The JSON view, Save, autosave and Calculate keep using the full `doc`.
- **Clipboard.** It is tagged with its view. Copy in the Airside view copies rooms only (coils are left out, because coils are created in the Water view). Paste into the other view kind is refused with the notice "Copied objects can only be pasted in the view they came from."
- **Delete confirmation.** The `deleteCount` of `canvas/deleteGuard.ts` counts every pipe and duct a deleted coil removes, in both views.
- **The Issues panel.** Clicking an issue whose object lives only in the other view switches to that view first, then selects the object (`viewOf`).
- `App.tsx`: `<ViewSwitch/>` (new, `ui/src/canvas/ViewSwitch.tsx`) in the toolbar, before Calculate: two buttons, "Water" and "Airside", with `aria-pressed`. There is no keyboard shortcut.
- `Canvas.tsx`: `key={view}` on the React Flow instance, `defaultViewport={viewports[view]}`, and `onMoveEnd` → `setViewport(view, vp)`, so each view keeps its own pan and zoom (R20.1).
- **Palette.** Water view: unchanged (Boiler, Chiller, Coil, Junction, Pipe). Airside view: Room, Duct junction and Duct (the pipe tool). Labels follow the view: "Junction"/"Duct junction" and "Pipe"/"Duct".

### 60.2 Airside canvas (V2.1-T10)

- **Room node.** The component box (80 × 40) with the type label "Room", its name, and in/out markers. Connector layouts and the default-layout preference apply as for any component.
- **Coil in the Airside view.**
  - An Air side coil shows its two air ports as in/out markers, using `airside.connectors`.
  - A Direct load coil is shown dimmed (`.coil-direct-airside`, 50 % opacity) with "Direct load" under its name and **no markers**. The pipe tool cannot start or end on it. It can still be selected, moved (its Airside position), renamed and deleted.
- **Ducts.**
  - Drawn by `PipeLayer` with the class `duct`: two strokes, an 8 px casing in `--duct-edge` and a 4 px core in `--duct-fill`, defined for both themes. Pipes stay a single line.
  - The arrows, labels, segment selection and hit areas are the pipe ones.
  - Duct junctions use the junction node with the class `duct-junction` (square, in the duct colours).
- **Port rule (R20.5).** Each view shows only its own ports, so a pipe can only reach water ports and a duct only air ports by construction. A test checks that the pipe tool refuses a Direct load coil in the Airside view.
- **Preferences (R20.6).** Grid, text sizes, Show results, card values, decimals, units, default layout (rooms included), nudge step and delete confirmation all apply in both views. No preference is per view.

### 60.3 Inspector (V2.1-T11)

- **Room.** Name, Mode (Heating/Cooling), Sensible load (BTU/hr | kW) and Room setpoint (F | °C). **Amended by 67.5:** Airflow mode (a three-way select: Calculated, User airflow, Transfer) and Airflow (CFM | L/s, shown in User airflow mode only, empty after a switch), through `ops.setRoomAirflowMode`.
- **Coil, either view (the same fields in both, R20.3):**
  - Name;
  - Coil type (`<select>`: Direct load, Air side);
  - **Direct load:** today's fields, unchanged;
  - **Air side:**
    - Mode;
    - Leaving air temperature (F | °C);
    - group "Nominal condition": Capacity (BTU/hr | kW), Water flow (GPM | L/s), Air flow (CFM | L/s), Entering water temperature (F | °C), Entering air temperature (F | °C);
    - Configuration (`<select>` with the five values; labels "Counter flow", "Parallel flow", "Cross flow, both unmixed", "Cross flow, water mixed", "Cross flow, air mixed");
    - a collapsed `<details>` "Advanced": r_nominal, n_w, n_a (plain numbers), and **Maximum water flow** (GPM | L/s, `volFlow`):
      - an empty field means the default. Its placeholder shows the default in the current units, formatted like a draft (48.3 `inputText`), for example "2 × nominal = 8 GPM" (IP) or "2 × nominal = 0.5047 L/s" (SI), and follows the nominal water flow as it is edited;
      - committing a number stores `parameters.max_water_gpm` (converted from SI by 48.3);
      - committing an empty draft removes the field (back to the default). For this field only, empty is valid; elsewhere it stays "Enter a number.";
      - a hint under the field reads "Default: 2 × nominal water flow. Leave empty to use it.";
      - setting and clearing are each one undo step.
- **Typed fields commit on Enter or blur (48.7).** Every new typed field above (room, Air side and Advanced fields, including Maximum water flow) follows the Part 5 rule: typing changes only the draft, Enter or blur commits it as one undo step, Esc reverts it, and an invalid draft is never stored and keeps Calculate disabled. V2.1-T11 reuses the commit mechanism built by card t_67a784a1. It does not build a second one.
- **Type change** is one undo step through the new `ops.setCoilType(doc, ids, type)`:
  - to Air side, the parameters become the 60.6 defaults for the coil's current mode;
  - to Direct load, they become today's defaults with the mode kept;
  - every duct end on that coil becomes an open end, so the duct survives with `pipe_open_end` (Q-V2.1-5).
- **Validation (`inspector/validation.ts`).** One rule per field, as in 57.2 and 56, checked on the IP value:
  - air temperatures: −99.67…302 F;
  - water temperature: 32…250 F;
  - capacity, flows and load: > 0 (Maximum water flow: > 0 when not empty, "Must be greater than 0.");
  - r: 0 < r ≤ 1, and n: 0 < n ≤ 1.
  - The three cross-field rules (the two nominal temperature rules and Maximum water flow ≥ nominal water flow) and the ε bound are engine-only. The UI does no coil calculation.
  - SI limit text is rounded inward (L29): "Must be between -73.1 and 150 °C."
- **Multi-edit (`SameTypeView`).** Rooms: mode, load and setpoint. Coils: only when every selected coil is Direct load (today's view). A mix of coil types, or Air side coils, shows the existing mixed-selection view.

### 60.4 Units (`ui/src/units/units.ts`, V2.1-T8)

| Quantity | IP | SI | Factor (exact) | Standard decimals IP / SI |
|---|---|---|---|---|
| `airFlow` (new) | CFM | L/s | `L_S_PER_CFM = 0.028316846592 * 1000 / 60` (= 0.4719474432) | 0 / 1 |
| `ua` (new) | BTU/hr·F | W/K | `W_K_PER_BTU_HR_F = 1055.05585262 / 3600 * 9 / 5` (= 0.5275279263…) | 0 / 1 |
| `ratio` (new, effectiveness, r, n) | — | — | none | 3 / 3 |

The existing quantities are unchanged. Air mass flow uses `massFlow`, and the nominal and maximum water flows use `volFlow` (GPM | L/s, no new quantity). Reference values: 1,000 CFM → 471.9474432 L/s; 1,000 BTU/hr·F → 527.5279263 W/K.

### 60.5 Results display (V2.1-T12)

| Object | Card lines (by the Card values preference) | Inspector Results rows |
|---|---|---|
| room | mass flow; CFM \| L/s; supply → return T | Mass flow, Air flow, Supply temperature, Return temperature, Load |
| duct | label `lb/hr · CFM · F` | Mass flow, Air flow, Temperature |
| duct junction | mass flow; T | Mass flow, Temperature |
| Air side coil, Water view | today's water lines | — |
| Air side coil, Airside view | air mass flow; CFM \| L/s; air in → out T | **Air side:** Air mass flow, Air flow, Entering air, Leaving air, Load. **Water side:** Water mass flow, Water flow, Entering water, Leaving water, Water dT. **Coil:** Effectiveness, UA (the same rows in both views) |
| Direct load coil | today's (both views; in the Airside view the dimmed coil shows no card) | today's |

`resultLines`, `pipeLabel` and `resultRows` gain a `view` parameter (default `'water'`, which keeps today's output). `units/messages.ts` adds:
- `CFM` → L/s;
- `BTU/hr·F` → W/K;
- the ΔT prefix `within ` (the `room_dt_too_small` template);
- **amended by 67.5:** the ΔT suffix ` apart` (the same template's "at least 0.1 F apart", and 67.2.5 and 67.2.8). The room's Inspector Results gain an "Airflow mode" row, and in User airflow and Transfer modes "Return temperature" reads "Room temperature".

It is tested on one sample of every new engine template (59.3 and 58.2).

### 60.6 Defaults (`ui/src/model/defaults.ts`)

| Object | Defaults |
|---|---|
| Room | cooling, 12,000 BTU/hr, setpoint 75 F |
| New coil | Direct load (L24), today's values |
| Air side, heating (on type change) | leaving air 95 F; nominal 40,000 BTU/hr, 4 GPM, 1,000 CFM, EWT 180 F, EAT 60 F; counter flow; r 2/3, n_w 0.85, n_a 0.8 (ε_nom = 0.303); `max_water_gpm` absent (2 × nominal = 8 GPM) |
| Air side, cooling | leaving air 55 F; nominal 24,000 BTU/hr, 4.8 GPM, 800 CFM, EWT 44 F, EAT 78 F; counter flow; same advanced values (ε_nom = 0.830); `max_water_gpm` absent (2 × nominal = 9.6 GPM) |

Both default sets pass the engine's nominal checks (`airside_ref_extra.out.txt`).

---

## 61. Attribution (R22.6, V2.1-T3)

- **`THIRD_PARTY_NOTICES.md`** (repo root, new) contains:
  - the component name "Modelica Buildings Library", version v14.0.0, and the URL https://github.com/lbl-srg/modelica-buildings;
  - the files used (57.1);
  - the **full licence text copied verbatim** from `Buildings/legal.html` at tag v14.0.0: the copyright notice, the three BSD clauses, the disclaimer and the paragraph about Enhancements;
  - a statement that fluid contains a Rust port of the equations in those files, and does not include any Modelica source file.
  It also lists the Modelica Standard Library 4.1.0 constant used (`SingleGasesData.Air`), under its BSD 3-clause licence text.
- **`drycoil.rs` and `air.rs`** each start with a module comment naming the library, version and licence, and pointing to `THIRD_PARTY_NOTICES.md`. Every ported function has a `/// Port of Buildings.….<name> (<file>), Buildings v14.0.0.` line.
- **`README.md`** gets one line under its licence section that points to `THIRD_PARTY_NOTICES.md`.
- **Owner approval before merge (V2.1-T3).** The owner confirms the notice is adequate before the port lands.

---

## 62. Files, waves, CI gate and tests (v2 Phase 1)

### 62.1 File ownership

```
V2.1-T1   engine/tests/golden.rs (NEW), engine/tests/golden/** (NEW), .gitattributes (NEW)
V2.1-T2   engine/src/air.rs, engine/src/medium.rs (NEW), engine/src/units.rs (cfm_from_mass_flow only),
          engine/src/lib.rs (pub mod lines), engine/tests/air.rs (NEW)
V2.1-T3   engine/src/drycoil.rs (NEW), engine/src/lib.rs (pub mod line), engine/tests/drycoil.rs (NEW),
          THIRD_PARTY_NOTICES.md (NEW), README.md (one line)
V2.1-T4   schema/system-description.v3.schema.json, schema/calculation-result.v3.schema.json (NEW),
          schema/examples/v3/** (NEW), docs/SCHEMA.md, engine/src/drawing.rs (NEW), engine/src/result.rs,
          engine/src/lib.rs (parse and dispatch), engine/tests/contract.rs, engine/tests/contract_v3.rs (NEW),
          engine/tests/orient.rs, engine/tests/validation.rs (59.6 lines only),
          api/src/lib.rs (SCHEMA_VERSION), api/tests/http.rs, live_binary_tester.rs, v2_live_binary_tester.rs (one assertion each)
V2.1-T5   engine/src/net.rs (NEW), graph.rs, orient.rs, validate.rs, flow.rs, thermal.rs, solve.rs, lib.rs (wrappers)
V2.1-T6   engine/src/system.rs (NEW), net.rs (air builder), solve.rs / thermal.rs / orient.rs (room role, air wording),
          engine/tests/airside_network.rs (NEW), schema/examples/v3/** (air-only fixtures)
V2.1-T7   engine/src/system.rs, solve.rs (rated flow rule, clamp, not_converged), orient.rs (series rule),
          engine/src/lib.rs (interim removed), engine/tests/coupled.rs (NEW), schema/examples/v3/** , docs/SCHEMA.md (fixture list)
V2.1-T8   ui/src/model/schema.ts, schemaV2.ts (NEW: the v2 types kept for migration), migrate.ts, checkDrawing.ts,
          ids.ts, defaults.ts, ops.ts (addObject: coil_type + airside), ui/src/storage/persistence.ts, storage/fileio.ts,
          ui/src/store.ts (EMPTY_DOC only), ui/src/units/units.ts (60.4), inspector/Inspector.tsx and SameTypeView.tsx
          (Direct-load narrowing only), ui/src/json/** (type imports only), the 59.6 UI tests
V2.1-T9   ui/src/model/views.ts (NEW), ui/src/store.ts, ui/src/canvas/ViewSwitch.tsx (NEW), ui/src/App.tsx,
          canvas/Canvas.tsx, canvas/Palette.tsx, canvas/place/placeTool.ts, model/ops.ts (nextId taken-set),
          model/clipboard.ts, canvas/deleteGuard.ts, results/IssuesPanel.tsx (view switch on click)
V2.1-T10  canvas/nodes/ComponentNode.tsx, canvas/nodes/JunctionNode.tsx, canvas/nodes.ts, canvas/canvas.css,
          canvas/PipeLayer.tsx (duct class), canvas/pipe/DraftLayer.tsx, model/pipeTool.ts (port rule),
          canvas/place/GhostLayer.tsx
V2.1-T11  inspector/Inspector.tsx, inspector/SameTypeView.tsx, inspector/validation.ts, inspector/AirSideFields.tsx (NEW),
          model/ops.ts (setCoilType), model/defaults.ts (Air side defaults)
V2.1-T12  results/format.ts, results/ObjectResults.tsx, canvas/nodes/ComponentNode.tsx, canvas/nodes/JunctionNode.tsx,
          canvas/PipeLayer.tsx (result text call sites only), units/messages.ts
V2.1-T13  docs/OWNER_GUIDE.md
V2.1-T14  engine/src/model.rs (ID_PATTERN, is_valid_id, de_id, id attributes), engine/src/drawing.rs (two id
          attributes only), docs/SCHEMA.md (66.4), engine/tests/id_pattern.rs (NEW), api/tests/id_pattern_http.rs (NEW)
V2.1-T15  engine/src/graph.rs, net.rs, orient.rs, flow.rs, solve.rs, thermal.rs (one string), system.rs, drawing.rs,
          result.rs, units.rs (one function), lib.rs (stage-4 loop, round 1, 67.10.9),
          schema/system-description.v3.schema.json,
          schema/calculation-result.v3.schema.json, schema/examples/v3/** (67.4.4), docs/SCHEMA.md (§8),
          engine/tests/series_rooms.rs (NEW), the 67.4.6 test lines, ui/src/model/schema.ts (67.5)
V2.1-T17  engine/src/orient.rs (stage-3 seed walk and seed flows, 67.10.10), solve.rs (the seed-flow function
          shared with iterate; the flow rules callable without a directed graph), flow.rs (lead_in within a
          stream of the topology, only if needed), lib.rs and system.rs (the proxy call sites only),
          engine/tests/proxy_rule.rs (NEW), the 67.10.10 comment-only test edits,
          schema/examples/v3/valid/rc-v20-equal-room-loads.json (NEW), docs/SCHEMA.md (fixture list),
          docs/OWNER_GUIDE.md (one row, 67.10.10)
V2.1-T16  DROPPED (Q-V2.1-16 → C, 67.10.12); kept for the record: engine/src/orient.rs (follow mode, verdict at convergence, 67.10.11), engine/src/stage4.rs (NEW, optional:
          the shared stage-4 loop) with its mod line in lib.rs, lib.rs (calculate_traced, directed and the helpers
          they leave unused), system.rs (solve_network, directed_network), solve.rs (what the shared loop needs
          from iterate_or_reverse / solve_or_reverse only), engine/tests/convergence_direction.rs (NEW),
          schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json (NEW), docs/SCHEMA.md (fixture list)
V2.1-T18a docs/tasks/<card>/** only (the spike record, SPIKE.md; the probe code stays on spike/v2-1-t18-settled-flows; 67.10.13)
V2.1-T18b engine/src/stage4.rs (NEW, the one stage-4 search) with its mod line in lib.rs, lib.rs (calculate_traced
          and the helpers it leaves unused), system.rs (solve_network), solve.rs (settled room checks, the
          oscillation trigger), orient.rs (what the chosen mechanism needs, the 67.10.3 text),
          engine/tests/settled_flow_sweep.rs (NEW), engine/tests/series_rooms.rs (the one L63 edit),
          schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json (NEW), docs/SCHEMA.md (fixture list),
          docs/OWNER_GUIDE.md (19.17); engine/tests/golden/** only under Q-V2.1-18 (c) (67.10.13)
```

### 62.2 Waves (at most two cards at once; the two cards of a wave share no file, except as noted)

| Wave | Cards | Why this order |
|---|---|---|
| 1 | V2.1-T1 ‖ V2.1-T2 | The golden files are recorded before any engine change. The air medium is a pure addition. |
| 2 | V2.1-T3 ‖ V2.1-T4 | The coil port is pure. The contract needs no core change. Shared file: one `pub mod drycoil;` line in `engine/src/lib.rs`; whoever merges second keeps both edits. |
| 3 | engine lane: V2.1-T14, then V2.1-T5 ‖ UI lane: V2.1-T8 | The id check (66) needs T4 (`drawing.rs`, SCHEMA §8) and must merge before T6. It shares no file with T5 or T8, and runs first in the engine lane so that at most two cards run at once (fallback in 66.5). The core refactor needs T1 (golden files) and T2 (medium), and comes after T4 (lib.rs). The UI contract needs T4 (schema files) and the engine accepting v3 (T4 interim). Engine and UI files are disjoint. |
| 4 | V2.1-T6 ‖ V2.1-T9 | The air network needs T5. The views need T8. |
| 5 | V2.1-T7 ‖ V2.1-T10 | Coupling needs T3 and T6. The Airside look needs T9. |
| 6 | V2.1-T11 ‖ V2.1-T12 | The Inspector needs T9 and T10 (port rule for type change), the Enter/blur commit fix (48.7), and T7 for its tester's live check of the maximum water flow. Results need T7 and T10 (node files, in order). Files are disjoint (`inspector/*` versus `results/*`, `units/messages.ts` and the node and PipeLayer result call sites). |
| 7 | V2.1-T13 | The guide describes the finished behaviour. P3.2-T9 must be merged. |

**Amended by 67.7:** the engine lane runs V2.1-T6 → V2.1-T14 → **V2.1-T15** → V2.1-T7, beside the UI lane V2.1-T8 → T9 → T10. Wave 6 (T11 ‖ T12) also needs T15.

**Amended again by 67.7 (owner answers to Q-V2.1-14 and Q-V2.1-15, 2026-12-08):** the engine lane runs V2.1-T15 (fix round in flight) → **V2.1-T17** (the general proxy rule) → **V2.1-T16** (directions judged at convergence; its spike is its first step) → V2.1-T7, then the UI lane runs V2.1-T11 ‖ V2.1-T12 → V2.1-T13. T17, T16 and T7 run one at a time, because all three edit `orient.rs`, `solve.rs`, `lib.rs` and `system.rs`.

**Amended again by 67.10.12 (owner, 2026-12-08, Q-V2.1-16 → C):** V2.1-T16 is dropped after its spike. The engine lane runs V2.1-T15 → V2.1-T17 → **V2.1-T7**, then the UI lane runs V2.1-T11 ‖ V2.1-T12 → V2.1-T13. The follow-up V2.1-T18 (a redesign) comes after T7 in the engine lane. It is not on the board until Maxwell starts it.

**Amended by 67.10.13 (owner, 2026-12-09, start V2.1-T18):** the engine lane goes on after T7 with **V2.1-T18a** (the spike, docs-only PR) → **V2.1-T18b** (the build, owner approval before merge). T18b waits for T18a's gate and for the owner's answers to Q-V2.1-17 and Q-V2.1-18. No UI card runs beside them on the same files.

**Amended by 63.5 item 12 (owner, 2026-12-11, option A):** V2.1-T18a failed its gate, and V2.1-T18a and V2.1-T18b are parked. The v2 Phase 1 engine lane ends with V2.1-T7. The v2 Phase 1.1 waves are in 71.2.

Hotspots, sequenced by the waves:
- `engine/src/solve.rs` and `orient.rs`: T5 → T6 → T7;
- `ComponentNode.tsx` and `PipeLayer.tsx`: T10 → T12;
- `store.ts`: T8 (EMPTY_DOC only) → T9;
- `ops.ts`: T8 → T9 → T11, one function each;
- `docs/SCHEMA.md`: T4 → T14 → T7;
- `engine/src/drawing.rs`: T4 → T14 → T6/T7.
- From 67.7: `solve.rs`, `orient.rs`, `flow.rs` and `system.rs`: T6 → T15 → T7; `drawing.rs` and `docs/SCHEMA.md`: T14 → T15 → T7; `engine/tests/contract_v3.rs`: T4 → T6 → T15 → T7; `ui/src/model/schema.ts`: T8 → T15.
- From 67.7 (Q-V2.1-14/15): `orient.rs`, `solve.rs`, `lib.rs` and `system.rs`: T15 → T17 → T16 → T7; `flow.rs`: T15 → T17 → T7; the `docs/SCHEMA.md` fixture list and `schema/examples/v3/valid/`: T15 → T17 → T16 → T7; `docs/OWNER_GUIDE.md`: T17 (one row) → T13.
- From 67.10.12 (Q-V2.1-16): T16 drops out of every chain above: `orient.rs`, `solve.rs`, `lib.rs` and `system.rs` run T15 → T17 → T7 (→ T18), and the SCHEMA fixture list runs T15 → T17 → T7.

A card that finds it needs a file outside its list flags it on its card and does not edit it.

### 62.3 CI gate (unchanged)

Each code task can merge only with green **`ci`** and **`portability (windows)`** on the PR's **exact head**. `portability (macos)` is ignored. Workflows do not change. Engine tasks build and test in the sandbox or in CI; nobody installs Rust on the host (SPEC constraint). Docs-only changes (`docs/**`, `*.md`) skip CI by `paths-ignore`, so `THIRD_PARTY_NOTICES.md` and V2.1-T13 are checked by review and the tester.

### 62.4 Test strategy

**Reference cases** (expected values from `docs/reference/airside_ref*.out.txt`; engine tests compare at 1e-6 relative unless stated, and the SPEC floor is 0.5 %):

| Id | Case | Key expected values |
|---|---|---|
| RC-P | Air and water properties (55.3) | cp_a 0.240278972; ρ_a(55) 0.0770686979; water 44 F: h 12.19479921, cp 1.00323307, ρ 62.43027589 |
| RC-E | ε(NTU, Z) and NTU(ε, Z) for regimes 1–5 at (0.5, 0.25), (1.5, 0.6), (3.0, 0.95), (2.0, 1.0) | the 20-row table; round trip NTU within 1e-9 |
| RC-C | Coil C: 100,000 BTU/hr, 10 GPM, 2,000 CFM, EWT 180, EAT 60, counter flow, heating | nominal UA 1157.15158 BTU/hr·F, NTU 0.5257920461; at nominal flows Q = 100,000 (1e-9), T_air,out 105.4384763; part (50 % water, 70 % air, 170/65) Q 56864.82571, ε 0.3515443583, UA 761.720486; low (5 % water) Q 14431.29941 |
| RC-X | Coil X: 60,000, 12 GPM, 2,500 CFM, EWT 44, EAT 80, cross flow unmixed, cooling | UA 3389.370309; at nominal Q = 60,000; part (60/60 %, 44/78) Q 35468.18998, ε 0.6563314802 |
| RC-M, RC-P2, RC-U | Coil C as water-mixed, parallel, air-mixed | UA 1181.005919, 1209.536606, 1179.136365; M part Q 56691.21544 |
| RC-I | Inverse: coil C, 1,600 CFM at 65 F to 95 F, EWT 170 | m_w 1772.927027 lb/hr (3.635386119 GPM), ε 0.2857142857, T_w,out 140.4924183 |
| RC-R1 | One cooling room, 24,000 BTU/hr at 75 F, coil setpoint 55 F (V2.1-3) | m 4994.194831 lb/hr, 1080.03097 CFM at 55 F |
| RC-R2 | Heating room, 30,000 at 70 F, supply 95 F | m 4994.194831, 1163.970657 CFM |
| RC-N | Two cooling rooms on one coil, 24,000 at 75 F and 12,000 at 72 F, setpoint 55 F, duct junctions for supply split and return mix (V2.1-4) | m 4994.194831 and 2937.761665; total 7931.956496; mixed return 73.88888889 F; coil load 36,000; return CFM 1778.29807 |
| RC-S | Coupled (V2.1-6): chiller 44 F; C1 = (60,000, 12 GPM, 2,500 CFM, 44/78, counter, setpoint 55) serving RC-N's rooms; C2 = (40,000, 8 GPM, 1,800 CFM, 44/78, cross unmixed, setpoint 56) serving one room 20,000 at 74 F; coils in parallel | C1: m_w 3334.001759 (6.658111723 GPM), ε 0.6319702602, UA 2450.603788, T_w,out 54.77612021. C2: m_air 4624.254473, m_w 1895.448777 (3.785273864 GPM), ε 0.6, T_w,out 54.53012201. Chiller: 5229.450536 lb/hr, return 54.6869554 F, load 56,000 = Σ coil loads |
| RC-K | Capacity: coil C, boiler 170 F, heating room 96,000 at 65 F, coil setpoint 120 F, `max_water_gpm` absent | `coil_capacity_exceeded`; Q(2×) 89268.7724; max leaving air 116.1435675 F; the limit is 20 GPM on the nominal basis (the message says "20.00 GPM (2 × nominal)"; the same mass flow is 19.9292119 GPM at the 170 F inlet). With setpoint 110 F it solves: ratio 1.485318567, 14.80061423 GPM at the inlet (14.85318567 GPM on the nominal basis) |
| RC-K-max | RC-K at the 110 F setpoint with `max_water_gpm` set (owner decision, 57.5) | 14.5 GPM (ratio 1.45 < 1.485318567): `coil_capacity_exceeded`, the message says "14.50 GPM (set on the coil)", and its leaving air temperature equals `operate` at m_w,max to the printed decimal and is below 110 F. 15 GPM: it solves with ratio 1.485318567, as in RC-K. 20 GPM: results bit-identical to the field being absent. 9.99 GPM: `invalid_parameter` on `parameters.max_water_gpm` (below the 10 GPM nominal); 10 GPM is accepted |
| RC-B | Nominal bound: coil C as parallel flow at 200,000 BTU/hr | `invalid_parameter`, "at most 181,910 BTU/hr" (181909.8928) |
| RC-V1…RC-V15 | Rooms in series and the three room airflow modes (V2.1-10) | 67.6 (`docs/reference/series_rooms_ref.out.txt`) |
| RC-V16…RC-V20 | Directions on real flows (T15 round 1), the transient reversal (RC-V19: a known limitation since Q-V2.1-16; `ok` from V2.1-T18b, 67.10.13) and equal room loads (T17) | 67.6 and 67.10.10 (`series_rooms_ref.out.txt`) |
| R, R0, R-B2 | Example R of 15.2 and its variants under the general proxy rule (T17) | R: `ok`, X 4.640771319312989 lb/hr Ja → Jb (the v1 value), 0 re-orientations; R0: `zero_flow` on X only; R with X replaced by B2 at 180 F: `ok`, B2 carries X's flow (67.10.10) |

**By layer:**

- **Golden (T1):** byte-identical v1 and v2 responses for every existing fixture, for the whole phase.
- **Unit (T2, T3):** RC-P, RC-E, RC-C/X/M/P2/U, RC-I, RC-B. Also:
  - the regularization functions at their branch points (`regNonZeroPower` at |x| = 0.1 ± ε, `spliceFunction` at ±0.9999999999, `smoothMin` and `smoothMax` inside and outside ±delta);
  - Q(m_w) non-decreasing on 20,000 grid points of [0, 2 m_nom] for C and X;
  - Q(0) = 0;
  - the maximum water flow (57.5): `water_flow_for` with `max_water_lb_hr` None and Some(2 × nominal) gives bit-identical results; RC-K at 110 F with Some(1.45 × nominal) gives `CapacityExceeded` and with Some(1.5 × nominal) gives `Flow` at ratio 1.485318567; Some below nominal gives `MaxWaterBelowNominal`.
- **Network (T6):** RC-R1, RC-R2, RC-N. Also:
  - mass balance at every duct junction (1e-9 relative);
  - energy balance (Σ room loads = coil load, 1e-9);
  - return air at the setpoint (1e-9 F);
  - every air error case of 56 and 58.2.
  - The V2.1-4 "same solver code" check is a test that runs the air network through the same `flow::solve_flows` and `thermal::solve_thermal` functions (no air-specific copy exists to call), plus the reviewer's reading of the diff.
- **Series rooms (T15):** RC-V1…RC-V15 with exact messages, the RC-V3, RC-V4 and RC-V9 boundaries, the lead-in (RC-V10, RC-V11), the all-Transfer error (RC-V12, RC-V14), three rooms in one stream, defaults and inputs, and order independence (V2.1-T15 criteria).
- **Proxy rule (T17):** R, R0, R-B2 and RC-V20, the rule-failure precedence, a unit test that every proxy equals the seed step's flow bit for bit, and a source-text test that no proxy formula per kind is left (V2.1-T17 criteria).
- **Directions at convergence (T16): dropped (Q-V2.1-16, 67.10.12).** The follow-up V2.1-T18 is gated on the 576-case RC-V19 sweep plus G2–G8 (67.10.12).
- **Settled flows (V2.1-T18b, 67.10.13):** `settled_flow_sweep.rs`, the permanent 576-drawing sweep with the closed form computed in the test and the four class counts asserted; G2–G11; RC-V19 through `system::solve_air` and end to end with an Air side coil; the forward-wins drawings; the trigger-off unit test; the one-loop source-text tests (L63).
- **Coupled (T7):** RC-S (every room setpoint, every coil setpoint, the water mass and energy balance), RC-K, RC-K-max, `airside_coils_in_series`, `coil_water_temp_unusable` (chiller 58 F, setpoint 55 F), `setpoint_wrong_side` on a coil, and `not_converged` with an Air side coil (`calculate_with_max_iter(…, 1)` on a mixing loop).
- **Contract (T4, T7):** every v3 fixture validates against its schema; every `results/*.result.json` validates against the result schema; v2 → v3 migration gives identical numbers (V2.1-2).
- **UI (T8–T12):** jsdom tests per card (criteria below). Real-browser checks by the tester on Chromium, with screenshots and a `TEST_REPORT.md` under `docs/tasks/<card>/`.
- Existing tests pass **unedited**, except the lines listed in 59.6 and in each card's Files list.

---

## 63. Risks and open questions (v2 Phase 1)

### 63.1 SPEC open questions: the owner's answers (review of 2026-12-07)

The owner approved every proposal except number 2, which became an input (L14).

| # | SPEC question | Answer |
|---|---|---|
| 1 | Default coil type for new coils | **Confirmed by the owner (2026-12-07): Direct load** (L24). A new Air side coil would show "no air flow" until its air side is drawn. Switching the type is one Inspector change. Revisit in Phase 2. |
| 2 | Maximum water flow for "cannot reach setpoint" | **Owner decision (2026-12-07): a settable maximum flow on each Air side coil, defaulting to 2 × design.** It is the optional input `parameters.max_water_gpm` (GPM, the same basis as the nominal water flow). Absent means 2 × the nominal water flow. When present it must be > 0 and ≥ the nominal water flow (L14, 57.2, 57.5). The message quotes the limit in GPM, says whether it is the default or set on the coil, and gives the leaving air temperature it would reach (58.3). |
| 3 | Reference data | **Confirmed by the owner (2026-12-07): hand calculation from the Modelica v14.0.0 equations** (`docs/reference/airside_ref.py`), with water from `iapws==1.5.5` IAPWS97, independent of the engine code. **If the owner can run Modelica later:** simulate `Buildings.Fluid.HeatExchangers.DryCoilEffectivenessNTU` (Medium1 = `Buildings.Media.Water`, Medium2 = `Buildings.Media.Air`, steady boundary conditions, the RC-C and RC-X nominal and part-flow points). Send Q, ε, UA and the outlet temperatures, and a follow-up card adds them as `engine/tests/data/modelica_reference.json`. Expect up to about 0.4 % difference, from Modelica's constant water cp (L9). That test would therefore use a 0.5 % tolerance. |
| 4 | Duct junction type | **Decided:** the existing junction type in its own array (`duct_nodes`), with ducts as pipes in `ducts` (L6). |

### 63.2 Questions this plan answers with a default (Q-V2.1-…)

| # | Question | Default |
|---|---|---|
| Q-V2.1-1 | Should air density follow `Buildings.Media.Air.density` (constant 1.2 kg/m³) or the ideal gas law? | The ideal gas law via `density_pTX` (L8), as R19.2 says. Only CFM depends on it. Against the constant 1.2 kg/m³, CFM differs by about 3 % at 55 F and 5 % at 95 F. |
| Q-V2.1-2 | Should a user-set maximum water flow be allowed below the nominal water flow? | **No** (an engine cross-field rule, 57.2). The coil could not then run at its own rating point, which is almost always a stale value after a nominal edit or a unit slip. Equal is allowed and there is no upper bound. The owner can relax this to "> 0 only" with a one-line engine change and one test, if a valve-limited coil below its rated flow needs modelling. (This replaces the earlier question "should the ratio be a coil input?", which the owner answered with yes, L14.) |
| Q-V2.1-3 | What happens to an Air side coil in series with a Direct load coil? | The v1 series rule (L17). Usually that gives `flow_conflict`, because the two rarely need the same flow within 0.5 %. |
| Q-V2.1-4 | Where does a new coil appear in the Airside view? | At its Water view grid position (L21). It may overlap a room, and the user moves it. |
| Q-V2.1-5 | What happens to ducts on a coil changed from Air side to Direct load? | Their ends on the coil become open ends (60.3), so no drawing work is lost. Undo restores them. |
| Q-V2.1-6 | Can copy and paste cross views? | No. Airside copy takes rooms only, and paste stays in the view of origin (60.1). |
| Q-V2.1-7 | Mode change on an Air side coil | Only the mode changes. Nominal temperatures that no longer fit the mode give the engine's cross-field `invalid_parameter` message, which says what to edit. |

### 63.3 Deferred Part 5 amendments (made in this PR)

- **§45.2 (and the §42 picture, §45.1 and P3.2-T3 criterion 1):** the backdrop closes the dialog on **`click`** whose target is the backdrop itself, not on `pointerdown`. That is what P3.2-T3 built (`onClick` with `e.target === e.currentTarget`) and what `dialog.test.tsx` tests. The text is changed to match. Behaviour does not change.
- **§48.4, the 1e-9 snap (reviewer finding on P3.2-T4), Q-P3.2-11. Closed: the owner chose Option A on 2026-12-07.**
  - The text did not say whether the snap applies only to converted SI input. As built, `validateField` snaps in **both** systems.
  - **Option A (chosen): keep it in both systems and say so.** An IP entry such as 250.0000000001 is stored as 250. That is harmless: the stored value is the limit itself, and the difference is far below any display precision. It needs no code change, and one rule is simpler to explain.
  - Option B (not chosen): snap only SI input.
  - §48.4 states Option A and records the confirmation. No follow-up card is needed.

### 63.4 Risks

- **The core refactor (T5) is the largest single change.** Mitigations:
  - the golden files (T1) are recorded before it, and the card may not edit them;
  - existing engine tests pass unedited;
  - it adds no feature, so a reviewer can read it as a pure refactor;
  - if it turns out larger than one session, the card splits at the `net.rs` boundary (net + graph + orient first, then flow/thermal/solve) and flags the split on the card instead of merging half a refactor.
- **Port fidelity.** A sign or index slip in `epsilon_C` or `ntu_epsilonZ` would give plausible but wrong numbers. Mitigations:
  - the function vectors (RC-E) test every regime separately;
  - the nominal round trip (Q = Q_nom at nominal flows, 1e-9) tests the whole chain;
  - the reference script is independent of the engine;
  - the owner can add Modelica output later (63.1).
- **Convergence in mixing loops.** Successive substitution can oscillate when an Air side coil's entering water depends strongly on its own return (bypass loops). It then reports `not_converged` per object (58.3), as v1 does for coils. Under-relaxation is a possible later change and is not needed for the SPEC cases.
- **Monotonicity near zero flow.** The regularizations (`regNonZeroPower` below 10 % flow, the `spliceFunction` gains below 0.1 % of CMin_nom) could in principle bend Q(m_w). Bisection needs only a sign change, so it still finds a root. The grid test checks monotonicity for the reference coils.
- **UI lens performance.** `viewDoc` for the Airside view builds new arrays on each doc change. It is memoized per doc reference, and drawings are small (hundreds of objects). The tester checks drag smoothness on a 200-object Airside drawing.
- **Two views confuse selection and undo.** Undo of an Airside edit while in the Water view changes the Airside view, which is not visible. This is accepted: one history is what R20.1 asks for. The owner guide says so.
- **Message wording for SI.** New templates must be added to `messages.ts` (V2.1-T12), or the SI view shows IP numbers in those messages. This is the same risk and mitigation as 50.2.
- **Licence.** The port is a derivative work of BSD-licensed code. The notice must be complete. That is the reason for the owner approval on V2.1-T3.
- **Maximum water flow set far above nominal.** There is no upper bound, so a user can push the n_w law far past its rating data and get an optimistic capacity. The default stays at 2 ×, and the owner guide says so (V2.1-T13). A warning is a possible later change.

### 63.5 Amendments after the owner's review (2026-12-07)

1. **Maximum water flow is an Air side coil input** (owner: "a coil should have a setable maximum flow, it can default to 2x design for now"). Changed: L14, 57.2, 57.3, 57.5, 57.7, 58.3 (message), 59.1, 59.3, 60.3, 60.4, 60.6, 62.2 (wave 6), 62.4 (RC-K, RC-K-max), 63.1 (2), Q-V2.1-2, the 64 dependency table (T11), V2.1-T3, T4, T7, T8, T11, T12 and T13, and 65.
2. **Owner confirmations recorded:** 63.1 items 1 (Direct load default) and 3 (hand-calculated references); 63.3 §48.4 Option A (the snap applies in both systems), so Q-P3.2-11 is closed (48.4, 50.1).
3. **Click priority (PR #67, merged).** Parts 2 and 3 now say that a press anywhere inside a component box selects the component, even where a pipe crosses it, while ports, open-end grips and junctions keep their priority (16.3, 25.2).
4. **Inspector typed fields commit on Enter or blur** (owner decision, card t_67a784a1). Part 5 gains 48.7, with pointers in E17 and 48.3. V2.1-T11's new fields follow the same rule (60.3).
5. **The engine checks ids against the schema pattern** (owner: "Yes I think the id check in the engine would be wise", 2026-12-07). New section 66 and task V2.1-T14 (owner approval before merge); pointers in 59.1, 62.1, 62.2, the 64 legend and table, V2.1-T6, V2.1-T13 and 65. Q-V2.1-8 and Q-V2.1-9 are in 66.6.
6. **Rooms in series (transfer air) and the room airflow modes** (owner decisions 2026-12-08, SPEC PR #77 and PR #82: R19.3, R21.2–R21.6, V2.1-10). New section 67 and task V2.1-T15 (owner approval before merge); pointers in 54, 55.4, 56, 58.2, 59.1–59.3, 59.6, 60.3, 60.5, 62.1, 62.2, 62.4, the 64 legend and table, V2.1-T6, T7, T11, T12 and T13, and 65. The owner answered Q-V2.1-10…Q-V2.1-13 ("Recommendations approved for 1-4"); the answers, including the third airflow mode, Transfer, are in 67 and 67.8.
7. **General flow logic and reverse flow** (owner, 2026-12-08, SPEC PR #84: R19.4, R19.5, R21.3, R21.6; Q1 B, Q2 (b), Q3 on PR #83). New 67.10: stream classes by role, directions judged on real flows, one `reverse_flow` text, the setpoint warning on every room, the R19.4 audit, the T15 fix round, a proposed V2.1-T16, and the Phase 2 reverse-flow note. Pointers in 15.1, 15.2, 62.1, 64 (V2.1-T15) and 67.1–67.8. Q-V2.1-14 and Q-V2.1-15 are open in 67.8.
8. **The general proxy rule and directions at convergence** (owner, 2026-12-08: "recommendations approved for Q14 and 15"). Q-V2.1-14 → (b): every orientation proxy is the load's own flow rule at its seed temperature, with the zero rule kept (67.10.10, new task **V2.1-T17**). Q-V2.1-15 → yes: **V2.1-T16** judges a sensed stream's direction at convergence, with a spike as its first step (67.10.11). Both are owner approval before merge, covered by the blanket approval. Changed: 15.1, 15.2, Q-P2-7 and its risk, 62.1, 62.2, 62.4, the 64 legend and table, V2.1-T7, V2.1-T13, the new V2.1-T16 and V2.1-T17 cards, 65, 67.6 (RC-V19, RC-V20), 67.7, 67.8 and 67.10 (L53–L58, 67.10.5–67.10.8, new 67.10.10 and 67.10.11). `docs/reference/series_rooms_ref.py` prints the T17 proxies and the full RC-V20 result.
9. **V2.1-T16 dropped after its spike** (owner, 2026-12-08, Q-V2.1-16 → C: "I agree with C too"). G1 failed, and the developer's damped warm start (Option B) passed the gate but not the 576-case sweep. The engine lane goes T15 → T17 → T7. RC-V19 stays a known limitation, which V2.1-T13 lists. The follow-up V2.1-T18 (a placeholder, after T7) judges directions and transient room checks on settled flows only, behind the sweep. The 40 first-attempt oscillations are recorded for it. Changed: 62.1, 62.2, 62.4, the 64 legend and table, V2.1-T7, V2.1-T13, V2.1-T16 (marked dropped), 65, 67.6 (RC-V19), 67.7, 67.8, 67.10 (L59–L63, 67.10.5–67.10.8, 67.10.11) and the new 67.10.12, with the sweep evidence in `docs/tasks/t_caef2464/sweep/`.
10. **V2.1-T18 written** (owner, 2026-12-09: start it, "yes"; T7 merged at fe17926). The 67.10.12 placeholder becomes two cards, V2.1-T18a (spike, docs-only) and V2.1-T18b (build, owner approval before merge), with the design, the gate and the permanent sweep in 67.10.13. Two owner questions are open: Q-V2.1-17 (two steady states; recommended: the forward state wins) and Q-V2.1-18 (the 40 oscillations; recommended: a relaxation only on detected oscillation). Changed: 62.1, 62.2, 62.4, the 64 legend and table, the new V2.1-T18a and V2.1-T18b cards, 65, 67.6 (RC-V19), 67.7, 67.8, 67.10.1 (L64–L71), A7, A10, 67.10.12 and the new 67.10.13.
11. **Q-V2.1-17 and Q-V2.1-18 answered** (owner, 2026-12-11):
    - Q-V2.1-17 → **(a)**: the drawn (forward) state wins.
    - Q-V2.1-18 → **(b)**: a relaxation that only a detected oscillation turns on.

    L66 and L68 are confirmed as written. The T18a spike was built on these answers (item 12).
12. **V2.1-T18 parked** (owner, 2026-12-11, Discord, option A). The T18a spike (card t_f8a33a28, `docs/tasks/t_f8a33a28/SPIKE.md` on `spike/v2-1-t18-settled-flows` at a50ea19, never merged) failed its gate.
    - **Criterion 2.** The best variant still failed 113 of the 327 valid forward drawings. It is the feasible start: one load's flow is doubled until the drawn orientation's flow solve accepts, and the trigger runs at rho 0.3. It gave 214 ok, 75 `reverse_flow` and 36 room errors. Main gives 103 ok. No variant reached 327.
    - **G10.** With the oscillation trigger on, existing tests failed (`direction.rs`, `coupled.rs`, `series_rooms.rs`, `airside_network.rs`, `contract_v3.rs`). The trigger also fired on systems that converge today, so Q-V2.1-18 (b)'s byte-identical goldens were not met.

    Neither V2.1-T18a nor V2.1-T18b will be built in v2 Phase 1 or Phase 1.1. RC-V19 stays a known limitation (67.6), and it and the spike's findings fold into the v2 Phase 2 engine design. The v2 Phase 1 engine lane ends with V2.1-T7. Part 7 (v2 Phase 1.1) uses the free engine lane for R31 and does not order anything around T18b. Changed: 62.2 (note), the V2.1-T18a and V2.1-T18b cards (status line), 67.10.13 (status line) and Part 7.

---

## 64. v2 Phase 1 task list

Legend:
- **Owner approval before merge:**
  - V2.1-T3: third-party licensed port and the notice;
  - V2.1-T4: contract change, a new schema version and new issue codes;
  - V2.1-T8: stored-data migration of the autosave key and the file format;
  - V2.1-T14: contract behaviour change: a pattern-breaking id that used to calculate now gets HTTP 422 `schema_violation` (66);
  - V2.1-T15: contract change within v3 (two room inputs with three airflow modes, one result field, the new warning code) and a behaviour change for rooms in series (67), plus the round-1 orientation change on the water path (a source stream with a negative proxy and a positive real flow now solves; 67.10). Covered by the owner's blanket approval of 2026-12-08;
  - V2.1-T17: behaviour change on the water path that partly reverses the owner's 2026-12-03 proxy-zero outcome, as the owner decided (Q-V2.1-14 (b), 67.10.10: example R now solves). Covered by the blanket approval of 2026-12-08;
  - V2.1-T16: **dropped after its spike** (Q-V2.1-16 → C, 67.10.12); nothing of it merges. Its follow-up is V2.1-T18a (the spike, a docs-only PR that merges on ACCEPT) and V2.1-T18b below;
  - V2.1-T18b: behaviour change on both media: drawings that only look backwards on the first guess now solve, room checks are judged on settled flows, and the stage-4 loop becomes one (67.10.13). It also carries the owner's answers to Q-V2.1-17 and Q-V2.1-18, and under Q-V2.1-18 (c) a golden re-record;
  These merge only after the owner approves on the PR. The others merge on green CI and an ACCEPT.
- "Files" lists the only files a task may create or edit, plus new test files beside them. Tester evidence goes under `docs/tasks/<card>/`. Tester test files follow 39.3.
- Every code task must be green on `ci` and `portability (windows)` on its exact head (62.3). Engine cards pass `cargo fmt --check`, `cargo clippy -D warnings` and `cargo test --workspace` in the sandbox or CI. UI cards pass `npm run lint && npm run typecheck && npm test && npm run build`.
- Every engine card after V2.1-T1 keeps `engine/tests/golden/**` byte-identical and does not edit it.

| Wave | Task | Depends on |
|---|---|---|
| 1 | V2.1-T1 Golden results for existing fixtures | – |
| 1 | V2.1-T2 Air medium | – |
| 2 | V2.1-T3 Dry coil port and attribution (**owner approval**) | – |
| 2 | V2.1-T4 Contract v3: schemas, model, codes, interim calculation (**owner approval**) | T1 |
| 3 | V2.1-T14 Engine id pattern check (**owner approval**; engine lane, before T5) | T4 |
| 3 | V2.1-T5 Generic network core (refactor, no behaviour change) | T1, T2, T4 (after T14 in the engine lane, 66.5) |
| 3 | V2.1-T8 UI contract v3, migration and storage (**owner approval**) | T4 |
| 4 | V2.1-T6 Air network: rooms and coil air outlets | T5, T14 |
| 4 | V2.1-T9 Water and Airside views | T8 |
| 4–5 | V2.1-T15 Rooms in series and the room airflow modes (**owner approval**; engine lane, after T14, before T7) | T6, T8, T14 |
| 5 | V2.1-T17 The general orientation proxy (**owner approval**; engine lane, after T15, before T16) | T15 |
| – | ~~V2.1-T16 Judge a sensed stream's direction at convergence~~ **dropped after its spike** (Q-V2.1-16 → C, 67.10.12) | – |
| 5 | V2.1-T7 Coupled solve and Air side coil results | T3, T6, T15, T17 |
| 5 | V2.1-T10 Airside canvas: rooms, coil air ports, ducts | T9 |
| 6 | V2.1-T11 Inspector: rooms, coil type, Air side fields | T7, T9, T10, T15, Enter/blur fix (t_67a784a1) |
| 6 | V2.1-T12 Results: rooms, ducts, Air side coils, SI | T7, T10, T15 |
| 7 | V2.1-T13 Owner guide and traceability (docs only) | T1–T12, T14, T15, T17, P3.2-T9 |
| 8 | V2.1-T18a Spike: directions and room checks on settled flows (docs-only PR; engine lane, after T7; 67.10.13) | T7 |
| 9 | V2.1-T18b Directions and room checks judged on settled flows (**owner approval**; engine lane; after the owner answers Q-V2.1-17 and Q-V2.1-18; 67.10.13) | T18a |

---

### V2.1-T1: Golden results for existing fixtures

- **Depends on:** none
- **Build:** `engine/tests/golden.rs`:
  - for every request fixture under `schema/examples/` whose `version` is 1 or 2 (every subfolder except `results/` and `v2/results/`, which hold responses), compute `calculate_json(text)` and serialize it with `serde_json::to_string_pretty`;
  - compare it **byte for byte** with `engine/tests/golden/<path with / replaced by __>.json`;
  - with the environment variable `FLUID_UPDATE_GOLDEN=1` the test writes the files instead, used once on this card;
  - a missing golden file fails the test, as does a golden file whose fixture no longer exists.
  No engine source change.
- **Files:** `engine/tests/golden.rs` (new), `engine/tests/golden/**` (new), `.gitattributes` (new, one line).
- **Acceptance criteria:**
  1. The golden files are generated from the card's base commit, which is main with no engine source change. The PR diff touches no file under `engine/src/`.
  2. The test passes. Changing any single byte of any golden file makes it fail, naming the fixture (the tester checks this by editing one locally).
  3. Every fixture is covered: the count of golden files equals the count of v1/v2 fixtures, and the test asserts that count.
  4. `ci` and `portability (windows)` are green on the exact head. **Line endings:** the repo has no `.gitattributes`, so a Windows checkout may turn LF into CRLF. The card adds `.gitattributes` with `engine/tests/golden/** -text` (this file is within Files), and the test compares bytes exactly.
- **Tests required:** `golden.rs`.

### V2.1-T2: Air medium

- **Depends on:** none
- **Build:**
  - 55.2 and 55.3: `engine/src/air.rs` and `engine/src/medium.rs`, with every constant and function named there;
  - doc comments citing the Modelica sources (61);
  - `units::cfm_from_mass_flow`.
  The `Medium::Water` methods delegate to `water.rs` without changing it. Nothing calls `Medium` yet.
- **Files:** `engine/src/air.rs`, `engine/src/medium.rs` (new), `engine/src/units.rs` (one function), `engine/src/lib.rs` (`pub mod` lines), `engine/tests/air.rs` (new).
- **Acceptance criteria:**
  1. **RC-P air:** cp, R, ρ at 55, 60, 68 and 75 F, h at 55 and 75 F match `airside_ref.out.txt` within 1e-9 relative. `temperature_from_enthalpy_f(enthalpy_btu_lb(t)) == t` within 1e-12 F for 1,000 seeded values in range.
  2. **Range:** −99.67 and 302 are accepted, while −99.68, 302.01 and NaN return `Err(OutOfRange)`, for every function.
  3. **Water delegation:** for 200 seeded temperatures, `Medium::Water.enthalpy_btu_lb(t)` is bit-identical to `water::enthalpy_btu_lb(t)`, and the same holds for T(h), cp and ρ. `Medium::Water.range_text()` is `"32 to 250 F"`.
  4. `cfm_from_mass_flow(4994.194831, ρ(55 F))` = 1080.03097 (1e-6).
  5. `water.rs` is unchanged (the diff), the golden files are unchanged, and every existing test passes unedited. `ci` and `portability (windows)` are green on the exact head.
- **Tests required:** `air.rs`.

### V2.1-T3: Dry coil port and attribution (owner approval before merge)

- **Depends on:** none
- **Build:** section 57 and 61:
  - `engine/src/drycoil.rs` with the 57.7 API;
  - the regularization functions and the ε-NTU functions for the five regimes;
  - `RatedCoil::new`, `operate` and `water_flow_for`, `DEFAULT_MAX_WATER_FLOW_RATIO` and the optional `Nominal::max_water_lb_hr` (57.5, 57.7);
  - internals in SI (L12);
  - attribution comments on every ported function;
  - `THIRD_PARTY_NOTICES.md` with the verbatim v14.0.0 licence text and the MSL notice;
  - one README line.
  No network or graph code.
- **Files:** `engine/src/drycoil.rs` (new), `engine/src/lib.rs` (`pub mod drycoil;`), `engine/tests/drycoil.rs` (new), `THIRD_PARTY_NOTICES.md` (new), `README.md` (one line).
- **Acceptance criteria:**
  1. **RC-E:** all 20 ε values match within 1e-9 relative, and `ntu_epsilonZ(epsilon_ntuZ(NTU, Z), Z)` = NTU within 1e-9 for each row (regime 3 by bisection).
  2. **Regularizations:** at their branch points (62.4) each function equals the reference implementation in `airside_ref.py` within 1e-12, and it is continuous across each branch (|f(x⁺) − f(x⁻)| < 1e-9).
  3. **RC-C, RC-X, RC-M, RC-P2, RC-U:** the nominal UA, NTU and Z, and the operating Q, ε, UA and outlet temperatures, match within 1e-6 relative. At nominal flows and temperatures Q = Q_nom within 1e-9 relative for all five configurations (V2.1-5, second bullet).
  4. **RC-I:** `water_flow_for` returns `Flow(1772.927027)` within 1e-6, and `operate` at that flow gives Q = q_req within 1e-9.
  5. **Limits:**
     - RC-K: at the 120 F setpoint the result is `CapacityExceeded { q_max ≈ 89268.7724 }`, and at 110 F it is `Flow` with ratio 1.485318567;
     - EWT on the wrong side gives `WaterTempUnusable`;
     - RC-B gives `EffectivenessTooHigh { max ≈ 181909.8928 }`;
     - nominal EWT on the wrong side for the mode gives `WrongDirection`.
  6. **Maximum water flow (57.5):** with `max_water_lb_hr` None and with Some(2 × nominal), `water_flow_for` returns bit-identical results (RC-I and RC-K); at the RC-K 110 F point, Some(1.45 × nominal) gives `CapacityExceeded` with q_max = Q(m_w,max) from `operate`, and Some(1.5 × nominal) gives `Flow` with ratio 1.485318567 (1e-6); Some(0.999 × nominal) gives `MaxWaterBelowNominal` and Some(1.0 × nominal) is accepted; `max_water_lb_hr()` returns the bracket used.
  7. **Monotone:** Q(m_w) is non-decreasing on 20,000 grid points of [0, 2 m_nom] for C and X, and Q(0) = 0.
  8. **Attribution:**
     - every `pub(crate)` or `pub` function ported from Modelica carries the 61 comment (the reviewer checks the list against 57.1);
     - `THIRD_PARTY_NOTICES.md` contains the v14.0.0 `legal.html` licence text verbatim (the reviewer diffs it against the tag);
     - the README links it.
  9. The golden files are unchanged, and every existing test passes unedited. `ci` and `portability (windows)` are green on the exact head.
- **Tests required:** `drycoil.rs` (criteria 1–7).

### V2.1-T4: Contract v3: schemas, model, codes, interim calculation (owner approval before merge)

- **Depends on:** V2.1-T1
- **Build:** section 59:
  - the v3 request and result JSON Schemas (draft 2020-12, closed objects like v2);
  - `schema/examples/v3/{valid,invalid,engine-invalid,results}/`, with at least the RC-S drawing, a water-only v3 drawing, each new error case and each new invalid structure, plus one valid drawing with `max_water_gpm` set and invalid ones with `max_water_gpm` 0, negative and `null`;
  - `docs/SCHEMA.md`: a new "Version 3" part (request, result, the six codes with messages, migration 59.5, the versions table 59.4, and the optional `max_water_gpm` with its default and its ≥ nominal rule). The v2 text stays as history;
  - `engine/src/drawing.rs`: the v3 serde model with the strict decoding helpers of `model.rs` (`max_water_gpm` as `Option<f64>`: absent gives None, and `null` is refused), `parse_drawing`, and `Drawing::from_v2`;
  - `result.rs`: the six codes, the new result kinds, and a result version of 2 or 3;
  - `lib.rs`: `calculate_json` dispatches on version, with the 59.4 interim for v3, and the `unsupported_version` text "1, 2 and 3";
  - `api`: `SCHEMA_VERSION = 3`;
  - the 59.6 engine and api test edits.
- **Files:** as in 62.1 for V2.1-T4.
- **Acceptance criteria:**
  1. **Schemas:** every `v3/valid` and `v3/engine-invalid` file passes the request schema, every `v3/invalid` file fails it, and every `v3/results` file passes the result schema (engine contract test, as for v2). The Rust model accepts exactly the schema-valid set (the same files). An Air side coil with and without `max_water_gpm` both pass; `max_water_gpm` 0, −1 and `null` are refused by the schema and by the engine, the same way as the other `> 0` coil fields.
  2. **Codes:** `IssueCode::ALL` has 32 codes. The v3 result enum equals it, and the v2 result enum equals it minus the six (59.3).
  3. **Compatibility (V2.1-2, engine part):** the golden files are byte-identical. For every v1 and v2 fixture, the water-only v3 path (`from_v2`, then calculate) gives the same issues and bit-identical v2 fields, in a `version: 3` envelope.
  4. **Interim:** a v3 drawing with a room returns `invalid` with `invalid_parameter` on the room and the interim message, and no numbers.
  5. **Versions:** version 4 gives `unsupported_version` with the new text. `GET /api/v1/health` reports `schema_version: 3`.
  6. Only the 59.6 test lines change among existing tests. `ci` and `portability (windows)` are green on the exact head.
  7. **Tester:** run the API binary in the sandbox; POST every v2 valid fixture and diff the responses against the golden files (identical); POST the water-only v3 example and record the response; record `/health`.
- **Tests required:** `contract_v3.rs` (criteria 1–5); the existing contract tests as edited.

### V2.1-T5: Generic network core (refactor, no behaviour change)

- **Depends on:** V2.1-T1, V2.1-T2, V2.1-T4
- **Build:** sections 55.1, 55.2 and 55.4, core part only:
  - `net.rs`, the neutral network, with the water builder from the v2 `SystemDescription` and from the water part of a `Drawing`;
  - `Graph` carries a `Medium`;
  - `ComponentData` gains `RatedCoil`, `CoilAirOutlet` and `Room` (not yet built by any builder) and the role helpers;
  - orient, validate, flow, thermal and solve use the helpers and `graph.medium`. Messages come from kind names and `range_text`.
  - The old public entry points keep their signatures (`validate::validate`, `solve::calculate_with_max_iter`, `flow::solve_flows`, `orient::analyze` and the `lib.rs` functions).
  No new behaviour.
- **Files:** `engine/src/net.rs` (new), `graph.rs`, `orient.rs`, `validate.rs`, `flow.rs`, `thermal.rs`, `solve.rs`, `lib.rs`, new test `engine/tests/net_core.rs`.
- **Acceptance criteria:**
  1. The golden files are byte-identical, and **every existing engine and api test passes unedited**.
  2. `water.rs` is called only from `medium.rs` (grep in the test or the review). No module outside `medium.rs`, `water.rs` and `air.rs` contains a property formula.
  3. `net_core.rs`:
     - a hand-built air network of one `CoilAirOutlet` source and two loads, built with `net` and solved with `Medium::Air` through the same `flow::solve_flows` and `thermal::solve_thermal`, gives RC-N's mass and energy balance using Direct-load-style loads (Q, dT). The core is medium-generic before rooms exist;
     - the same water network built through `net` and through the old entry point gives identical results.
  4. Clippy is clean with no `allow(dead_code)` added (the new variants are used by `net_core.rs` through `pub` constructors). `ci` and `portability (windows)` are green on the exact head.
  5. **Review gate:** the PR description lists every moved function. The reviewer confirms that no flow or heat-transfer logic exists twice.
- **Tests required:** `net_core.rs`.

### V2.1-T6: Air network: rooms and coil air outlets

- **Depends on:** V2.1-T5, V2.1-T14 (66.5: new v3 fixtures must use pattern-valid ids, which the engine now checks)
- **Build:**
  - section 56 and 58.2;
  - the `net` air builder from a `Drawing`;
  - `system.rs` stages 1–3 (structure, both networks' structural checks, the air solve);
  - the `Room` flow rule and thermal row, `ROOM_MIN_DT_F`;
  - the air error mapping (`no_source` wording, `coil_no_air_flow`, `invalid_port` for wrong-network ends);
  - the coil `setpoint_wrong_side` check after the air solve;
  - room, duct and duct junction results.
  Air side coils still end in the interim error at the water stage (59.4), now only for the coil.
  **Rooms in series (67):** T6's rule for them (the first room governs, later rooms within 0.5 %) is an interim behaviour. V2.1-T15 replaces it, and T6 merges without series changes.
- **Files:** as in 62.1 for V2.1-T6.
- **Acceptance criteria:**
  1. **RC-R1 (V2.1-3):** mass flow and CFM within 1e-6 relative. Return air = setpoint within 1e-9 F.
  2. **RC-R2:** heating room values within 1e-6.
  3. **RC-N (V2.1-4):** both room flows, the junction mixed temperature, the coil air flow and entering air temperature, and the duct CFMs within 1e-6. The mass balance at every duct junction holds within 1e-9 relative, and Σ room loads = m_air·cp·(T_in − T_set) within 1e-9.
  4. **Errors:** one test per case, each with the exact code, `object_id`, `field` and message:
     - `setpoint_wrong_side` (room, cooling and heating; coil);
     - `room_dt_too_small`;
     - `no_source` (room with no coil);
     - `coil_no_air_flow` (no ducts; a loop without rooms);
     - `invalid_port` (duct on a Direct load coil; pipe on a room);
     - `duplicate_id` across a room and a pipe;
     - `temperature_out_of_range` (air).
  5. **Same code:** the test of 62.4 (network part) shows the air solve uses `flow::solve_flows`/`thermal::solve_thermal`. The golden files are unchanged, and existing tests pass unedited.
  6. `ci` and `portability (windows)` are green on the exact head.
- **Tests required:** `airside_network.rs`.

### V2.1-T7: Coupled solve and Air side coil results

- **Depends on:** V2.1-T3, V2.1-T6, V2.1-T15 (67.7) and V2.1-T17 (engine lane order T15 → T17 → T7). V2.1-T16 was dropped after its spike (Q-V2.1-16 → C, 67.10.12), so T7 does not wait for it.
- **Note (67.10.10):** the rated flow rule is also the Air side coil's stage-3 proxy. Stage 3 calls the same seed-flow function as `iterate`'s seed step, so T7 adds no proxy formula; whatever the seed step computes for a rated coil is its proxy (R19.4).
- **Build:**
  - 58.3–58.5: `RatedCoil` built from the coil parameters, with the 57.2 field checks and the cross-field checks (`invalid_parameter` with fields), including `max_water_gpm` (converted at the nominal EWT density into `Nominal::max_water_lb_hr`, None when absent, and the ≥ nominal rule);
  - the rated flow rule in `required_flow`, the clamp and the post-convergence errors, with both forms of the `coil_capacity_exceeded` limit text (58.3);
  - `not_converged` per object when Air side coils exist;
  - the series rule in the water stream analysis;
  - the `air_side` result block;
  - the interim removed;
  - v3 valid and engine-invalid fixtures for RC-S, RC-K, RC-K-max (14.5 GPM and 9.99 GPM) and the series case, with `results/rc-s.result.json`;
  - the `docs/SCHEMA.md` fixture list.
- **Files:** as in 62.1 for V2.1-T7, plus a new tester test `api/tests/v3_live_binary_tester.rs` if the tester adds one.
- **Acceptance criteria:**
  1. **RC-S (V2.1-6):**
     - every room flow and every coil m_w, GPM, ε, UA and T_w,out, and the chiller flow, return temperature and load, within 1e-6 relative;
     - every room's return temperature = its setpoint and every coil's leaving air = its setpoint (1e-9 F);
     - the water mass balance at each junction (1e-9) and chiller load = Σ coil loads (1e-9).
  2. **RC-K:** `coil_capacity_exceeded` with the 58.3 message ("20.00 GPM (2 × nominal)", "116.1 F", "120.0 F"). The 110 F variant solves with ratio 1.485318567 (1e-6).
  3. **RC-K-max (maximum water flow, 57.5):** at the 110 F setpoint, `max_water_gpm` 14.5 gives `coil_capacity_exceeded` whose message says "14.50 GPM (set on the coil)"; 15 solves with ratio 1.485318567 (1e-6); 20 gives results bit-identical to the field being absent; 9.99 gives `invalid_parameter` with field `parameters.max_water_gpm` and the 57.2 message; 10 is accepted.
  4. **Other errors:** `coil_water_temp_unusable` (chiller 58 F, setpoint 55 F); `airside_coils_in_series` on both coils of a two-coil stream, each with `related_ids` the other; a Direct load + Air side series pair gives `flow_conflict` (v1 rule); `not_converged` with `object_id` an Air side coil under `calculate_with_max_iter(…, 1)`; every 57.2 field rule and all three cross-field rules give `invalid_parameter` with the right field.
  5. **Result shape:** an Air side coil result has its v2 fields plus `air_side`, `operate(m_w)` agrees with the load within 1e-9, and `water_dt_f` = |in − out|. A Direct load coil has no `air_side`. All v3 result fixtures validate.
  6. The golden files are unchanged, and existing tests pass unedited. `ci` and `portability (windows)` are green on the exact head.
  7. **Tester:** POST the RC-S, RC-K, RC-K-max (14.5 GPM) and series fixtures to the live binary and compare against the reference table by hand in `TEST_REPORT.md` (three values each; for RC-K and RC-K-max, the quoted limit in the message).
  8. **Rooms in series end to end (67, V2.1-10).**
     - The v3 result's `warnings` are `AirSolution.warnings` (room-id order) followed by the water warnings.
     - Through `calculate_json`:
       - T15's `rc-v1-series-pair.json`, `rc-v4-setpoint-miss.json`, `rc-v5-parallel-user.json`, `rc-v8-series-calculated-match.json`, `rc-v9-series-transfer.json`, `rc-v10-transfer-lead-in.json` and `rc-v13-transfer-return-main.json` give `status: ok` with the 67.6 room values (1e-6), and with RC-V4's warning in the envelope;
       - T15's five series engine-invalid fixtures (`rc-v2…`, `rc-v3…`, `rc-v11…`, `rc-v12…`, `rc-v14…`) give exactly their 67.6 errors;
       - T17's `rc-v20-equal-room-loads.json` gives `status: ok` with the 67.6 values and its one `room_setpoint_missed` warning on R3. The RC-V19 item is skipped: T16 was dropped (67.10.12), so the RC-V19 fixture does not exist, and T7 neither adds it nor pins RC-V19's current `reverse_flow` in a test;
       - the coupled water side of each `ok` case satisfies the RC-S checks (coil leaving air at its setpoint, water mass and energy balance).
     - New result fixtures `results/rc-v1-series-pair.result.json`, `results/rc-v4-setpoint-miss.result.json` and `results/rc-v9-series-transfer.result.json` validate against the v3 result schema.
     - The tester also POSTs RC-V1, RC-V4, RC-V9 and RC-V12 to the live binary.
- **Tests required:** `coupled.rs`.

### V2.1-T8: UI contract v3, migration and storage (owner approval before merge)

- **Depends on:** V2.1-T4
- **Build:**
  - 59.5 and 60.4 (units module part), with L23:
    - `schema.ts` v3 types (rooms, ducts, duct_nodes, coil `airside`, the `parameters` union with the optional `max_water_gpm?: number` on Air side coils, the new result kinds and codes) and `SCHEMA_VERSION = 3`;
    - the v2 types kept in `schemaV2.ts` for migration;
    - `migrate.ts`, v2 → v3 (and v1 → v2 → v3);
    - `checkDrawing.ts`: ajv with the v3 schema, and versions 1/2/3 accepted;
    - `persistence.ts`: key `fluid.drawing.v3`, read order v3, v2, v1, write v3 only;
    - `fileio.ts`: Save writes v3;
    - `ids.ts`: R, DJ, D;
    - `defaults.ts`: room defaults;
    - `ops.addObject` for coils writes `coil_type: 'direct_load'` and `airside`;
  - `Inspector.tsx`/`SameTypeView.tsx`: narrow coil parameters to Direct load where today's fields are read (no new UI);
  - `units.ts`: `airFlow`, `ua` and `ratio`.
  The Water view works exactly as today. There is no Airside UI yet.
- **Files:** as in 62.1 for V2.1-T8.
- **Acceptance criteria:**
  1. **Migration:** a v2 file opens as v3 by the 59.5 rule (a deep-equal test on every v2 fixture and on the AC5 drawing). Migrating a v3 doc returns it unchanged (same reference). v1 files migrate through v2. A migrated file saved and reopened is identical.
  2. **Storage:** with only `fluid.drawing.v2` present, the app loads it migrated and writes `fluid.drawing.v3`. `fluid.drawing.v2` keeps its old value byte for byte. With both keys present, v3 wins. A corrupt v3 value falls back as today.
  3. **Water view unchanged:** every existing UI test passes unedited except the 59.6 lines. The AC5 drawing calculates (with `fetch` mocked to the engine's v3 response) and shows today's cards.
  4. **Units:** the 60.4 reference values hold, the round trip `toIP(fromIP(v))` holds for `airFlow` and `ua` within 1e-12, and the IP functions are the identity (`Object.is`).
  5. **Contract:** the TS issue-code list equals the v3 result schema enum. The v2 schema tests keep their v2 assertions. `checkDrawing` accepts an Air side coil with and without `max_water_gpm` and refuses 0 and `null`. A file whose coil has no `max_water_gpm` is opened and saved without one (the default is never written into the file).
  6. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  7. **Tester, real browser:**
     - load a browser profile holding a main-build autosave (v2), open the new build: the drawing appears unchanged and Calculate gives the same numbers as main (screenshots of both);
     - Save to file shows `"version": 3` with `coil_type` and `airside`;
     - open a v1 and a v2 file;
     - the old key is still present (DevTools).
- **Tests required:** `model/migrate.v3.test.ts`, `storage/persistence.v3.test.tsx`, `units/units.air.test.ts`.

### V2.1-T9: Water and Airside views

- **Depends on:** V2.1-T8
- **Build:**
  - 60.1: `views.ts` (the lens);
  - store view state and the lens in every document action;
  - `ViewSwitch`, per-view viewports, the per-view palette;
  - id allocation over the whole doc;
  - the clipboard view tag;
  - the `deleteGuard` count across views;
  - the Issues panel view switch.
  Rooms render with the generic component node, and ducts with today's pipe style (T10 restyles).
- **Files:** as in 62.1 for V2.1-T9, plus new tests beside them.
- **Acceptance criteria:**
  1. **Lens (unit):**
     - `applyViewDoc(doc, v, viewDoc(doc, v))` returns a doc deep-equal to `doc`, for both views and 20 seeded random documents;
     - Water `viewDoc` arrays are the doc's own (`toBe`);
     - moving a coil in the Airside view changes only `airside.position`;
     - renaming it in either view changes `name`;
     - deleting it in either view removes it, its pipes and its ducts.
  2. **Views (V2.1-1, R20.1):**
     - switching views keeps each view's pan, zoom and selection (stash), changes neither `doc` nor the history, and cancels a pending placement or pipe draft;
     - one Ctrl+Z after an Airside edit, made from the Water view, undoes it.
  3. **Editing in the Airside view:**
     - placing a room (id `R1`) and a duct junction (`DJ1`), and drawing a duct (`D1`) from a coil's `out` to the room's `in`, with routes, segments and junction splits as for pipes;
     - multi-select move of a room, a coil and a duct segment is one undo step;
     - each action is one undo step.
  4. **Ids:** with a hand-written file holding a room with id `J1`, placing a water junction gives a fresh id (not `J1`).
  5. **Clipboard and Issues:** Airside copy of a room and a coil pastes only the room, and pasting in the Water view is refused with the notice. Clicking an issue on a room while in the Water view switches to the Airside view and selects the room.
  6. **No regressions:** every existing test passes unedited (the Water view is the default). Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  7. **Tester, real browser:**
     - V2.1-1 end to end: place two rooms, connect them with ducts and a duct junction to an Air side coil (set the type in the JSON file if T11 is not merged yet), edit a duct like a pipe (move a segment, split at a junction);
     - switch views back and forth, keeping zoom and pan;
     - delete the coil in the Airside view and see it and its pipes gone from the Water view, then undo;
     - screenshots of both views.
- **Tests required:** `model/views.test.ts`, `store.views.test.tsx`, `canvas/viewSwitch.test.tsx`.

### V2.1-T10: Airside canvas: rooms, coil air ports, ducts

- **Depends on:** V2.1-T9
- **Build:** 60.2: the room node, coil rendering per view and coil type, the duct and duct-junction style for both themes, the pipe-tool port rule for Direct load coils in the Airside view, and the room ghost.
- **Files:** as in 62.1 for V2.1-T10, plus new tests.
- **Acceptance criteria:**
  1. In the Airside view:
     - a room shows "Room", its name and two markers;
     - an Air side coil shows two markers at its `airside.connectors` spots;
     - a Direct load coil has the class `coil-direct-airside`, the text "Direct load" and no markers;
     - in the Water view every coil looks as today.
  2. Every duct path has the class `duct` with the two strokes, and every pipe path does not. Duct junctions have `duct-junction`. CSS rules exist for the light and dark themes (read as text).
  3. The pipe tool cannot start or end on a Direct load coil in the Airside view (draft unchanged, no doc change), but can on an Air side coil and a room.
  4. Preferences apply in the Airside view: label size, grid, default layout for a new room, and nudge step (one test each).
  5. **No regressions:** every existing test passes unedited. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  6. **Tester, real browser:** screenshots of the Airside view in both themes (rooms, both coil types, ducts beside a junction); a duct can never be mistaken for a pipe at zoom 0.5, 1 and 2; Direct load coils cannot be connected.
- **Tests required:** `canvas/airsideNodes.test.tsx`, `canvas/ductStyle.test.tsx`.

### V2.1-T11: Inspector: rooms, coil type, Air side fields

- **Depends on:** V2.1-T7 (for the tester's live calculation only), V2.1-T9, V2.1-T10, V2.1-T15 (the room fields' types), and the Enter/blur commit fix of card t_67a784a1 merged (48.7)
- **Amended by 67.5:** the room fields Airflow mode (a three-way select: Calculated, User airflow, Transfer) and Airflow (User airflow only), `ops.setRoomAirflowMode`, criterion 10 and the last tester bullet.
- **Build:** 60.3 and 60.6:
  - room fields;
  - the coil type select and `ops.setCoilType`;
  - `AirSideFields.tsx` (nominal group, configuration, Advanced with r_nominal, n_w, n_a and Maximum water flow);
  - the Maximum water flow field (60.3): empty means the default, with a placeholder showing 2 × the nominal water flow in the current units; a committed number sets `max_water_gpm`, and a committed empty draft removes it;
  - validation rules with SI limits rounded inward (L29);
  - SameTypeView for rooms and Direct-load-only coils;
  - unit labels and input through `units.ts` (`airFlow` for CFM fields, `volFlow` for both water flows);
  - every new typed field commits on Enter or blur only, using the 48.7 mechanism (no second commit path).
- **Files:** as in 62.1 for V2.1-T11, plus new tests.
- **Acceptance criteria:**
  1. **Same fields in both views (R20.3):** for one Air side coil, the Inspector in the Water and the Airside view shows the same fields with the same values. An edit in one view shows in the other, and is one undo step.
  2. **Type change:**
     - Direct load → Air side gives the 60.6 defaults for its mode;
     - Air side → Direct load gives today's defaults with the mode kept, and ducts on the coil keep their routes with open ends;
     - each is one undo step, and undo restores everything (deep-equal).
  3. **Validation:**
     - every 57.2 and 56 rule refuses its bad values with the IP message and, in SI, with the inward-rounded limits (for example "Must be between -73.1 and 150 °C.");
     - existing messages are unchanged (`Must be between 0 and 121.1 °C.`);
     - an invalid field disables Calculate as today.
  4. **SI input:** 500 L/s in Air flow stores `500 / L_S_PER_CFM` CFM. `20` °C as a room setpoint stores `68`.
  5. **Maximum water flow (L14, 57.5):**
     - with the field absent, the input is empty and its placeholder reads "2 × nominal = 8 GPM" for the heating defaults (IP) and "2 × nominal = 0.5047 L/s" (SI). After the nominal water flow is changed to 5 GPM and committed, it reads "2 × nominal = 10 GPM", and the doc still has no `max_water_gpm`;
     - committing `15` stores `max_water_gpm: 15` as one undo step; committing an empty draft removes the key (deep-equal to the doc before it was set) as one undo step;
     - `0` and `-1` show "Must be greater than 0." and are not stored; `1` L/s in SI stores `1 / L_S_PER_GPM` GPM;
     - a value below the nominal flow is stored (the rule is engine-only, 60.3), and after Calculate (with `fetch` mocked to the engine's response) the coil's Inspector Issues show the 57.2 `invalid_parameter` message.
  6. **Enter or blur (48.7):** for a room field, an Air side nominal field and Maximum water flow: key-by-key typing (userEvent) stores nothing until Enter or blur; Enter and blur each commit one undo step; Esc reverts the draft; an invalid draft is not stored and keeps Calculate disabled.
  7. **Multi-edit:** two rooms edit together. A mix of Air side and Direct load coils shows the mixed view.
  8. **No regressions:** every existing test passes unedited. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  9. **Tester, real browser:**
     - enter the RC-S coils and rooms through the Inspector only (IP), Save, and compare the file with `schema/examples/v3/valid/rc-s.json` (same parameters, and no `max_water_gpm`);
     - repeat one coil in SI;
     - check the Advanced section and the type change with ducts attached;
     - set Maximum water flow to 14.5 GPM on the RC-K coil at the 110 F setpoint, Calculate and screenshot the `coil_capacity_exceeded` message quoting "14.50 GPM (set on the coil)"; clear it and Calculate again (it solves);
     - type key by key (never `fill()`), and check that nothing is stored before Enter or blur, and that Esc reverts;
     - **rooms in series (V2.1-10):**
       - build RC-V1 (67.6) through the Inspector, Calculate, and check R2's room temperature 74.8 F and the coil load;
       - change R2's airflow to 1250 and screenshot both `flow_conflict` messages;
       - set R2's load to 6,100 and screenshot the `room_setpoint_missed` warning with the numbers still shown;
       - set R2 back to 4,000 and to Transfer (RC-V9): the Airflow field disappears, Calculate gives no issue, and R2's room temperature is 74.8 F;
       - set R1 to Transfer too (RC-V12): Calculate gives the `flow_undetermined` message on R1 and on R2, and screenshot it;
       - repeat one step in SI (L/s).
  10. **Airflow mode (67.5):**
      - a new room has neither field and shows the Airflow mode select at "Calculated", with the three options Calculated, User airflow and Transfer, and no Airflow field;
      - switching to User airflow is one undo step that writes `airflow_mode: 'user'` and shows the empty Airflow field with its hint;
      - committing `1313` stores `airflow_cfm: 1313`, and `500` L/s in SI stores `500 / L_S_PER_CFM`;
      - `0` and `-1` show "Must be greater than 0." and are not stored;
      - switching to Transfer is one undo step that writes `airflow_mode: 'transfer'`, removes `airflow_cfm` and shows no Airflow field and the Transfer hint;
      - switching back to Calculated is one undo step that removes `airflow_mode` and `airflow_cfm`; switching to User airflow again shows an empty Airflow field (R21.2, no pre-fill, also when the room has a result);
      - undo of a switch restores the earlier mode and airflow (deep-equal);
      - choosing the mode a room already has stores nothing and adds no undo step;
      - two rooms edit their airflow mode together; Airflow shows in the multi-edit only when both are in User airflow mode, and then edits both;
      - the field follows 48.7 (criterion 6).
- **Tests required:** `inspector/airside.test.tsx`, `inspector/room.test.tsx`, `inspector/validation.air.test.ts`, `inspector/maxWaterFlow.test.tsx`, `inspector/roomAirflow.test.tsx`.

### V2.1-T12: Results: rooms, ducts, Air side coils, SI

- **Depends on:** V2.1-T7, V2.1-T10, V2.1-T15
- **Amended by 67.5:** the room's "Airflow mode" row (Calculated, User airflow, Transfer) and "Room temperature" label, the ` apart` ΔT rule, SI samples of every 67 template, and criterion 7.
- **Build:** 60.5: `format.ts` (`resultLines`, `pipeLabel` and `resultRows` with `view` and the new kinds); `ObjectResults.tsx` (Air side coil groups); node cards and duct labels per view; and `messages.ts` (CFM, BTU/hr·F, the `within` ΔT prefix), tested on every new engine template.
- **Files:** as in 62.1 for V2.1-T12, plus new tests.
- **Acceptance criteria:**
  1. **Formatting (unit):**
     - with `view` omitted, every function returns today's output (`format.test.ts` passes unedited);
     - for a room, a duct, a duct junction and an Air side coil in each view, the lines and rows are as in the 60.5 table, in IP and SI, with decimals 0–3 and `'standard'`;
     - the Card values checkboxes apply to air lines.
  2. **Canvas (V2.1-8):** with the RC-S result (fixture from T7):
     - Airside cards show air values, and Water cards show water values;
     - Show results hides both;
     - SI shows L/s, kg/s and °C.
  3. **Messages:** one sample of each new template converts to SI as expected, and IP stays verbatim. For `coil_capacity_exceeded` both limit forms are tested: "20.00 GPM (2 × nominal)" and "14.50 GPM (set on the coil)" convert the flow to L/s and keep the words in brackets. The 57.2 `max_water_gpm` message converts both GPM values.
  4. **No drawing effect:** `doc`, history and `result` references are unchanged by display changes.
  5. **No regressions:** every existing test passes unedited. Lint, typecheck, tests and build pass. `ci` and `portability (windows)` are green on the exact head.
  6. **Tester, real browser (V2.1-6, V2.1-7, V2.1-8):**
     - build RC-S in the app and Calculate. Check three room CFMs, both coil GPMs and the chiller return temperature against 62.4 by hand in `TEST_REPORT.md`;
     - produce each V2.1-7 error in the app and screenshot its message in the Issues panel and the tooltip, in IP and SI;
     - check Show results, decimals and SI in both views.
  7. **Rooms in series and airflow mode (67, V2.1-10):**
     - with the RC-V4 result (from T7's fixture), R2's Inspector Results show "Airflow mode: User airflow" and "Room temperature" 76.3 F (IP, standard decimals), the warning is in the Issues panel and R2 is outlined as a warning;
     - with the RC-V9 result, R2 shows "Airflow mode: Transfer" and "Room temperature" 74.8 F; a Calculated room shows "Return temperature";
     - in SI, each of these converts every quantity and keeps the words: one sample of the follower and governor `flow_conflict` messages (67.2.4), the series wording (67.2.5), the User airflow and Transfer warnings (67.2.6), both lead-in messages (67.2.8, including "a net 6000 BTU/hr"), the all-Transfer message (67.2.9), the Transfer `reverse_flow` text (67.3, `orient.rs`) and both 67.3 input messages;
     - `room_dt_too_small`, in T6's form and in the 67.2.8 lead-in form, converts "within 0.1 F" and "at least 0.1 F apart" as ΔT (0.1 F → `0.1 K` at standard decimals, never an absolute temperature such as `-17.7 °C`), and the absolute temperatures in it as °C.
- **Tests required:** `results/airsideFormat.test.ts`, `results/airsideCards.test.tsx`, `units/messages.air.test.ts`.

### V2.1-T13: Owner guide and traceability (docs only)

- **Depends on:** V2.1-T1…T12, V2.1-T14…T17 and P3.2-T9 merged
- **Build:** `docs/OWNER_GUIDE.md`:
  - a new section "v2 Phase 1: the Airside view":
    - the two views and the switch;
    - rooms;
    - ducts and duct junctions;
    - coils in both views;
    - coil types and every Air side input with its default and meaning, in owner words, including the optional Maximum water flow (empty means 2 × the nominal water flow, which follows nominal edits; a typed value stays put and must be at least the nominal flow; far above 2 × the rating is an extrapolation);
    - how the calculation runs (air first, then water);
    - the maximum water flow limit and the `coil_capacity_exceeded` message that quotes it;
    - every new error and what to do about it;
    - units (CFM and L/s);
    - attribution (where the notice is);
  - a traceability section for R19–R24 and V2.1-1…V2.1-9 → test files and `docs/tasks/<card>/` folders;
  - the 63.1 owner answers (review of 2026-12-07);
  - that every Inspector field commits on Enter or blur, and Esc reverts it (48.7);
  - Limitations: sensible only, no outside air, Air side coils not in series, undo of the hidden view's edits (63.4), and the RC-V19 transient reversal (67.10.6, 67.10.12);
  - rooms in series (transfer air) and the three airflow modes (Calculated, User airflow, Transfer), as in 67.5, with the owner answers to Q-V2.1-10…13 (0.5 CFM match, 0.5 °F warning, the Transfer mode, no pre-fill);
  - how directions are decided (67.10.10, 67.10.11), in owner words: the engine first guesses each flow from what each coil or room needs at its supply temperature, and a cross pipe or branch whose flows cancel exactly at that temperature is `zero_flow`, an input mistake (loads that only look balanced, such as 40000 BTU/hr at dT 20 against 80000 at dT 40, solve); the direction of a branch with a boiler, chiller, coil outlet or Transfer room is judged on the first calculation pass that shows it backwards (V2.1-T16 was dropped, 67.10.12), so a branch that runs forward once the flows settle but backwards on the first guess gets `reverse_flow`. List this under Limitations with RC-V19 as the example, in owner words: R3's branch carries 1,249 lb/hr forward when settled, but the first guess at the 55 F coil setpoint shows it backwards; a redesign (V2.1-T18) is planned. If V2.1-T18 has merged before this card, describe its rule instead;
  - one sentence on ids (66.4): the app always writes valid ids; a hand-edited file whose id breaks the pattern is refused on open, and the engine refuses it too (`schema_violation`).
- **Files:** `docs/OWNER_GUIDE.md` only.
- **Acceptance criteria:**
  1. Every R19–R24 item and V2.1-1…V2.1-10 is described or traced, with the real test file names from the merged tasks. The 66 id rule is traced to V2.1-T14's tests, and R21.2, R21.3, R21.4 (the all-Transfer error), R21.6 and V2.1-10 are traced to V2.1-T15's `series_rooms.rs` and T7's end-to-end tests. R19.4 is traced to T15's role test and T17's `proxy_rule.rs`, and R19.5 to T15's RC-V16/RC-V17 tests (T16 was dropped, 67.10.12; RC-V19 is listed as a limitation).
  2. Every instruction can be followed literally on a fresh clone. The tester follows the new section in a real browser and records each step.
  3. The diff touches only `docs/OWNER_GUIDE.md` (plus tester evidence). The `check_docs_vs_workflow.sh` helper passes as in P3-T10.
- **Tests required:** none (docs only).

### V2.1-T14: Engine id pattern check (owner approval before merge)

- **Depends on:** V2.1-T4 merged (PR #72). Wave 3, engine lane, before V2.1-T5 (66.5). V2.1-T6 depends on it.
- **Build:** section 66:
  - `model.rs`: `ID_PATTERN`, `is_valid_id` and `de_id` (66.2). No regex crate and no new dependency (L27);
  - `#[serde(deserialize_with = "de_id")]` on every id field listed in 66.2: v1, v2 and the v2 types reused by v3 in `model.rs`, plus `CoilComponent.id` and `Room.id` in `drawing.rs` (attribute lines only);
  - the 66.4 `docs/SCHEMA.md` additions.
  No change to `lib.rs`, `api/src`, the schemas, the fixtures, the goldens or any existing test.
- **Files:** `engine/src/model.rs`, `engine/src/drawing.rs` (the two `id` attributes only), `docs/SCHEMA.md` (1.2, 1.8, 2, 7, 8.1, 8.4 as in 66.4), `engine/tests/id_pattern.rs` (new), `api/tests/id_pattern_http.rs` (new).
- **Acceptance criteria:**
  1. **Same pattern as every schema:** a test reads `$defs.id.pattern` from all six schema files (`system-description.v1/v2/v3`, `calculation-result.v1/v2/v3`) and asserts each equals `model::ID_PATTERN`.
  2. **Fixed table.** For each string below, `is_valid_id`, the parse path (v2 and v3 documents) and the `jsonschema` validator of the v2 request schema all give the stated verdict.
     - Accepted: `B`, `b`, `B1`, `CH12`, `DJ3`, `R1`, `B_1-x`, `B1_2`, and `B` followed by 63 `x` (64 characters).
     - Refused:
       - `""`, `1B1`, `_B`, `-B`, `B 1`, ` B1`, `B1 `;
       - `B1\n`, `\nB1`, `B1\t`, `B.1`, `B/1`, `B"1`, `B\u{0}`;
       - `É1`, `Bé`, `Ｂ1` (fullwidth);
       - `B` followed by 64 `x` (65 characters), and 10,000 `x` characters.
  3. **Agreement on a seeded corpus.** Take 500 strings from a fixed-seed generator written in the test (no `rand` dependency), of lengths 0–70, over `A–Z a–z 0–9 _ - . space é \n`. Put each as the id of one object of each kind, with every end that names that object updated, in three base documents:
     - v1 `valid/ac5-parallel-coils.json`: component, junction, pipe;
     - v2 `v2/valid/ac5-parallel-coils.json`: the same kinds;
     - v3 `v3/valid/rc-s.json`: also room, duct junction and duct.

     For every resulting document, `schema.is_valid(doc) == parse succeeds`, where `parse` is `parse_system` for v1/v2 and `parse_drawing` for v3.
  4. **Results are schema-valid.** For every corpus document that parses, the `calculate_json` response validates against the result schema of its envelope version (v2 for v1/v2 requests, v3 for v3), including `propertyNames`. This is the PR #72 defect, closed.
  5. **Refusal shape, per version and position.** Use one bad id `1X` in each of these places:
     - v1: a component, a junction, a pipe, and a `from` id and a `to` id that name no object;
     - v2: a component, a junction, a pipe, and an `a` and a `b` end id;
     - v3: a coil, a room, a duct junction, a duct and a duct end id.

     Each gives exactly one error with `code: schema_violation`, `object_id: null`, `field: null` and `related_ids: []`, plus empty `results` and `warnings`, and the 66.2 envelope version (2, 2, 3). The message starts with ``The system description is not valid at `<path>`: invalid id "1X": an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens`` with the 66.2 path, and ends with `. Fix that field and try again.`
  6. **First bad id only:** a v2 document with two bad ids (`1X` on a junction, then `2Y` on a later pipe) names `1X` and does not contain `2Y`.
  7. **Long ids:** a 65-character id shows its first 64 characters, then `... (65 characters)`. A 10,000-character id gives a message under 400 characters that ends its quoted part with `... (10000 characters)`. The 64-character id calculates `ok`, and its result key validates.
  8. **Other versions and types:**
     - a v2-shaped `version: 4` document with a bad id gets one `schema_violation` (v2 envelope);
     - control: the same document with valid ids still gets `unsupported_version`, unchanged;
     - a non-string id (`"id": 5`) keeps today's message, which contains ``invalid type: integer `5`, expected a string``.
  9. **HTTP** (`api/tests/id_pattern_http.rs`, through `fluid_api::app()`):
     - `v2/valid/ac5-parallel-coils.json` and `v3/valid/water-only.json`, each with one bad component id, get **422** with the AC5 body (`version` 2 and 3);
     - the same two documents with valid ids get 200 with `status: "ok"`. Both are water-only, so this does not depend on the 59.4 interim, and V2.1-T6/T7 need not edit the test.
  10. **No other change:**
      - every golden file is byte-identical, with no re-record (66.3);
      - every existing engine and api test passes unedited;
      - `git diff --name-only origin/main` lists only the Files above.
      - `ci` and `portability (windows)` are green on the exact head.
- **Tests required:** `engine/tests/id_pattern.rs` (criteria 1–8), `api/tests/id_pattern_http.rs` (criterion 9).
- **Tester:**
  - Build and run the API binary in the sandbox. POST these and record status and body in `TEST_REPORT.md`:
    - v2 `ac5-parallel-coils.json` with `C1` → `1C1` (ends updated): 422 with the message;
    - the v1 `valid/ac5-parallel-coils.json` with a pipe id `9P`: 422, `version: 2`;
    - v3 `rc-s.json` with room `R1` → `R 1`: 422, `version: 3`;
    - a duct end id `-D`: 422;
    - a 64-character id (control): 200 `ok`;
    - the unmodified v2 fixture (control): 200, with the same status, issues and numbers as its golden file.
  - Re-run the 66.3 count: the number of v1/v2 request fixtures with any id failing the pattern is 0.
  - Open `single-loop.json` with `"1B1"` in the app (Open file…) and screenshot the unchanged refusal notice (no UI change is expected).

### V2.1-T15: Rooms in series and the room airflow modes (owner approval before merge)

- **Depends on:** V2.1-T6 (air solve), V2.1-T14 (`drawing.rs`, SCHEMA §8) and V2.1-T8 (`ui/src/model/schema.ts`, the UI contract tests), all merged. Engine lane, before V2.1-T7 (67.7).
- **Owner approval:** required before merge (contract change within v3, 67.4.5). The owner's blanket approval of 2026-12-08 covers it; Maxwell merges it after an ACCEPT and green CI.
- **Build:** section 67:
  - the three airflow modes and the airflow on rooms (67.4.1): `drawing.rs`, the `net.rs` builder and input checks, and the room fields and roles in `graph.rs` (`is_load()` false for a Transfer room, `is_transfer()`, `series_rule()`);
  - the User airflow flow rule (`user_room_flow`, `units::mass_flow_from_cfm`), the User airflow and Transfer proxies, and the Transfer `reverse_flow` text in `orient.rs`;
  - the series rule by role (`series_rule()`, `flow::series_governors`), the deferred followers in `iterate`, and `check_followers` with the 67.2.4 and 67.2.5 messages;
  - the lead-in of a Calculated governor (`flow::lead_in`, `lead_in_room_flow`) with its two messages (67.2.8);
  - the all-Transfer rule in `system::map_air_flow_issues` (67.2.9);
  - the `room_setpoint_missed` warning for User airflow and Transfer rooms in `AirSolution.warnings`, and `airflow_mode` in the room result;
  - `IssueCode::RoomSetpointMissed` (the only new code; the Transfer error reuses `flow_undetermined`, L46);
  - the v3 request and result schema changes, the SCHEMA §8 text, the fixtures (67.4.4) and the 67.4.6 test edits;
  - the `ui/src/model/schema.ts` types and code list (67.5).
  - **Round 1 (67.10.9):** orientation by role judged on real flows (`orient.rs`, the stage-4 loops in `lib.rs` and `system.rs`), the one 67.10.3 `reverse_flow` text, the role methods `is_pass_through()` and `sets_outlet_state()`, the setpoint warning on every room, the result-contract wording, and the owner-guide and test-hardening items.
  Exactly the per-file changes of 67.3 and 67.10.9. No other engine module and no `api/` file changes.
- **Files:**
  - `engine/src/graph.rs`, `net.rs`, `orient.rs`, `flow.rs`, `solve.rs`, `thermal.rs` (one string), `system.rs`, `drawing.rs`, `result.rs`, `units.rs` (one function), and from round 1 `lib.rs` (`calculate_traced` and the helpers it leaves unused only);
  - `schema/system-description.v3.schema.json`, `schema/calculation-result.v3.schema.json`;
  - `schema/examples/v3/{valid,engine-invalid,invalid}/` (the new files of 67.4.4) and `schema/examples/v3/results/air-kinds-shape.result.json` (one field);
  - `docs/SCHEMA.md` (§8);
  - `engine/tests/series_rooms.rs` (new);
  - the existing tests of 67.4.6 (those lines only);
  - `ui/src/model/schema.ts`;
  - `README.md` (the T15 section, accepted on PR #83) and `docs/tasks/<card>/**`.
- **Acceptance criteria:**
  1. **V2.1-10 (through `system::solve_air`, because the 59.4 interim still applies until T7):**
     - RC-V1, RC-V4, RC-V5, RC-V8, RC-V9, RC-V10, RC-V13, RC-V15, and from round 1 RC-V16 and RC-V18: every room, duct, duct junction and coil air value of 67.6 within 1e-6 relative, and every room's `airflow_mode`; RC-V1, RC-V8, RC-V10, RC-V13, RC-V15 and RC-V16 with no warning; RC-V4, RC-V5 at 600 CFM, RC-V9 at 6,100 BTU/hr and RC-V18 at 220 BTU/hr with exactly the 67.6 warning (code, object, field, `related_ids` and message), and RC-V18 at 215 BTU/hr with none;
     - RC-V2, RC-V3, RC-V6, RC-V7, RC-V11, RC-V12, RC-V14, and from round 1 RC-V17: exactly the 67.6 errors (code, `object_id`, `field`, `related_ids`, message and order), and no other issue (RC-V12: no duct and no coil issue; RC-V14: nothing on D1, D6 or C1; RC-V17: only D6 and D7).
  2. **Boundaries:**
     - RC-V3 at 1312.10 and 1313.08 CFM is `ok`, and at 1312.08 and 1313.10 CFM gives the two `flow_conflict`s;
     - RC-V4 and RC-V9 at loads 4,927 (no warning) and 4,955 (warning);
     - a User airflow room's result `cfm` equals its `airflow_cfm` within 1e-9 relative when it is a governor (RC-V5, RC-V15);
     - a Transfer room's result `cfm` is its stream's flow at its supply temperature (RC-V9: 1312.594514; RC-V13: 1778.29807).
  3. **Seeds, lead-ins and Transfer rooms:**
     - RC-V8 calculates `ok`, although R2's demand at the coil setpoint (624.27 lb/hr) is far from the stream flow;
     - RC-V10 is `ok` with `solve_air_with_max_iter(…, 2)` (the lead-in is solved in closed form, 67.2.8), and RC-V15 is `ok` with the default limit;
     - three rooms in one stream (R1 Calculated, R2 User airflow matching, R3 User airflow not matching) give errors on R1 (naming only R3) and R3, and none on R2; with R3 set to Transfer the same drawing is `ok`, and with R2 set to Transfer the errors stay on R1 and R3 only (a Transfer room never conflicts);
     - a lead-in whose net load is zero (ring; R1 Transfer heating 4,000 @ 70; R2 Calculated cooling 4,000 @ 75) gives one `setpoint_wrong_side` on R2: `Room R2: it is set to cooling at 75.0 F, but no airflow can bring it there. The air is 55.0 F before Room R1 (Transfer, upstream of it), and together with this room they neither warm nor cool the air. Set this room to User airflow, or change the loads or setpoints.`;
     - a lead-in within 0.1 F (RC-V10 with R2's setpoint 55.05) gives one `room_dt_too_small` on R2, field `parameters.setpoint_f`, related [R1]: `Room R2: its setpoint of 55.05 F is within 0.1 F of the 55.00 F air before Room R1 (Transfer, upstream of it), so it would need an enormous air flow. Move the room setpoint or that air temperature at least 0.1 F apart, or set this room to User airflow.`
  4. **Defaults and inputs:**
     - absent means Calculated: every existing v3 fixture still parses, and T6's RC-R1, RC-R2 and RC-N tests pass unedited. `solve_air` on `rc-r1`, `rc-r2`, `rc-n` and `rc-s` gives bit-identical results when `airflow_mode: "calculated"` is added to every room, and again when an `airflow_cfm` is added to a Calculated room (it is ignored);
     - an `airflow_cfm` on a Transfer room is ignored: RC-V9 with `airflow_cfm: 500` on R2 gives bit-identical results;
     - user mode without `airflow_cfm`, and `airflow_cfm` 0 or negative given to the engine directly (in any mode), give the 67.3 `invalid_parameter`s with field `parameters.airflow_cfm`;
     - the four new `v3/invalid` files fail the JSON Schema. Three of them (`room-airflow-cfm-null.json`, `room-airflow-mode-null.json`, `room-airflow-mode-unknown.json`) also fail the Rust model, which gives HTTP 422 `schema_violation`. `room-airflow-cfm-zero.json` parses in the Rust model (0 is a number) and the engine refuses it with the 67.3 `invalid_parameter` (HTTP 200, `status: invalid`), the same schema/engine split as every value rule (L42, 59.1); the T4 "accepts exactly the schema-valid set" test lists it in `VALUE_INVALID` (67.4.6). `"transfer"` is accepted by both. (Round 1: this splits the round-0 wording "fail the schema and the Rust model", ruling 4 on PR #83.)
     - a serde round trip of every new valid fixture is lossless.
  5. **Contract:**
     - `IssueCode::ALL` has 33 codes (29 errors and 4 warnings), the v3 result enums equal it, and the v2 result schema is unchanged and equals `ALL` minus the seven `V3_ONLY` codes;
     - the request and result schemas' `airflow_mode` enums are `["calculated", "user", "transfer"]`, and equal the Rust `AirflowMode` and the TS `AirflowMode`;
     - a v3 result built from the RC-V4 `AirSolution` (`CalculationResult::ok(results, warnings).with_version(3)`) validates against the v3 result schema, including `airflow_mode` on every room, and so does one built from RC-V9;
     - SCHEMA.md contains every code (the UI tester check) and the 67.4.4 text;
     - the UI lists equal the v3 enums (the edited `schema.v2` tests).
  6. **Same code, water untouched:**
     - the golden files are byte-identical (no re-record);
     - every existing engine and api test passes, edited only as in 67.4.6;
     - T6's `there_is_no_air_specific_copy_of_the_solver` passes unedited;
     - the reviewer confirms that the governor, follower and lead-in logic exists once (`flow.rs`/`solve.rs`) and is chosen by `is_load()` and `series_rule()`, not by medium;
     - a test shows that a water series pair still gives the v1 `flow_conflict` text and `series_dt_adjusted`, unchanged (existing tests suffice if they cover both);
     - **round 1 (67.10):** a water source stream whose proxy flow is negative but whose real flow is positive solves `ok` (new test; it gave `reverse_flow` before), and a reversed water source stream gives `reverse_flow` with the 67.10.3 text on the same pipes and `related_ids` as before (new exact-structure test on the `orient.rs` test drawing of `reverse_flow_names_the_source_stream_and_its_sources`: the text starts `Pipe P1: the real flows need `, names `Boiler B1 (out port to in port)` and junction `J2`, and the quoted out − in equals the quoted backwards flow within 0.002 lb/hr);
     - **round 1 (67.10, L52):** no flow, orientation or lead-in decision in `orient.rs`, `flow.rs`, `solve.rs::iterate` or `system.rs::map_air_flow_issues` calls `is_transfer()` or matches an `AirflowMode`; they use `is_load()`, `is_source()`, `is_pass_through()`, `sets_outlet_state()` and `series_rule()` (the source-text test in `series_rooms.rs` checks it). `required_flow`'s Room arm, the input checks and the message wording may still use the mode.
  7. **Order independence:** shuffling the order of rooms, ducts and duct junctions in RC-V1, RC-V2, RC-V3, RC-V10, RC-V12, RC-V14, and from round 1 RC-V16, RC-V17 and RC-V18, gives the same issues in the same order and the same numbers (T6's pattern). From round 1 the comparison covers the whole solution: every room, duct, duct junction and coil air result field and the warnings (ruling 6 on PR #83).
  8. Engine checks (`cargo fmt --check`, `clippy -D warnings`, `cargo test --workspace`) and UI checks (`npm run lint && npm run typecheck && npm test && npm run build`) pass. `ci` and `portability (windows)` are green on the exact head.
  9. **Tester:** build the API binary, POST each new fixture and record the response. Expect the interim error for the valid ones and the documented errors for the engine-invalid ones. Then run `cargo test --test series_rooms` and hand-check three RC-V1, three RC-V5 and three RC-V10 values against `series_rooms_ref.out.txt` in `TEST_REPORT.md`, plus the RC-V12 message text. From round 1 also: `rc-v16-transfer-branch-forward.json` reaches the interim error (it is not refused by orientation), `rc-v17-room-pulls-air-backwards.json` gives exactly the two RC-V17 `reverse_flow` messages, and three RC-V16 and the RC-V18 warning values are hand-checked against `series_rooms_ref.out.txt`.
- **Tests required:** `engine/tests/series_rooms.rs` (criteria 1–4 and 7), the edited contract tests (criterion 5).

### V2.1-T16: Judge a sensed stream's direction at convergence (owner approval before merge)

**DROPPED (owner, 2026-12-08, Q-V2.1-16 → C; 67.10.12).** The spike failed G1, and nothing of this card merges. The card is kept for the record. Its follow-up is the V2.1-T18 placeholder after V2.1-T7.

(Lane order: V2.1-T17 runs before this card; see 67.7.)

- **Depends on:** V2.1-T17 merged, and so V2.1-T15. Engine lane: after T17, before V2.1-T7 (67.7).
- **Owner approval:** required before merge (67.10.11). It changes how the water and air paths handle a source or Transfer stream that runs backwards in some pass. The owner approved the task (Q-V2.1-15), and the blanket approval of 2026-12-08 covers the merge; Maxwell merges after an ACCEPT and green CI.
- **Build:** 67.10.11, in this order:
  1. **The spike, first.** On the card's branch, implement the follow mode, the reversed directed builders, the verdict at convergence and the fallback as a spike, and run gate cases G1–G8 (67.10.11). Record the results in `docs/tasks/<card>/SPIKE.md`. For each case, record the orientation sequence (which open and sensed streams were reversed in each attempt), the passes per attempt, the verdict and the key numbers, plus the re-orientation limit chosen. Commit `SPIKE.md` as the branch's first commit and post its summary as a card comment.
     - **If any gate fails:** push `SPIKE.md` only, with no engine change. Then block the card with kind `needs_input`, naming the failing gates. Nothing of T16 merges. The architect takes the options to the owner (67.10.11, "If the spike fails").
     - **If every gate holds:** build the card on the same branch, as follows.
  2. `Topology::orient` gains the follow mode: open and sensed streams take the sign of their real flow, and the zero rule is unchanged. The first run (proxies, `judge = false`) and the judged run (`judge = true`, used by the fallback) stay as T15 left them.
  3. The two directed builders (`lib.rs::directed` for water, `system.rs::directed_network` for air) take the set of reversed sensed streams. They swap the `in` and `out` ports of each of those streams' components and direct their links accordingly. Neither builder has any per-kind code.
  4. One shared stage-4 loop, in `orient.rs` or a new `engine/src/stage4.rs`, with each medium's directed builder passed in. It does the re-orientation in follow mode, warm-started, and records the judged run of the first pass that showed a sensed stream backwards. It gives the verdict at convergence (67.10.3 text on the converged flows) and runs the fallback. `MAX_REORIENTATIONS` is defined there once. `lib.rs::calculate_traced` and `system.rs::solve_network` call this loop and keep no re-orientation or reversal logic of their own. Remove the T15 helpers this leaves unused.
  5. The fixture `schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json`: the parallel-then-return layout of 67.6 with RC-V19's inputs, the chiller and coil C1 of `rc-n.json`, and the ducts named exactly as in 67.6. Add it to the SCHEMA §8 fixture list.
  6. Owner-guide notes for this card go in `docs/tasks/<card>/OWNER_GUIDE.md`, with the RC-V19 walkthrough. `docs/OWNER_GUIDE.md` itself is V2.1-T13's.
- **Files:** as in 62.1 for V2.1-T16, plus `docs/tasks/<card>/**`.
- **Acceptance criteria:**
  1. **Spike recorded.** `docs/tasks/<card>/SPIKE.md` holds the G1–G8 results and the chosen limit. It is the branch's first commit, and its summary is a card comment. Every gate holds on the final head (the tester re-runs them).
  2. **RC-V19 (through `system::solve_air`):** `ok` with the 67.6 values (1e-6 relative) and no warning. R1 is 4994.194831; R2 (= C1) is 6242.743539; R3 is 1248.548708, with D4 and D5 `a_to_b` as drawn; the R3 return is 61.66666667 F; the R2 supply is 64.33333333 F; the C1 load is 30,000. The fixture gives the same values.
  3. **The water analogue:** `direction.rs`'s `near_balanced` with X replaced by a boiler B2 at 180 F, drawn Ja → B2 → Jb (`Ja → B2.in`, `B2.out → Jb`).
     - The test asserts that the seed flows put B2 backwards, by in-test arithmetic: q3 / r180 < q2 / r180.
     - Through `calculate_json` the drawing gives `ok`, with B2's two pipes `a_to_b` and a positive flow.
     - Mass is conserved at every junction (1e-9).
     - `calculate_traced` reports 1 or 2 re-orientations.
     - T15 and T17 both refuse this drawing with `reverse_flow`.
  4. **A reversed source that converges reversed** (the injection loop of `direction.rs`'s `a_source_stream_forced_backwards_is_reverse_flow`, C1 20,000 BTU/hr at dT 20 and C2 30,000 at dT 10):
     - exactly two `reverse_flow` errors, on P1 and P4, `related_ids` [B1], no field, with the 67.10.3 text;
     - the three quoted numbers (need, out, in) equal the converged reversed state within 0.0015 lb/hr. The test recomputes that state by a fixed-point iteration with `water::enthalpy_btu_lb`: B1 delivers 180 F water at its `in` port into J2; J1 = C2's outlet; J2 mixes C1's outlet with B1's flow; C1 = 20000 / Δh over its 20 F; C2 = 30000 / Δh over its 10 F. The need is C2 − C1, out is C2, in is C1;
     - the existing tests `a_source_stream_forced_backwards_is_reverse_flow`, `orient.rs` `reverse_flow_names_the_source_stream_and_its_sources`, `series_rooms.rs` `a_reversed_water_source_stream_gets_the_one_reverse_flow_text` and `api/tests/direction_live_binary_tester.rs` `reversed_source_stream_is_reverse_flow_not_a_crash` pass unedited.
  5. **No steady state reversed (the fallback):** RC-V17 gives exactly its two 67.6 errors, byte for byte (T15's text and numbers: 1248.549, 6242.744 and 4994.195). Every other test of `series_rooms.rs` and `proxy_rule.rs` passes unedited, including RC-V16, RC-V18 and RC-V20.
  6. **One loop:**
     - a source-text test in `convergence_direction.rs` checks that `MAX_REORIENTATIONS`, `IssueCode::ReverseFlow` and any call of `orient(` appear in neither `lib.rs` nor `system.rs`, outside the shared loop's module;
     - the shared loop function is called from both;
     - the directed builders match no `ComponentData` variant when they reverse a stream;
     - T15's source-text test (`the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium`) passes unedited.
  7. **Unchanged elsewhere:**
     - the golden files are byte-identical (no re-record);
     - `ordinary_systems_need_no_re_orientation` passes (0 re-orientations);
     - `a_near_balanced_cross_connection_is_re_oriented_in_stage_4` passes (1–2);
     - every existing engine and api test passes unedited. **No existing test is expected to change** (67.10.11). If one fails, the developer flags it on the card and does not edit it.
  8. **Order independence:** RC-V19, the water analogue and the injection loop give the same issues in the same order and bit-identical numbers under shuffled records and swapped ends (T6's pattern).
  9. `cargo fmt --check`, `clippy -D warnings` and `cargo test --workspace` pass. `ci` and `portability (windows)` are green on the exact head.
  10. **Tester:**
      - re-run G1–G8 and compare with `SPIKE.md`;
      - build the API binary and POST `rc-v19-transfer-branch-seed-reversed.json` (it reaches the 59.4 interim error, so orientation does not refuse it), the water analogue as a v2 document (`ok`), and the injection loop (the two messages);
      - hand-check three RC-V19 values against `series_rooms_ref.out.txt` in `TEST_REPORT.md`.
- **Tests required:** `engine/tests/convergence_direction.rs` (criteria 2–4, 6 and 8), plus the gate runs recorded in `SPIKE.md`.

### V2.1-T17: The general orientation proxy (owner approval before merge)

- **Depends on:** V2.1-T15 merged, including its round 1: `orient(…, judge)`, the role methods, and the seed step with lead-ins. Engine lane: after T15, before V2.1-T16 (67.7).
- **Owner approval:** required before merge. It partly reverses the owner's 2026-12-03 proxy-zero outcome on the water path, as the owner decided (Q-V2.1-14 (b), 67.10.10): example R now solves. The blanket approval of 2026-12-08 covers it; Maxwell merges after an ACCEPT and green CI.
- **Build:** 67.10.10:
  - one seed-flow function, called by `iterate`'s seed step and by stage 3. There is no second copy of any flow rule (R19.1);
  - the stage-3 seed walk;
  - the stage-3 proxies are the seed flows. `proxy_flows` becomes a function that returns either the seed flows or the issues of the rule-failure precedence (67.10.10). `ROOM_PROXY_DT_F`, `USER_AIRFLOW_PROXY` and the per-kind match are removed;
  - the two call sites, `lib.rs::calculate_traced` and `system.rs::solve_network`, return those issues. Nothing else in those functions changes;
  - the fixture `schema/examples/v3/valid/rc-v20-equal-room-loads.json`: the split-return layout of 67.6 with RC-V20's inputs, the chiller and coil C1 of `rc-n.json`, and the ducts named exactly as in 67.6. Add it to the SCHEMA §8 fixture list;
  - the `docs/OWNER_GUIDE.md` row of 67.10.10 (exact text);
  - a suggested shape, which is a hint and not an AC: make the flow rules take the medium, the component and the temperature (and, for a lead-in, the lead-in's elements) instead of a directed `Graph`, so that stage 3 on the topology and `iterate` on the graph call the same code.
- **Files:** as in 62.1 for V2.1-T17, plus `docs/tasks/<card>/**`.
- **Acceptance criteria:**
  1. **Example R (15.2) solves as in v1.** B1 at 180 F; `B1.out → Ja`; `Ja → C1 → Jr`; `Ja → C2 → Jb → C3 → Jr`; `Jr → B1.in`; a free pipe X between Ja and Jb; C1 60,000 BTU/hr at dT 20, C2 40,000 at dT 20, C3 80,000 at dT 40, all heating.
     - The drawing is tested as v2 and as v1, with X drawn Ja → Jb and Jb → Ja.
     - Each version gives `ok`, with X carrying 4.640771319312989 lb/hr (1e-9 relative) from Ja to Jb. X's `direction` is `a_to_b` or `b_to_a` as drawn.
     - `calculate_traced` reports 0 re-orientations.
     - The v1 and v2 forms give the same numbers (1e-12 relative).
  2. **R0 and the boiler variants.**
     - R0 (C3 = 40,000 at dT 20) gives exactly one error: `zero_flow` on X, with no field.
     - R with X replaced by a boiler B2 at 180 F (`Ja → B2.in`, `B2.out → Jb`) gives `ok`. B2's two pipes are `a_to_b` and carry X's flow from criterion 1 (1e-9 relative).
     - R0 with B2 gives exactly two errors: `zero_flow` on B2's two pipes.
  3. **RC-V20 (through `system::solve_air`):** `ok` with the 67.10.10 values (1e-6 relative). It has exactly one warning: `room_setpoint_missed` on R3, field `parameters.airflow_mode`, `related_ids` [], with the 67.10.10 message. The fixture gives the same result.
  4. **The T15 cases are unchanged.**
     - Every test of `series_rooms.rs` passes unedited (except the comment-only edits of 67.10.10), RC-V16 and RC-V17 included.
     - RC-V19 is not tested here; it is V2.1-T16's case.
  5. **Rule-failure precedence (67.10.10):**
     - (a) Take `direction.rs`'s `cross_connection` drawing with B1 at 40 F and C1 60,000, C2 40,000 and C3 40,000, all heating at dT 20. It gives exactly the three `temperature_out_of_range` errors on C1, C2 and C3, in id order, each with the seed step's message (inlet 40.0 F, outlet 20.0 F). There is no `zero_flow` on X.
     - (b) Take `v2/engine-invalid/parallel-sources-header.json` with both boilers at 40 F. It gives exactly the four `flow_undetermined` issues of its golden response (same objects, related ids and messages), with no `temperature_out_of_range`.
  6. **One rule, one seed.**
     - A unit test in `orient.rs` or `solve.rs` checks, on R, R0, RC-V16, RC-V20 and `v2/valid/ac5-parallel-coils.json`, that every stage-3 proxy equals, bit for bit, the flow the seed step gives the same load in stage 4.
     - In R, C3's nearest source is reached through the open pipe X, which exercises the both-ways walk.
  7. **No proxy formula per kind** (source-text test in `proxy_rule.rs`):
     - `orient.rs` contains neither `ROOM_PROXY_DT_F` nor `USER_AIRFLOW_PROXY`;
     - the stage-3 proxy function matches no `ComponentData` variant;
     - stage 3 and `iterate`'s seed step call the same seed-flow function. The handoff names it.
  8. **Goldens and existing tests:**
     - the golden files are byte-identical. 67.10.10 shows why: none of the 46 fixtures can change. A golden failure is a defect, never a re-record;
     - every existing engine and api test passes. Only the comment-only edits listed in 67.10.10 are allowed;
     - order independence holds for R, R-B2 and RC-V20: the same issues in the same order and bit-identical numbers under shuffled records and swapped ends.
  9. `cargo fmt --check`, `clippy -D warnings` and `cargo test --workspace` pass. `ci` and `portability (windows)` are green on the exact head.
  10. **Tester:**
      - build the API binary and POST R (as v1 and as v2), R0 and R-B2 (water: the numbers), and `rc-v20-equal-room-loads.json` (it reaches the 59.4 interim error, so orientation does not refuse it);
      - hand-check X = 4.640771319312989 and three RC-V20 values against `series_rooms_ref.out.txt` in `TEST_REPORT.md`;
      - check the owner-guide row against the 67.10.10 text.
- **Tests required:** `engine/tests/proxy_rule.rs` (criteria 1–5, 7 and 8) and the unit test of criterion 6.

### V2.1-T18a: Spike: directions and room checks on settled flows (docs-only PR)

> **Status: parked (owner, 2026-12-11).** The spike failed its gate (63.5 item 12) and the card will not be built in v2 Phase 1 or 1.1. The text below is kept as the record of the design that was tried.

- **Depends on:** V2.1-T7 merged (main fe17926). Engine lane, first after T7 (67.7). The owner approved the start on 2026-12-09.
- **Design:** 67.10.13, with the sweep, the classes and the findings of 67.10.12 and the gates G2–G8 of 67.10.11. The owner questions Q-V2.1-17 and Q-V2.1-18 may still be open: build the spike on the recommended answers, (a) and (b).
- **Merge rule:** the PR carries `docs/tasks/<card>/**` only and merges on ACCEPT. The probe code stays on a spike branch.
- **Build:**
  1. Branch `spike/v2-1-t18-settled-flows` from main. Implement rules 1–7 of 67.10.13 with at least two direction mechanisms of 67.10.13 ((d), (b), or (c) with its two-stream drawing) and the oscillation trigger of rule 6. Spike code is throw-away, but it must run through the real `system::solve_air`, `system::calculate` and `lib::calculate` entry points.
  2. Write the sweep as `engine/tests/settled_flow_sweep.rs` on the spike branch, exactly as V2.1-T18b will keep it (class table of 67.10.13, closed form computed in the test, no instrumentation, no environment variables). Copy it into `docs/tasks/<card>/settled_flow_sweep.rs.txt`.
  3. Run, for each mechanism and for main: the sweep (per-class outcome counts as in the 67.10.12 table), G2–G11 and the golden test. Record the passes per attempt and the re-orientations.
  4. Measure the trigger: (i) on which sweep drawings it fires; (ii) that it fires on no golden fixture and on no system of an existing engine or api test (a counter run of `cargo test --workspace` on the spike branch, reported per test file); (iii) the class outcome at the chosen factor and at ±0.25.
  5. Record the S3 issue lists, the S2d `zero_flow` issues, any S2c drawing that fails at its forward state (with numbers), the four reversed-identity drawings of 67.10.13 and what each gives.
- **Acceptance criteria:**
  1. `docs/tasks/<card>/SPIKE.md` exists and is the PR's first commit or is in it. It has: the mechanisms tried with one paragraph each; one class table per mechanism and for main, in the 67.10.12 layout; G2–G11 per mechanism with pass/fail and the numbers; the trigger measurements of build step 4; the chosen mechanism with a reason tied to R19.4 (no kind, medium or layout named in the loop logic); and the commit of the spike branch and the commands that reproduce every table.
  2. **The gate holds for the chosen mechanism.** Every row of the class table of 67.10.13 holds on all 576 drawings, G2–G11 hold, and the golden test is byte-identical. The tester re-runs the spike branch's sweep and the golden test at the recorded commit and gets the same counts.
  3. **The trigger leaves non-oscillating systems bit-identical.** It fires on no golden fixture and on no system of an existing test. It fires on every S2b drawing it is needed for, and on at most the S2a/S2b drawings `SPIKE.md` lists.
  4. `MAX_REORIENTATIONS` needed is stated, at most 4 (or the case that needs more, with numbers).
  5. **If any of criteria 2–4 fails for every mechanism**, the card blocks (`needs_input`) with the tables, as in L58. Nothing merges, and V2.1-T18b waits.
  6. The tester writes `docs/tasks/<card>/TEST_REPORT.md`: the re-run counts, three S2a and two S2b drawings checked by hand against the closed form (flows, R2's supply, R3's return), and RC-V19's numbers against 67.6.
- **Files:** `docs/tasks/<card>/**` only (in the PR). The spike branch is not merged.
- **Tests required:** none merged; the sweep file is the draft of V2.1-T18b's test.

### V2.1-T18b: Directions and room checks judged on settled flows (owner approval before merge)

> **Status: parked (owner, 2026-12-11).** T18a failed its gate (63.5 item 12). This card will not be built in v2 Phase 1 or 1.1. RC-V19 folds into the v2 Phase 2 engine design.

- **Depends on:** V2.1-T18a accepted with its gate held, and the owner's answers to Q-V2.1-17 and Q-V2.1-18 (67.10.13). Engine lane after T18a.
- **Owner approval:** required before merge. It changes which drawings solve (171 S2a drawings and, under Q-V2.1-18 (b), the 40 S2b drawings now give `ok`), changes the messages of four S3 drawings, and restructures the stage-4 loop of both media.
- **Build:** 67.10.13 with the mechanism and trigger that `SPIKE.md` chose, built clean on main (not cherry-picked from the spike branch):
  - `engine/src/stage4.rs` (NEW, with its `mod` line in `lib.rs`): the one stage-4 search of rule 7, holding `MAX_REORIENTATIONS`, rules 4 and 5, and the `not_converged` direction message with the medium's words (A12);
  - `lib.rs::calculate_traced` and `system.rs::solve_network` call it. Their own `MAX_REORIENTATIONS`, re-orientation loops and verdict code go, and so do the helpers this leaves unused;
  - `solve.rs`: rule 2 (a refused load keeps its last flow; the errors are reported at a settled state, before L16 and the followers) and rule 6 (the trigger and the relaxation). `iterate`'s seed step, `CONVERGENCE_TOLERANCE` and `MAX_ITERATIONS` do not change;
  - `orient.rs`: what the mechanism needs (for (d), the follow mode and reversed builders of 67.10.11), and the 67.10.3 text quoting the flows that rule 5 names;
  - the fixture `schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json`: the RC-V19 layout of 67.6 with C1 an Air side coil in a chiller loop built like `rc-n.json`'s, ducts named as in 67.6. Add it to the SCHEMA §8 fixture list;
  - `docs/OWNER_GUIDE.md` 19.17: replace the RC-V19 bullet with the text in criterion 9; add a row for any new message;
  - the one L63 edit of `series_rooms.rs` (67.10.13).
- **Files:** `engine/src/stage4.rs` (NEW), `engine/src/lib.rs`, `engine/src/system.rs`, `engine/src/solve.rs`, `engine/src/orient.rs`, `engine/tests/settled_flow_sweep.rs` (NEW), `engine/tests/series_rooms.rs` (the one L63 edit only), `schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json` (NEW), `docs/SCHEMA.md` (fixture list), `docs/OWNER_GUIDE.md` (19.17 and message rows), `docs/tasks/<card>/**`. Under Q-V2.1-18 (c) only: `engine/tests/golden/**` (one re-record, criterion 7).
- **Acceptance criteria:**
  1. **The sweep is a permanent test.** `engine/tests/settled_flow_sweep.rs` builds all 576 drawings, computes each class from the inputs (67.10.13's class table, cp_a = 0.240278972, integer tests for rows 1 and 2), asserts the four counts 28/217/4/327 and every row's "must give". It reads no environment variable and needs no instrumented engine. It runs in under 60 s in a debug build (G11).
  2. **RC-V19** through `system::solve_air`: `ok`; R1 4994.194831, R2 (= C1) 6242.743539, R3 1248.548708 lb/hr (1e-6 relative); D4 and D5 `a_to_b`; R3's return 61.66666667 F and R2's supply 64.33333333 F (1e-6); C1's load 30,000; no warning. The fixture through `system::calculate` gives the same numbers plus G9.
  3. **G2–G8** of 67.10.11 hold, as tests in `settled_flow_sweep.rs` or beside the existing ones: G3 gives T15's two RC-V17 messages byte for byte, and G5 quotes the settled reversed state of the injection loop (out − in = need within 0.002).
  4. **Settled room checks (rule 2).** (a) One S2c drawing, named in `SPIKE.md`, that today gives `setpoint_wrong_side` and one that gives `room_dt_too_small` now give `ok` with the closed-form numbers. (b) Every existing test that expects a room error (`setpoint_wrong_side`, `room_dt_too_small`, the series-room errors of 67.2) still gives it with the same message and numbers. (c) A room whose rule fails at its settled state gets the error with the settled supply in the message; the four S3 drawings are pinned as `SPIKE.md` recorded.
  5. **Forward wins (rule 4, Q-V2.1-17).** The four reversed-identity drawings of 67.10.13 give the forward `ok` with the closed-form numbers.
  6. **Oscillations (rule 6, Q-V2.1-18).** Under (b): the 40 S2b drawings give `ok`, and a unit test shows the relaxation stays off for RC-V16, RC-V20, `near_balanced` and RC-S (their passes bit-identical to a run with the trigger disabled through a `#[doc(hidden)]` hook). Under (a): the 40 are pinned to `not_converged` and the guide lists them. Under (c): see criterion 7.
  7. **Goldens and existing tests.** `engine/tests/golden/**` is byte-identical and not edited (L3), unless the owner answered Q-V2.1-18 (c): then the goldens are re-recorded once in a separate commit, every changed number is within 1e-6 relative of the old one, and the owner signs off on the PR. Every existing engine and api test passes unedited, except the one L63 edit. A failing existing test is a defect the developer flags, never edits.
  8. **One loop (rule 7, L63, A10).** Source-text tests: `MAX_REORIENTATIONS` is defined once, in `stage4.rs`; neither `lib.rs` nor `system.rs` contains `MAX_REORIENTATIONS`, `Reversed {` or `orient(&coil_flow, ` in code; `stage4.rs` contains `orient(&coil_flow, ` in code and matches no `ComponentData` variant and no medium except in the message wording. Comments do not satisfy any of these (L63).
  9. **Owner guide.** The 19.17 RC-V19 bullet is replaced by: "**Directions are judged on settled flows.** A branch that only looks backwards on the engine's first guess now solves. Reverse flow is reported only when the settled flows run backwards, or when the flows never settle and the last forward pass needed it." Plus the S2b sentence that matches the owner's Q-V2.1-18 answer. The "Reverse flow is always an error" bullet stays.
  10. Order independence holds for RC-V19, RC-V17 and two S2a drawings: the same issues in the same order and bit-identical numbers under shuffled records and swapped ends.
  11. `cargo fmt --check`, `clippy -D warnings` and `cargo test --workspace` pass. `ci` and `portability (windows)` are green on the exact head.
  12. **Tester:** build the API binary and POST the RC-V19 fixture and two S2a drawings as v3 (numbers against the closed form), RC-V17 (the two messages) and one backwards drawing (`reverse_flow`); re-run the sweep; check the guide text against criterion 9; write `TEST_REPORT.md`.
- **Tests required:** `engine/tests/settled_flow_sweep.rs` (criteria 1–6, 8 and 10), the unit test of criterion 6, and the existing suite (criterion 7).

---

## 65. Traceability: v2 Phase 1 criteria → tasks

| SPEC | Automated (tasks) | Real-browser / live-binary tester check |
|---|---|---|
| R19.1 one core, medium supplies properties only | T2 (`air.rs`), T5 (`net_core.rs`, golden, review gate), T6 (same-code test) | – |
| R19.2 air properties, constants, range, source | T2 (55.3, RC-P) | – |
| R19.3 role mapping (coil outlet = source, room = load, duct junctions mix; Calculated and User airflow rooms fix a flow, Transfer rooms take the stream's) | T5, T6, T15 | – |
| R19.4 general flow logic, no one-off cases (67.10): stream classes and decisions by role; one orientation proxy for every load (Q-V2.1-14 (b), 67.10.10) | T15 (role source-text test in `series_rooms.rs`), T17 (`proxy_rule.rs`: R, R0, R-B2, RC-V20, the no-per-kind-proxy test; golden unchanged). The shared stage-4 loop (A10) moves to V2.1-T18 (67.10.12); V2.1-T18b builds it with source-text tests (67.10.13, L69) | T17 (live binary) |
| R19.5 directions from the real flows, reverse flow explained (67.10.2, 67.10.3) | T15 (RC-V16, RC-V17). RC-V19 is a known limitation (67.10.6), listed by T13; the redesign V2.1-T18 (67.10.12) is gated on the RC-V19 sweep. V2.1-T18b: `settled_flow_sweep.rs` (all 576 drawings against the closed form, G2–G11; RC-V19 `ok`), 67.10.13 | T15 (live binary), V2.1-T18b (live binary) |
| R20.1 two views, switch, own pan/zoom, one history | T9 | T9 |
| R20.2–R20.4 view contents, coil in both views, air ports | T9, T10 | T9, T10 |
| R20.5 ducts like pipes, distinct style, port rule | T9 (editing), T10 (style, port rule) | T9, T10 |
| R20.6 preferences in both views | T10, T12 | T10, T12 |
| R21 room inputs, calculation, errors, results | T6 (engine), T11 (Inspector), T12 (results) | T11, T12 |
| R21.2–R21.3 three airflow modes, User airflow (empty after a switch), Transfer, setpoint warning 0.5 °F (67) | T15 (`series_rooms.rs`), T7 (end to end), T11 (`roomAirflow.test.tsx`), T12 | T11, T12 |
| R21.4 all-Transfer stream error (67.2.9) | T15 (RC-V12, RC-V14) | T11 |
| R21.6 rooms in series (transfer air), 0.5 CFM match rule, per-room errors (67) | T15 (`series_rooms.rs`), T7 | T11 |
| R22.1 coil type, Direct load unchanged | T4, T8, T11 | T8, T11 |
| R22.2–R22.3 Air side inputs, port, water flow solve | T3, T4 (schema), T7, T8 (types), T11 | T11, T12 |
| R22.4 coil errors (wrong side, capacity, no air flow, water temperature) | T3 (limit), T6, T7 | T7 (live), T11, T12 |
| R22.4 / open question 2: settable maximum water flow, default 2 × nominal (owner decision 2026-12-07, L14, 57.5) | T3 (`drycoil.rs` criterion 6), T4 (schema, fixtures), T7 (RC-K, RC-K-max), T8 (types, `checkDrawing`), T11 (`maxWaterFlow.test.tsx`), T12 (message SI) | T7 (live), T11 (browser) |
| R22.5 coil results | T7, T12 | T12 |
| R22.6 attribution | T3 (owner approval) | review |
| R23.1–R23.3 order, coupling, method, tolerance, non-convergence | T6, T7 | T7 |
| R23.4 series Air side coils | T7 | T12 |
| R24.1 schema v3 with JSON Schema, docs, examples | T4, T7 | T4 |
| R24.2 old drawings identical | T1, T4 (V2.1-2), T8 | T4 (live diff), T8 (browser) |
| R24.3 IP stored, CFM / L/s | T4, T8, T11, T12 | T11, T12 |
| V2.1-1 Airside editing, views, delete, one history | T9, T10 | T9, T10 |
| V2.1-2 pre-v2 drawings unchanged (engine contract test) | T1, T4 | T4, T8 |
| V2.1-3 room vs hand calculation (0.5 %) | T6 (RC-R1, 1e-6) | – |
| V2.1-4 two rooms, mixed return, same solver code | T5, T6 (RC-N, same-code test, review) | – |
| V2.1-5 ε-NTU vs Modelica equations; nominal reproduced | T3 (RC-E, RC-C/X/…, nominal 1e-9) | – |
| V2.1-6 coupled system | T7 (RC-S) | T7 (live), T12 (browser) |
| V2.1-7 readable per-object errors | T6, T7 (exact messages), T12 (SI) | T12 |
| V2.1-8 Inspector, cards, Show results, decimals, SI | T11, T12 | T11, T12 |
| V2.1-9 tests, browser checks, CI, guide, attribution | all; 62.3 gate; T3; T13 | T13 |
| V2.1-10 rooms in series, User airflow and Transfer vs hand calculation (0.5 %) | T15 (RC-V1…V18, 1e-6), T17 (RC-V20), T7 (end to end), T12 (SI messages); RC-V19 is a known limitation (67.10.12) until V2.1-T18b, whose sweep checks it and 326 other forward drawings against the closed form at 1e-6 (67.10.13) | T11 (browser), T7 (live), V2.1-T18b (live) |
| Part 5 amendments §45.2, §48.4 (Q-P3.2-11, Option A confirmed by the owner 2026-12-07) | this PR (docs) | – |
| Part 2/3 amendment: a press inside a component box selects the component (16.3, 25.2) | PR #67 (`canvas/componentHitPriority.test.tsx`), merged | PR #67 (`docs/tasks/t_ab29f549/`) |
| Part 5 amendment 48.7: typed Inspector fields commit on Enter or blur | card t_67a784a1 (`inspector/commitOnEnterBlur.test.tsx`); T11 criterion 6 for the new fields | card t_67a784a1; T11 |
| Owner decision 2026-12-07: the engine checks ids against the schema pattern (66) | T14 (`engine/tests/id_pattern.rs`, `api/tests/id_pattern_http.rs`; golden unchanged) | T14 (live binary) |

---

## 66. Amendment: the engine checks ids against the schema pattern (owner decision, 2026-12-07)

**Owner, 2026-12-07:** "Yes I think the id check in the engine would be wise."

**The gap.** Every request schema (v1, v2 and v3) gives each object id, and each id in a pipe or duct end, the pattern `^[A-Za-z][A-Za-z0-9_-]{0,63}$` (`$defs/id`). The engine has never checked it: SCHEMA 1.8 lists the checks the engine leaves to the UI, and the id pattern fell into that group without being named. So a drawing with an id such as `1B1` calculates to `status: "ok"`, and its result is keyed by `1B1`. That breaks the result schema's `propertyNames` (the same pattern), so the engine answers a schema-invalid request with a schema-invalid result. The architect found this while assessing V2.1-T4 (PR #72, issuecomment-7505226610). It holds for v1, v2 and v3 alike.

This section adds one task, **V2.1-T14**. It changes no other task's design. 62.1, 62.2, 63.5, the 64 legend and dependency table, V2.1-T6, V2.1-T13 and 65 carry pointers to it.

### 66.1 Decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| L30 | **The id pattern becomes a parser rule.** A shared helper `model::de_id` decodes every id field of the request types. It accepts exactly the strings `$defs/id` accepts, and anything else fails the parse. | Result keys are ids, so the pattern is not UI-only. A parser rule is how the engine already enforces the schema's structural rules (an unknown field, an explicit `null`, a fractional coordinate), so the engine then accepts exactly the schema-valid set of ids. |
| L31 | **Code: the existing `schema_violation`, system-level, one issue, HTTP 422.** No new code, and no per-object issue. | 1. The document does not match the schema, which is exactly what `schema_violation` means (SCHEMA 1.8, "Structural"). 2. The API's 422 rule (`api/src/lib.rs`: exactly one `schema_violation`) and the UI's client path already handle it, so neither changes. 3. A per-object issue (`invalid_parameter` with `field: "id"`) would put the bad id in `object_id`, and the UI would be asked to highlight an object it could never have loaded. It would also need a validation stage in each version's pipeline (`validate.rs` is V2.1-T5's file, and `system.rs` belongs to V2.1-T6/T7), which collides with in-flight work. 4. A new code would change both result schemas' enums and the TS code list (V2.1-T8) for a case the app cannot produce. |
| L32 | **Covered: every place the request schemas use `$defs/id`.** That means the ids of components (boilers, chillers, coils), junctions (`nodes`) and pipes in v1, v2 and v3; of rooms, duct junctions (`duct_nodes`) and ducts in v3; and the `id` of every pipe end (v1 `from`/`to`, v2/v3 `a`/`b`) and duct end (v3 `a`/`b`). | "Exactly the same pattern as each schema." The schemas pattern-check end ids too. Leaving them out would keep a gap: a pattern-breaking end id becomes `unknown_reference` with HTTP 200, while the schema calls the document invalid. Names and colours are not ids. They never key a result, and they stay UI-only checks (SCHEMA 1.8). |
| L33 | **The bad id appears only in the message,** quoted with Rust's `{:?}` (escaped quotes and control characters), and cut to 64 characters when it is longer. It is never an `object_id`, a `related_ids` entry or a result key. | The reader can find the offending text even in a 1 MB body, and the response itself stays schema-valid. |
| L34 | **Only the first bad id is reported,** in document order (serde stops at the first structural error, as for every other structural rule). | It is the existing rule for structural errors. The app never writes a bad id (66.4), so this only meets hand-written files and API callers, who fix and resend. |

### 66.2 The rule, exactly

```rust
// engine/src/model.rs (V2.1-T14)
/// The `$defs/id` pattern of every request and result schema (v1, v2, v3).
pub const ID_PATTERN: &str = "^[A-Za-z][A-Za-z0-9_-]{0,63}$";

/// True when `s` matches ID_PATTERN with ECMA-262 semantics (what Ajv and the schema use):
/// 1 to 64 characters, all ASCII; the first is A-Z or a-z, the rest A-Z, a-z, 0-9, `_` or `-`.
/// `$` is the end of input, so a trailing newline is refused. No regex crate (L27).
pub fn is_valid_id(s: &str) -> bool;

/// `deserialize_with` helper for every id field: String::deserialize (a non-string keeps
/// today's "invalid type" message), then is_valid_id, else de::Error::custom(<inner text>).
pub(crate) fn de_id<'de, D: Deserializer<'de>>(d: D) -> Result<String, D::Error>;
```

The fields that get `#[serde(deserialize_with = "de_id")]`:
- `model.rs`, v2 types: `SourceComponent.id`, `CoilComponent.id`, `Junction.id`, `Pipe.id` and `PipeEnd.id`. v3 reuses these for boilers, chillers, `nodes`, `pipes`, `duct_nodes`, `ducts` and every pipe and duct end;
- `model.rs`, `v1` types: `SourceComponent.id`, `CoilComponent.id`, `Junction.id` and `Pipe.id`. The v1 `from`/`to` ends are covered by `PipeEnd.id`, because `v1::Endpoint` is an alias of `PipeEnd`;
- `drawing.rs`, v3 types: `CoilComponent.id` and `Room.id` (attribute lines only, as `model::de_id`).

**Inner text**, where `{shown}` is `format!("{s:?}")` when `s` has at most 64 characters, and otherwise `format!("{first64:?}... ({n} characters)")`, with `first64` the first 64 `char`s and `n` the `char` count:

```
invalid id {shown}: an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens
```

**Message.** The existing `parse_doc` template wraps the inner text. Nothing in `lib.rs` changes. serde_json adds its usual ` at line L column C`, as it does for every structural message today:

```
The system description is not valid at `{path}`: invalid id {shown}: an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens at line L column C. Fix that field and try again.
```

`{path}` is `nodes[0].id`, `pipes[2].id`, `pipes[2].a.id`, `pipes[2].from.id` (v1), `rooms[0].id`, `duct_nodes[1].id`, `ducts[3].b.id` and so on. For a component it is `components[N]` without `.id`. The internally tagged component buffers its content, so the path stops there, as it already does for every component field (for example `components[0]` in the `fractional-position.json` golden). The inner text names the id, so the reader still knows the field. Example: v2 `ac5-parallel-coils.json` with coil `C1` renamed to `1C1` (and its pipe ends updated) gives ``…not valid at `components[N]`: invalid id "1C1": an id must start…``, where `N` is C1's index.

**Response** (`POST /api/v1/calculate`):

| Request | HTTP | Envelope |
|---|---|---|
| v1 or v2 with a bad id | 422 | `version: 2`, `status: "invalid"`, `results: {}`, `errors: [ { code: "schema_violation", message: <above>, object_id: null, field: null, related_ids: [] } ]`, `warnings: []` |
| v3 with a bad id | 422 | the same, with `version: 3` (V2.1-T4's parse-failure path, `with_version(3)`) |
| any other integral version (4, 0, …) with a bad id | 422 | the same, with `version: 2`. Neither the v2 nor the v3 types can read the body, so V2.1-T4's rule (SCHEMA 8.4) keeps the v2 error. This is a precedence change: a v2-shaped version-4 document with valid ids still gets `unsupported_version` with HTTP 200, but with a bad id it now gets the `schema_violation`. Structural errors already come before value errors today. |

`parse_system` (v1/v2) and `parse_drawing` (v3) return the same issue as `Err`, so the public parse API also accepts exactly the schema-valid ids.

### 66.3 Golden files (L3): no change, no re-record

**No v1 or v2 golden file changes, and none may be re-recorded.**

How this was checked, on main `9c588b3`, with a throwaway script outside the repo:
- It walked every request fixture that `golden.rs` covers: every `schema/examples/**` file except `v3/` and the `results` folders. That is 46 files, equal to the frozen golden count.
- It collected every value of every `id` key anywhere in each document: 805 strings, which covers object ids and all end ids.
- It tested each against `[A-Za-z][A-Za-z0-9_-]{0,63}\Z`, the ECMA-262 meaning of the pattern. Result: **0 mismatches**.

The new rule only adds a refusal for a non-matching id, and serde reports the first structural error in document order. With no non-matching id in any fixture:
- every fixture that parses today parses to the same value;
- every fixture refused today is refused at the same path with the same message.

So all 46 responses stay byte-identical.

The same scan finds no pattern-breaking id among:
- the V2.1-T4 v3 fixtures on PR #72's head `18ced5b` (1,636 id strings);
- the literal ids in `engine/tests/*.rs`, `api/tests/*.rs` and `engine/src`/`api/src` (108);
- the string arguments to the id-taking helpers (`boiler`, `coil`, `junction`, `node`, `pipe`, `pipe_json`, …) in the eight test files that build documents from helpers.

Every existing test is therefore expected to pass unedited, `contract.rs`'s `ENGINE_MAY_CALCULATE` included (`route-one-point.json` and `bad-color.json` involve no id).

**If V2.1-T14 finds a golden or an existing test that changes,** that is a stop, not a re-record. The developer leaves `engine/tests/golden/**` and the test untouched, names the fixture and the diff on the card, and blocks it for the owner. L3 and the PR #69 ruling stand: no `FLUID_UPDATE_GOLDEN=1` run on this card.

### 66.4 Schema, docs and UI

- **JSON Schemas: unchanged.** The pattern is already in all six files (request and result, v1 to v3). V2.1-T14 adds a test that reads `$defs.id.pattern` from each of the six and compares it with `ID_PATTERN`, so a future schema edit cannot drift from the engine silently.
- **`docs/SCHEMA.md`** (V2.1-T14 edits it; V2.1-T7 edits it after T14 for its fixture list):
  - **1.2**, `id` row: add "The engine checks the pattern when it parses the document (V2.1-T14), for object ids and for the ids in pipe ends. An id that does not match is one `schema_violation` (HTTP 422), see 1.8."
  - **1.8**, Structural row: add "an object id or end id that does not match the id pattern (1.2)" to the examples. After "The schema's coordinate range and colour pattern are likewise UI-only checks." add: "The id pattern is not UI-only: results are keyed by id, so the engine enforces it (1.2)."
  - **2**, under the example or in 2.1: add "Every key of `results` matches the id pattern, because the engine refuses any other id (1.2)."
  - **7**, Version 1: one sentence: "The ids of v1 components, nodes and pipes and the ids in `from`/`to` follow the same rule (1.2), and give the same `schema_violation`."
  - **8.1**, Ids bullet: add "Every id, and every id in a pipe or duct end, must match the pattern of 1.2. The engine refuses one that does not with one `schema_violation` (HTTP 422, `version: 3` envelope)."
  - **8.4**: after "A body that neither can read stays one `schema_violation` (HTTP 422)" add "; so does a body with an id that does not match the pattern, whatever its version."
  - One message example (66.2) in 1.8.
  - The code tables (3, 8.3) are unchanged.
- **Can the UI ever produce a bad id? No.**
  - Every id the app writes comes from `model/ids.ts` `nextId`: a prefix (`B`, `CH`, `C`, `J`, `P`, plus `R`, `DJ` and `D` from V2.1-T8, L22) followed by decimal digits, with an explicit fallback that keeps it within 64 characters. That always matches the pattern.
  - Ids are never user-editable: the Inspector edits `name`, not `id`, and the JSON tab is read-only.
  - Every document-producing operation passes the R-VALID gate (`parseDrawing` with Ajv), so paste and the other edits cannot introduce one either.
- **What the UI shows for a loaded file with a bad id:**
  - **Open file…:** the file is refused before anything is replaced, with today's notice. Ajv's first error is the id. Measured with the v2 `single-loop.json` and `components[0].id = "1B1"`: `single-loop.json was not opened: The drawing does not match the file format at /components/0/id: must match pattern "^[A-Za-z][A-Za-z0-9_-]{0,63}$".`
  - **Autosave:** a hand-edited autosave with a bad id is treated as corrupted. The drawing is not loaded, and the existing corrupted-storage notice appears (`DrawingMenu.tsx`).
  - **Calculate:** the UI therefore never sends such a document to the engine. If an API caller does, the 422 body goes through the UI client's existing 422 path (`api/client.ts`) with no code change.
- **No UI file changes.** A friendlier load message (naming the object, as `describeError` does for coordinates) is owner polish for a later UI card. It is not part of V2.1-T14, because every `ui/src/model/**` file is in V2.1-T8 to T11's lists.
- **`docs/OWNER_GUIDE.md`: untouched by V2.1-T14.** V2.1-T13 mentions the rule in its v2 Phase 1 section (one sentence: the app always writes valid ids; a hand-edited file with a bad id is refused on open, and the engine refuses it too).

### 66.5 Waves

- **Precondition:** V2.1-T4 (PR #72) merged. V2.1-T14 edits `drawing.rs` and SCHEMA §8, which T4 creates. It is not dispatched while PR #72 is open.
- **Placement (62.2, wave 3):** the engine lane runs **V2.1-T14 first, then V2.1-T5**. The UI lane runs **V2.1-T8** at the same time. That is at most two cards at once.
- **File overlap with the in-flight and neighbouring cards:** none.
  - T14's files are `engine/src/model.rs`, `engine/src/drawing.rs` (id attribute lines only), `docs/SCHEMA.md` and two new test files.
  - T5's are `net.rs`, `graph.rs`, `orient.rs`, `validate.rs`, `flow.rs`, `thermal.rs`, `solve.rs`, `lib.rs` and `net_core.rs`.
  - T8's are all under `ui/`.
  - T4's files are not touched after it merges, except `docs/SCHEMA.md` and `drawing.rs`, whose next owner is T14.
- **Fallback:** if V2.1-T5 is already running when this amendment is approved, T14 starts as soon as either T5 or T8 has merged (two-card limit). Its files are disjoint from both.
- **Before T6 and T7:** T14 **must merge before V2.1-T6 starts.**
  - T6 and T7 add v3 fixtures, which the engine then checks for valid ids.
  - Their interim edits may touch `drawing.rs`.
  - T7 edits `docs/SCHEMA.md` after T14.
  - The 64 table therefore makes T6 depend on T14.
- **Hotspots, added to 62.2:**
  - `docs/SCHEMA.md`: T4 → T14 → T7;
  - `engine/src/drawing.rs`: T4 → T14 → T6/T7.

### 66.6 Risks and owner questions

- **Contract behaviour change, hence owner approval before merge.** A document with a pattern-breaking id that used to calculate (HTTP 200, `ok`, with a schema-invalid result) now gets HTTP 422 with `schema_violation`. The only known client, the UI, cannot produce one (66.4).
- **Q-V2.1-8: report only the first bad id, or all of them?** Default: **only the first** (L34), the rule for every structural error. Listing all would need a separate pass over the raw JSON, which is more code for a case the app cannot produce. The owner can ask for it later without a contract change, because the code and the status stay the same.
- **Q-V2.1-9: should the other UI-only pattern checks (colour `^#[0-9a-f]{6}$`, name length 64) also move into the engine?** Default: **no.** They never key a result, so the engine's output stays schema-valid without them, and they stay UI-only checks (SCHEMA 1.8).
- **Regex semantics.** The schema's pattern is ECMA-262 (Ajv in the UI). `is_valid_id` is hand-written to that meaning: ASCII only, and `$` is the end of input, so `"B1\n"` is refused, as Ajv refuses it. The test checks a fixed table against both the engine and the `jsonschema` dev-dependency. If that crate disagrees with the table on any string, the developer flags it on the card and does not change the table.

---

## 67. Amendment: rooms in series (transfer air) and the room airflow mode (owner decisions, 2026-12-08)

**Owner, 2026-12-08** (answering the architect's question on PR #76, issuecomment-7507975258, option B "full support"):

> "Series rooms should be fully supported and it represents transfer air. This is more common than series coils, but as I've said before, the solver should specifically be robust in the sense that it shouldn't care where a heat source or sink appears in a loop, it should just apply the heat gain or loss to the fluid flowing through it. That said, I see how the conflicts with the room calculating its airflow requirement so there need to be user settings to choose calculated vs user input airflow requirements. And if a user set input results in a mismatch in flow it should throw an error"

Follow-up answers from the owner:
- A User airflow room keeps its setpoint as a target. A miss gives a warning, and the numbers are still shown.
- When two Calculated rooms in series need different flows, each gets an error that names the conflict and tells the user what to change.
- "Flows should match. Any non matching flow must be dealt with using some other path such as bypassing and going to the relief."
- User airflow is entered as CFM (L/s in SI) at the room's supply-air temperature.

**Owner answers to this plan's four questions (2026-12-08, "Recommendations approved for 1-4"):**
1. **Series match tolerance (Q-V2.1-10):** 0.5 CFM, measured at the downstream room's supply-air temperature. The error message quotes the airflow that would match (L38).
2. **Setpoint-miss warning (Q-V2.1-11):** 0.5 °F (0.28 K) (L40).
3. **A third airflow mode, Transfer (Q-V2.1-12):** the room fixes no flow and takes the flow of its duct stream, which the Calculated or User airflow rooms set. It applies its load exactly as in User airflow mode, reports the resulting room temperature and gets the same 0.5 °F warning. It has no airflow input and never causes a mismatch. A duct stream whose rooms are all Transfer is an error on each of those rooms. The Calculated-vs-Calculated conflict message tells the user to set the downstream rooms to Transfer, or to User airflow with a matching value (L44–L46, 67.2.4).
4. **No pre-fill (Q-V2.1-13):** the User airflow field starts empty when a room is switched to that mode (L42, L47).

SPEC.md was amended in PR #77 (R19.3, R21.2–R21.6 and the new acceptance criterion V2.1-10) and in PR #82 (the four answers above, in R19.3 and R21.2–R21.6). Both are merged.

**What this replaces.** V2.1-T6 (PR #76, merged) treats rooms in series like Direct load coils in series. The first room fixes the stream's flow, and every later room must agree within 0.5 % on every pass, including the first pass, whose demands are seeded at the coil setpoint. That has two faults:
- it gives false `flow_conflict` errors, because a downstream room's real supply air is the upstream room's return air, not the coil setpoint (RC-V8: a pair that matches exactly is refused when compared at the seed);
- the 0.5 % tolerance lets a room's return air miss its setpoint.

The architect's option A (refuse rooms in series) is withdrawn. T6's 0.5 % room series rule is an interim behaviour on main, and the new task **V2.1-T15** replaces it (67.7).

**Amended by 67.10 (T15 round 1, owner 2026-12-08, SPEC PR #84: R19.4, R19.5, R21.6).** The owner approved Q1 B, Q2 (b) and Q3 from the PR #83 assessment and stated the general-network principle (R19.4). 67.10 restates the flow and orientation rules by role, judges every direction on real flows, adds one reverse-flow message, extends the setpoint warning to Calculated followers, records the R19.4 audit and lists the T15 fix round. Where earlier text in 67 says otherwise, 67.10 wins.

This section adds one task, V2.1-T15, and changes V2.1-T7, T11, T12 and T13 (V2.1-T6 gets a note only). 54, 55.4, 56, 58.2, 59.1–59.3, 60.3, 60.5, 62.1, 62.2, 62.4, 63.5, 64 and 65 carry pointers to it; 59.6 points to the test-edit list (67.4.6). The reference values come from `docs/reference/series_rooms_ref.py` (standard library only, independent of the engine), with its output in `series_rooms_ref.out.txt`.

### 67.1 Decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| L35 | **Every room has an airflow mode: Calculated (the default), User airflow or Transfer.** A Calculated room needs m = Q / (cp·\|T_set − T_in\|). A User airflow room needs m = its airflow × ρ_a(T_in) × 60, where T_in is its supply air temperature. A Transfer room needs no flow of its own (L44). All three apply their load to the air flowing through them with the same thermal row. | R19.3 and R21.3. Only `required_flow` and the `is_load()` role know the mode. |
| L36 | **The series rule belongs to the load's role.** `SeriesRule::WithinTolerance` covers Direct load coils and Air side coils on the water side, with today's v1 rule (0.5 %, `series_dt_adjusted`). `SeriesRule::MustMatch` covers Calculated and User airflow rooms (67.2). A Transfer room is not a load, so no series rule applies to it. | R19.1: one implementation of the stream logic. The core asks the component's role, as it already does with `is_load()`. Water keeps the v1 rule byte for byte. |
| L37 | **A flow-setting room after the first one of its stream is not evaluated during the iteration.** The stream's first flow-setting room, its **governor**, fixes the flow. Every later flow-setting room, a **follower**, carries that flow and applies its load to it. At convergence, each follower's own demand is evaluated once, at its converged supply temperature, and compared with the stream flow. | A follower's supply air is the return air of the object before it, which is known only once the iteration has settled. Comparing seeded or intermediate demands gives false conflicts (the T6 behaviour). This is the L16 pattern: judge the converged state. |
| L38 | **Match tolerance: 0.5 CFM** (owner, R21.6). A follower matches when its own flow and the stream flow, both as volumetric flow at the follower's supply temperature, differ by at most 0.5 CFM (`SERIES_MATCH_VOLUME`, plus a 1e-9 round-off allowance). | Owner decision (Q-V2.1-10). A typed airflow can only match to the precision it is typed in. 0.5 CFM is half the IP display step. It accepts a value copied from the SI display (0.1 L/s = 0.21 CFM) or from the error message, which quotes the matching flow to 0.1 CFM. |
| L39 | **A mismatch is `flow_conflict`, reused.** The governor and every follower that does not match each get one, and each names the other rooms involved. The field is `parameters.airflow_mode` on a Calculated room and `parameters.airflow_cfm` on a User airflow room. The messages offer Transfer first (67.2.4). | It has the same meaning as the v1 series `flow_conflict`: loads in one stream need different flows. The UI already handles the code, and L18 says to add codes only for new meanings. Transfer is the owner's preferred fix, because it needs no number. |
| L40 | **A new warning, `room_setpoint_missed`** (v3 only), on any room whose resulting room temperature misses its setpoint by more than 0.5 F (`ROOM_SETPOINT_WARNING_F`, 0.28 K). In practice that is a User airflow room, a Transfer room or a Calculated follower; a Calculated governor's return is at its setpoint. (Amended by 67.10, L51: this was User airflow and Transfer rooms only.) | Owner decision (Q-V2.1-11, R21.3; Q2 (b), R21.6). It is a new meaning: no existing warning says that a room does not reach its setpoint. |
| L41 | **Schema: two optional room parameters,** `airflow_mode` (`"calculated"`, `"user"` or `"transfer"`, absent means calculated) and `airflow_cfm` (> 0, used only in user mode). The room result gains a required `airflow_mode`. This is an **additive change within v3**, with no version bump (67.4.5). | Every existing v3 file stays valid and calculates the same, and no released build writes rooms yet. |
| L42 | **"User airflow without an airflow" is an engine `invalid_parameter`,** not a schema rule. | The owner chose no pre-fill (Q-V2.1-13, R21.2), so a room switched to User airflow has no airflow until the user types one. The message sits on the field the user must fill, and the UI's R-VALID gate (Ajv) must accept the drawing in that moment. This is the same split as `max_water_gpm ≥ nominal` (59.1). |
| L43 | **The governor is the first flow-setting room in flow order** (today's `flow.rs` rule, which already skips everything that is not a load). When the rooms of a stream match, the stream carries the governor's flow, and every room of the stream reports that flow. | One stream carries one mass flow, so mass balance needs one value. The rule is deterministic and needs no new concept. |
| L44 | **A Transfer room is a pass-through load: it is not a load for the flow solve.** `ComponentData::is_load()` is false for it (it fixes no flow, has no orientation proxy, no series rule and no place in the iteration), and the thermal row applies its load with the stream's flow as for any room. Its flow comes from its stream: from the governor, or from the junction balance when the stream has no flow-setting room. | R19.3 ("fixes no flow and takes the flow of the stream it sits in"). The flow and orientation code already treat a stream with no load as one whose flow the junction balance sets, so the role needs no new code path there. |
| L45 | **A load whose flow rule sets its outlet state, with pass-through elements just upstream of it (its lead-in), gets its flow from one energy balance over the lead-in and itself:** m = (q_g + Σ q_t) / (h_a(T_set) − h_a(T_e)), where q is the heat each element adds to the air (+Q cooling, −Q heating) and T_e is the air temperature before the lead-in (67.2.8). Today the only such load is a Calculated room (`sets_outlet_state()`), and the only pass-through element is a Transfer room (`is_pass_through()`). With no lead-in this is exactly T6's rule. (Recast by role in 67.10, L52; first written for "a Calculated governor with Transfer rooms upstream".) | It is the same fixed point as evaluating the governor at its own inlet, but it does not iterate on the lead-in. Plain substitution there converges only while the lead-in's load is smaller than the governor's: RC-V10 has a factor of 6 and would diverge. The owner asked for a solver that does not care where a load sits in the loop. |
| L46 | **"Nothing sets the flow" is `flow_undetermined`, reused, on each Transfer room of the stream** (by role: each pass-through element, 67.10 L52; field `parameters.airflow_mode`, `related_ids` the ducts of the stream). It replaces the duct-level `flow_undetermined` of that stream, and while it is reported the other `flow_undetermined` issues of the same calculation (the coil or bypass streams the same open split touches) are dropped (67.2.9). A Transfer room whose stream flow the junction balance does fix (for example on a common return, RC-V13) is not an error. | The code already means exactly this ("the flow here is not set by any load, so it cannot be determined"), it is in the v2 and v3 enums, and the UI lists and outlines it on any object. A new code would change both enums and the TS list for no new client behaviour (L18). The dropped issues are the same undetermined split seen from the other side; they would tell the user to "put a room in this branch" when the fix is to change the Transfer room. |
| L47 | **In the app, every airflow mode change removes `airflow_cfm`.** | R21.2 (owner, Q-V2.1-13): the User airflow field starts empty when a room is switched to that mode. A value kept from an earlier visit to User airflow would be a pre-fill. Undo restores it. |

### 67.2 The air solve with several rooms in one stream

**Terms.**
- A **stream** is today's `flow.rs` stream: the ducts joined through components and through pass-through duct junctions (one inlet, one outlet). It carries one mass flow.
- A **flow-setting room** is a room in Calculated or User airflow mode. A **Transfer room** is a room in Transfer mode. In the air network only flow-setting rooms are loads (`is_load()`); coil air outlets are sources, and Transfer rooms are neither (L44).
- The **governor** of a stream is its first flow-setting room in flow order. Every later flow-setting room is a **follower** (a room in series, transfer air). A Transfer room is never a governor or a follower; it carries the stream's flow wherever it sits.
- A stream can also pass through a coil between two rooms. The second room is still a follower, and its supply air is that coil's setpoint.
- The **lead-in** of a governor is the run of Transfer rooms just upstream of it on its stream (67.2.8). By role (67.10, L52): the run of pass-through elements just upstream of a governor whose flow rule sets its outlet state.

#### 67.2.1 Flow fixing: one rule per load (`required_flow` in `solve.rs`)

| Load | Mass flow m (lb/hr) | Errors the rule can raise |
|---|---|---|
| Direct load coil | unchanged | unchanged |
| Room, Calculated, no lead-in (every follower, and a governor with no Transfer room just upstream) | Q / \|h_a(T_set) − h_a(T_in)\| = Q / (cp·\|T_set − T_in\|) (T6) | `room_dt_too_small`, `setpoint_wrong_side`, `temperature_out_of_range` for the supply air (T6 messages) |
| Room, Calculated governor with a lead-in | (q_g + Σ q_t) / (h_a(T_set) − h_a(T_e)) (67.2.8) | `temperature_out_of_range` (T6 message, quoting T_e), and the lead-in forms of `room_dt_too_small` and `setpoint_wrong_side` (67.2.8) |
| Room, User airflow | `units::mass_flow_from_cfm(airflow_cfm, ρ_a(T_in))` = airflow_cfm × ρ_a(T_in) × 60 | `temperature_out_of_range` for the supply air (T6 message). Never the two Calculated errors: a User airflow room has no flow to calculate, so a supply on the "wrong side" or close to the setpoint only moves its room temperature (warning, 67.2.6). |
| Room, Transfer | none: not a load (L44). `required_flow` treats a call for it as `internal_error`. | none from a flow rule. An out-of-range return air is the thermal solve's `temperature_out_of_range` (67.3, `thermal.rs`); "nothing sets the flow" is 67.2.9. |

The thermal row (`thermal.rs`) is the same for every room, in every mode: h_out = h_in − Q/m for heating and h_in + Q/m for cooling, with m the flow of its stream. The return air of a User airflow or Transfer room, its resulting room temperature, is therefore T_in ∓ Q/(m·cp).

#### 67.2.2 The iteration (`solve::iterate`)

When the graph has no `MustMatch` load and no Transfer room, `iterate` runs exactly today's code. That covers every water graph, so the water side is not touched (67.2.7). Otherwise:

1. **Followers and lead-ins, once.** `flow::series_governors(graph)` gives, for every follower, its governor. Only `MustMatch` followers are deferred. A `WithinTolerance` follower (water) keeps today's treatment. `flow::lead_in(graph, g)` gives each Calculated governor's lead-in (67.2.8).
2. **Seed.** Every load that is not a deferred follower gets `required_flow` at its seed temperature, as today. For a Calculated governor with a lead-in, the seed is T_e's seed: `seed_temperature` of the first room of the lead-in (the source setpoint when a coil air outlet feeds the lead-in directly). Each deferred follower then takes its governor's flow (`m[f] = m[g]`). Its own rule is not evaluated, so no seed temperature is ever used for it. Transfer rooms get no entry: they are not loads.
3. **Each pass.** Run the flow solve and the thermal solve. Then call `required_flow` for every load that is not a deferred follower, at the pass's inlet temperature (for a Calculated governor with a lead-in: at the pass's T_e, the temperature of the lead-in's entry duct), and give each deferred follower its governor's new flow. Convergence (relative change < 1e-10), the `not_converged` object and its `related_ids` use only the loads that are not deferred followers.
4. **Temperatures in stream order.** The thermal solve is unchanged. Each room's row takes the outlet of the object before it at the stream's flow. A room downstream of another room therefore gets that room's return air, and a room after a coil on the same stream gets the coil's setpoint. Only the governor's inlet depends on the iteration from outside its own rule: through mixing upstream of the stream (as today) or through its lead-in, which 67.2.8 solves in closed form.
5. **At convergence: the follower check** (67.2.3). If it finds any issue, the calculation fails (`status: invalid`, no numbers, as for every error).

`flow::solve_flows` no longer compares a `MustMatch` follower's flow with its governor's on any pass. It still checks, as today, that every load's entry is finite and positive. A deferred follower's entry is its governor's flow, so that check passes. A stream with Transfer rooms and no flow-setting room is a free stream: the junction balance gives its flow, exactly as for a duct with no room today.

#### 67.2.3 The follower check (at convergence)

Streams are taken in order of their governor's id, and the followers of each stream in flow order. Transfer rooms take no part. For each follower f of a stream whose governor is g:
- m_s is the stream flow, the governor's converged flow (`flows.component_flow[g]`), and T_f is f's converged supply temperature (`temps.pipe_temp[f.in_pipe]`).
- **Its own rule.** f's rule (67.2.1, the "no lead-in" row for a Calculated follower) is evaluated at T_f. If it fails, the error is reported on f, with the series wording of 67.2.5 when the nearest component upstream of f on the stream is a room (of any mode). A follower with such an error takes no part in the comparison below.
- **The comparison.** With V(m) = `medium.volumetric_flow(m, ρ(T_f))` (CFM), f **does not match** when |V(m_f) − V(m_s)| > `SERIES_MATCH_VOLUME` + 1e-9, where `SERIES_MATCH_VOLUME` = 0.5.
- **The errors.** If one or more followers of the stream do not match:
  - the governor gets one `flow_conflict` that names every follower that does not match;
  - each of those followers gets one `flow_conflict` that names the governor;
  - a follower that matches gets nothing.
- **Order.** For each stream, the governor's error comes first, then the followers' issues (own-rule errors and mismatches) in flow order.
- **Within tolerance.** The stream carries m_s, and every room of the stream, Transfer rooms included, reports m_s. A User airflow follower may therefore report a CFM up to 0.5 CFM away from what was typed. Its resulting temperature is computed with m_s, so the energy balance holds exactly.

#### 67.2.4 Mismatch messages (exact)

`{x:.1}` is Rust's one-decimal format. `m_s` and `m_f` are in lb/hr, `v_s` is V(m_s) at T_f, `cfm_f` is f's `airflow_cfm`, and `sp_f` is f's setpoint. Each message uses only absolute temperatures, CFM and lb/hr, so the SI rewrite (48.5 with T12's `CFM` token) converts every number. It contains no ΔT token.

**Follower f.** The message is *lead* + *need* + *fix*, with `related_ids: [g]`.
- *lead:* `Room {f}: it is in series with Room {g} (transfer air), so both carry the same air. Room {g} sets {m_s:.1} lb/hr, which is {v_s:.1} CFM at this room's {T_f:.1} F supply air, `
- *need*, by f's mode:
  - Calculated (field `parameters.airflow_mode`): `but this room needs {m_f:.1} lb/hr to hold its {sp_f:.1} F setpoint.`
  - User airflow (field `parameters.airflow_cfm`): `but this room's airflow of {cfm_f:.1} CFM is {m_f:.1} lb/hr.`
- *fix*:
  - f and g both Calculated: ` Flows in series must match: set this room to Transfer, or to User airflow at {v_s:.1} CFM, or give the difference another path, such as a bypass duct.`
  - f Calculated, g User airflow: ` Flows in series must match: set this room to Transfer, or to User airflow at {v_s:.1} CFM, change the airflow of Room {g}, or give the difference another path, such as a bypass duct.`
  - f User airflow: ` Flows in series must match: set this room's airflow to {v_s:.1} CFM, set it to Transfer, or give the difference another path, such as a bypass duct.`

**Governor g.** The `related_ids` are the followers that do not match, in flow order. The field is `parameters.airflow_mode` if g is Calculated, else `parameters.airflow_cfm`.

`Room {g}: it sets the air of its duct stream to {m_s:.1} lb/hr, but {names} in series with it {need} a different flow (transfer air). Flows in series must match: {fix} or give the difference another path, such as a bypass duct.`

- `{names}` is `Room R2`, `Rooms R2 and R3`, or `Rooms R2, R3 and R4` (flow order).
- `{need}` is `needs` for one room and `need` for several.
- `{those}` is `that room` for one room and `those rooms` for several.
- `{fix}` is `set {those} to Transfer, or to User airflow with the flow this room sets,` when g is Calculated, and `change this room's airflow, set {those} to Transfer,` when g is User airflow.

The followers are always downstream of their governor, so the Calculated-vs-Calculated pair tells the user to set the downstream room to Transfer, or to User airflow with a matching value, as the owner asked, and the follower's message quotes that value.

#### 67.2.5 A follower's own errors, in series wording

When the nearest component upstream of a follower on its stream is a room U (of any mode), so that pass-through duct junctions are skipped and a coil stops the search, the follower's Calculated-mode errors keep their code, field and first sentences (T6). Only the last sentence, which today points at "the coil that feeds it", changes:
- `setpoint_wrong_side`: ` Its supply air is the return air of Room {U} (rooms in series), so set this room to Transfer or User airflow, or change the setpoints.`
- `room_dt_too_small`: ` Its supply air is the return air of Room {U} (rooms in series), so set this room to Transfer or User airflow, or move the two room setpoints at least 0.1 F apart.`

Example (RC-V7, T6's own series drawing): `Room R2: it is set to cooling at 72.0 F, but the supply air reaching it is 75.0 F, which is warmer than the room. Its supply air is the return air of Room R1 (rooms in series), so set this room to Transfer or User airflow, or change the setpoints.`

#### 67.2.6 The setpoint warning (`room_setpoint_missed`)

After a successful air solve (`system.rs`), every room (amended by 67.10, L51: originally every **User airflow** or **Transfer** room) whose resulting temperature T_ret (its outlet duct) satisfies |T_ret − T_set| > `ROOM_SETPOINT_WARNING_F` + 1e-9, with `ROOM_SETPOINT_WARNING_F` = 0.5 F (0.28 K), gets one warning:
- code `room_setpoint_missed`, severity warning;
- `object_id` the room, field `parameters.airflow_cfm` (User airflow) or `parameters.airflow_mode` (Transfer, and a Calculated follower); `related_ids: []` for a User airflow or Transfer room, and `[g]`, its governor, for a Calculated follower;
- warnings in room-id order;
- message: *lead* + `not its {T_set:.1} F setpoint. {fix}`, where *lead* is
  - User airflow: `Room {id}: with its airflow of {cfm:.1} CFM it reaches {T_ret:.1} F, ` (`cfm` is the room's `airflow_cfm`);
  - Transfer: `Room {id}: in Transfer mode it takes {cfm:.1} CFM from its duct stream and reaches {T_ret:.1} F, ` (`cfm` is the room's result `cfm`, the stream flow at its supply temperature);
  - Calculated follower: `Room {id}: it carries {cfm:.1} CFM, the flow Room {g} sets, and reaches {T_ret:.1} F, ` (`cfm` is the room's result `cfm`; g its governor);

  and `{fix}` is, with *its airflow* reading `its airflow` (User airflow) or `the airflow of its duct stream` (Transfer and Calculated follower), joined by single spaces:

| Mode | T_ret against T_set | Supply T_in | `{fix}` |
|---|---|---|---|
| cooling | above | T_in < T_set | `To reach the setpoint, raise` *its airflow* `or lower the supply air temperature.` |
| cooling | above | T_in ≥ T_set | `The supply air reaching it is already {T_in:.1} F, so lower the supply air temperature below the setpoint.` |
| cooling | below | any | `To reach the setpoint, lower` *its airflow* `or raise the supply air temperature.` |
| heating | below | T_in > T_set | `To reach the setpoint, raise` *its airflow* `or raise the supply air temperature.` |
| heating | below | T_in ≤ T_set | `The supply air reaching it is already {T_in:.1} F, so raise the supply air temperature above the setpoint.` |
| heating | above | any | `To reach the setpoint, lower` *its airflow* `or lower the supply air temperature.` |

A Calculated governor never gets this warning in practice: its return air is at its setpoint to round-off (with or without a lead-in), far inside 0.5 F, so the rule needs no mode condition. A Calculated follower that matches within 0.5 CFM returns within |T_set − T_in| × 0.5 / V_s of its setpoint, which exceeds 0.5 F only on streams below about |T_set − T_in| CFM (RC-V18); the warning then says so (Q2 (b), R21.6). The rows with "the supply air reaching it is already …" never apply to a Calculated follower, because its own rule gives `setpoint_wrong_side` at convergence first (67.2.3). Warnings never block results (R21.3: "the numbers are still shown").

#### 67.2.7 One implementation, and the water side

- **No second copy (R19.1).** The governor and follower rule, the deferral, the lead-in, the comparison and the messages live once, in the shared `flow.rs` and `solve.rs`, and are selected by the load's role (`is_load()`, `series_rule()`), not by the medium. The air solve still calls the same `solve_flows`, `solve_thermal` and `iterate`, and T6's same-code test (`there_is_no_air_specific_copy_of_the_solver`) stays as it is.
- **The water side is not touched in behaviour.** Every water load (Direct load coil, and T7's rated coil) is `WithinTolerance`, and no water component is a Transfer room, so every lead-in is empty. A graph with no `MustMatch` load and no Transfer room runs today's `iterate` and `solve_flows` code path unchanged: the same `required_flow` calls in the same order, the same series comparison and the same messages. The v1 and v2 golden files stay **byte-identical** (L3, no re-record), and every existing water test passes unedited.
- **Rooms in parallel** are unchanged. Each flow-setting room is the governor of its own branch stream, so a User airflow room in a branch fixes that branch's flow (R21.6, RC-V5).

#### 67.2.8 Transfer rooms and the lead-in of a Calculated governor

(By role, 67.10 L52: "Transfer room" below means a pass-through element, `is_pass_through()`, and "Calculated governor" a governor whose flow rule sets its outlet state, `sets_outlet_state()`. Today these are exactly the Transfer room and the Calculated room, so every case and message below is unchanged.)

**Where a Transfer room's flow comes from.** A Transfer room carries the flow of its stream:
- after the governor (or anywhere on a stream with a governor): the governor's flow (RC-V9);
- on a stream with no flow-setting room: the junction balance, exactly as for a duct with no room. That flow is set when the stream joins branches whose flows the rooms in them set, for example a common return main (RC-V13). When the balance leaves it open, 67.2.9 applies.

**The lead-in.** Walking upstream from a Calculated governor g along its stream, through Transfer rooms and pass-through duct junctions, the walk stops at a coil air outlet (a source) or at the stream's entry duct (the duct leaving a branching duct junction). The Transfer rooms passed, in flow order, are g's **lead-in**; the duct where the walk stopped is the **entry duct**, and T_e, h_e are its temperature and enthalpy. `flow::lead_in(graph, g)` returns both; for every water load and every governor with no Transfer room just upstream it returns an empty lead-in and g's own inlet duct.

**The rule (L45).** With an empty lead-in, g follows T6's rule unchanged (the "no lead-in" row of 67.2.1, the same code). Otherwise, with q = +Q for a cooling room and −Q for a heating room (the heat it adds to the air), q_net = q_g + Σ q_t over the lead-in, and tol = 1e-9 × (Q_g + Σ Q_t), the checks run in this order:
1. h_a(T_set) and h_a(T_e): out of range gives T6's supply `temperature_out_of_range` message with `{t_in}` = T_e.
2. |T_set − T_e| < `ROOM_MIN_DT_F` − `ROOM_MIN_DT_TOLERANCE_F` gives `room_dt_too_small` (field `parameters.setpoint_f`, `related_ids` the lead-in rooms in flow order):
   `Room {g}: its setpoint of {sp:.2} F is within 0.1 F of the {T_e:.2} F air before {lead}, so it would need an enormous air flow. Move the room setpoint or that air temperature at least 0.1 F apart, or set this room to User airflow.`
3. |q_net| ≤ tol, or q_net and h_a(T_set) − h_e of opposite signs, gives `setpoint_wrong_side` (field `parameters.setpoint_f`, `related_ids` the lead-in rooms in flow order), because no positive flow brings the air leaving g to its setpoint:
   `Room {g}: it is set to {mode} at {sp:.1} F, but no airflow can bring it there. The air is {T_e:.1} F before {lead}, and together with this room they {effect}. Set this room to User airflow, or change the loads or setpoints.`
4. m = q_net / (h_a(T_set) − h_e); not finite or not > 0 gives T6's `invalid_parameter` message.

- `{lead}` is `Room R1 (Transfer, upstream of it)` or `Rooms R1 and R3 (Transfer, upstream of it)` (flow order; three or more as in 67.2.4's `{names}`).
- `{effect}` is `warm the air by a net {q_net:.0} BTU/hr` (q_net > tol), `cool the air by a net {−q_net:.0} BTU/hr` (q_net < −tol), or `neither warm nor cool the air`.
- `{mode}` is `cooling` or `heating`.

When the rule passes, the governor's actual supply air is h_e + Σ q_t / m, which is always on the right side of its setpoint, and its return air is at the setpoint. The rule gives the same answer as evaluating g at its own inlet (it is the same energy balance), but in one step: with T_e fixed by a coil, the first pass is already converged (RC-V10).

**User airflow governors** need no lead-in rule. Their flow depends on the lead-in only through ρ_a(T_in), and the iteration converges with a factor of about (T_in − T_e) / T_in in absolute degrees (RC-V15: 0.032). They use the 67.2.1 User airflow row at their own inlet.

#### 67.2.9 A stream whose flow nothing sets (`flow_undetermined` on Transfer rooms)

The orientation solve (stage 3) or the flow solve reports `flow_undetermined` on every duct of a stream whose flow the junction balance cannot fix. For a stream with Transfer rooms that happens exactly when nothing sets its flow: a closed duct loop whose rooms are all Transfer (RC-V12), or a branch whose rooms are all Transfer beside branches whose flows are set (RC-V14). `system::map_air_flow_issues`, which already turns such issues into `coil_no_air_flow` (58.2), applies these rules first:
1. A `flow_undetermined` on a duct whose stream has at least one Transfer room (by role: at least one pass-through element, `is_pass_through()`, 67.10 L52) is replaced by one `flow_undetermined` on each Transfer room of that stream (once per room; rooms in id order within the stream, streams in the order their first issue arrives), with field `parameters.airflow_mode` and `related_ids` the ducts of the stream in id order:
   `Room {id}: it is in Transfer mode, so it takes the air of its duct stream, but no room in Calculated or User airflow mode sets the flow of that stream. Set this room, or another room in series with it, to Calculated or User airflow.`
2. If rule 1 replaced at least one issue, every other `flow_undetermined` of the same list is dropped, including those 58.2 would turn into `coil_no_air_flow`. They are the same open split seen from the other side (RC-V14: the coil stream D1/D6 is undetermined only because R2's branch is), and once a room sets that flow they resolve or show on the next Calculate.
3. Otherwise the 58.2 mapping is unchanged.

Other codes are unchanged: a `zero_flow` on a stream with Transfer rooms stays on its ducts with today's text. A `reverse_flow` on such a stream (judged on real flows only) uses the one general text of 67.10.3, which replaces the Transfer text first planned in 67.3.

### 67.3 What changes in each engine file (V2.1-T15)

| File | Change |
|---|---|
| `graph.rs` | `ComponentData::Room` gains `airflow_mode: AirflowMode` (from `drawing.rs`: Calculated, User, Transfer) and `airflow_cfm: Option<f64>`, both carried as entered, so the input check sees a bad value in any mode. A User airflow room with no `airflow_cfm` reaches `required_flow` only after the input check has stopped the calculation, so `required_flow` treats it as `internal_error`. `is_load()` is false for a Transfer room and its doc comment says "fixes the flow of its stream"; a new `is_transfer()` is true only for it. `load_btu_hr()` and `mode()` still return a Transfer room's values, so the thermal row applies its load. `ComponentData::room(load, setpoint, mode)` keeps its signature and builds Calculated with no airflow, so T5's and T6's tests compile unedited. New: `ComponentData::room_user(load, setpoint, mode, cfm)`, `ComponentData::room_transfer(load, setpoint, mode)` and `ComponentData::series_rule() -> SeriesRule` (`WithinTolerance` for every non-room load, `MustMatch` for a flow-setting room). |
| `net.rs` | The air builder copies `parameters.airflow_mode()` (absent means Calculated) and `airflow_cfm` into the room. `Network::check_parameters` (the room arm, beside load and setpoint; it runs in stage 2, so its issues stop the calculation before orientation) gains two `invalid_parameter`s, field `parameters.airflow_cfm`, with the `Room {id}: ` prefix of the existing `bad` helper: `airflow must be a number greater than 0 CFM (got {cfm}). Enter a positive airflow.` (whenever the field is present, in any mode), and `it is set to User airflow but has no airflow. Enter its airflow, or set it to Calculated or Transfer.` (user mode, field absent). |
| `orient.rs` | `proxy_flows`: a User airflow room's proxy is `USER_AIRFLOW_PROXY × airflow_cfm`, with `USER_AIRFLOW_PROXY = 1.08` (BTU/hr per CFM·F: 60 min/hr × 0.075 lb/ft³ × 0.24 BTU/lb·F). That puts it on the same Q/ΔT scale as a Calculated room's proxy `Q / ROOM_PROXY_DT_F`, which is unchanged. A Transfer room's proxy is 0 (not a load). Only the sign and rough size matter (stage 4 re-orients with real flows). Because `is_load()` is false for a Transfer room, a stream with Transfer rooms and no flow-setting room is `Kind::Source` (its sense is fixed by the room's ports, and nothing fixes its flow) with no other change. **Amended by 67.10.2–67.10.3:** `orient` takes a `judge` flag. The sign of a `Kind::Source` stream is judged only on real flows, and every such `reverse_flow` uses the one general 67.10.3 text, which replaces the water, Air side coil and Transfer texts (the Transfer text first planned here is withdrawn). |
| `flow.rs` | (1) A new `pub(crate) fn series_governors(graph) -> Result<Vec<Option<ComponentIdx>>, Vec<Issue>>`: for every stream, every load after the first maps to the first (built with the existing `build_streams`, whose `coils` list already holds loads only, so Transfer rooms are skipped). (2) A new `pub(crate) fn lead_in(graph, g) -> LeadIn { entry_pipe, rooms }` (67.2.8), with a visited guard. (3) In step 2, a `MustMatch` follower gets `series_governor[c] = Some(governor)` and **no comparison**. The `WithinTolerance` branch is unchanged byte for byte. (4) The `Medium::Air` arm of the series message's fix text is removed, because it is now unreachable. The water text is unchanged. (5) The doc comments say that `series_governor` is always set for a `MustMatch` follower and that a Transfer room is not a load. |
| `solve.rs` | (1) New constants: `SERIES_MATCH_VOLUME = 0.5` (in the medium's volumetric unit, CFM for air), `ROOM_SETPOINT_WARNING_F = 0.5` (pub, used by `system.rs`) and `ROOM_AIRFLOW_ROUND_OFF = 1e-9`. (2) `required_flow`: the Room arm dispatches on `airflow_mode`. Calculated calls the existing `room_flow`, or the new `lead_in_room_flow` (67.2.8) when the governor's lead-in is not empty; User calls the new `user_room_flow` (snap T_in, ρ_a(T_in) with the existing supply `temperature_out_of_range` message, then `units::mass_flow_from_cfm`, finite and > 0); Transfer is `internal_error`. (3) `room_flow` takes `series_up: Option<&str>` for the 67.2.5 wording (`None` gives today's text). (4) `iterate`, as in 67.2.2. (5) A new private `check_followers`, as in 67.2.3 and 67.2.4, called at convergence; its issues fail the iteration (`Iterated::Failed`). (6) A new private `upstream_room(graph, c)`. (7) The water `build` is unchanged. |
| `thermal.rs` | One string. The `Medium::Air` advice becomes `Change a leaving air temperature, or a room's load, setpoint or airflow`, because the return air of a User airflow or Transfer room depends on the airflow. The logic and the water text are unchanged. |
| `system.rs` | The room result gains `airflow_mode`. `AirSolution` gains `pub warnings: Vec<Issue>` with the 67.2.6 warnings, built in `build_solution`. `map_air_flow_issues` gains rules 1 and 2 of 67.2.9 before its existing coil rule. |
| `drawing.rs` | `AirflowMode` (`calculated`, `user`, `transfer`) is declared with `string_enum_deserialize!`, so `null` or an object is refused. `RoomParameters` gains `airflow_mode: Option<AirflowMode>` and `airflow_cfm: Option<f64>`, both `default`, `skip_serializing_if = "Option::is_none"` and `de_present` (absent gives `None`, an explicit `null` is refused). An absent field stays absent on a round trip. A helper `RoomParameters::airflow_mode()` returns the effective mode. |
| `result.rs` | `IssueCode::RoomSetpointMissed` (warning, `"room_setpoint_missed"`) is appended at the end of `ALL` (33 codes), and `V3_ONLY` becomes `[IssueCode; 7]`. `RoomResult` gains `airflow_mode: AirflowMode`, serialized last. No other code is added: the Transfer error reuses `flow_undetermined` (L46). |
| `units.rs` | `mass_flow_from_cfm(cfm, rho_lb_ft3) = cfm × rho × 60`, beside `cfm_from_mass_flow`. |

Unchanged: `validate.rs`, `linalg.rs`, `medium.rs`, `air.rs`, `water.rs`, `drycoil.rs`, `model.rs` and `api/`. (`lib.rs` was on this list until 67.10: its stage-4 loop, `calculate_traced`, now gets the 67.10.2 re-orientation rule, the same as `system.rs`'s `solve_network`. The rows above for `graph.rs`, `orient.rs`, `flow.rs`, `solve.rs` and `system.rs` also gain the 67.10.9 changes.)

### 67.4 Contract

#### 67.4.1 Request (`schema/system-description.v3.schema.json`, room `parameters`)

| Field | Schema | Default and meaning |
|---|---|---|
| `airflow_mode` | optional, `"enum": ["calculated", "user", "transfer"]`; `null` is invalid | Absent means `"calculated"`. |
| `airflow_cfm` | optional, `"type": "number", "exclusiveMinimum": 0`; `null` is invalid | CFM at the room's supply-air temperature (R21.2). It is used only when `airflow_mode` is `"user"`. On a Calculated or Transfer room the engine checks it (> 0) and otherwise ignores it. The app never leaves one there: it removes the field on every mode change (L47). |

The room `parameters` object stays closed (`additionalProperties: false`). The schema has no `if`/`then`: "user without `airflow_cfm`" is the engine's `invalid_parameter` (L42). Every v3 file written so far has neither field, so it stays valid and calculates bit for bit as before.

#### 67.4.2 Result (`schema/calculation-result.v3.schema.json`)

- The room result gains **required** `airflow_mode` (`"calculated"`, `"user"` or `"transfer"`), the effective mode. `return_temp_f` is the room's actual outlet air temperature in every mode (ruling 1 on PR #83, 67.10.9 item 5): the setpoint for a Calculated room that sets its stream's flow; for a Calculated room that follows another flow-setting room, its actual return, which may miss the setpoint because the flows match only within 0.5 CFM (a miss over 0.5 F gives `room_setpoint_missed`); the resulting room temperature in User airflow and Transfer modes (R21.5). `cfm` stays at the supply temperature and is the stream flow (67.2.3).
- The warning enum gains `room_setpoint_missed`.
- The v2 result schema is **unchanged**, because a v1 or v2 request has no rooms.

#### 67.4.3 Codes (59.3 becomes: v3 adds seven codes, six errors and one warning; 29 errors and 4 warnings, 33 in all)

| Code | Severity | Attached to | Raised when |
|---|---|---|---|
| `flow_conflict` (existing, new use) | error | every room involved in a series mismatch (67.2.3), field `parameters.airflow_mode` or `parameters.airflow_cfm` | flow-setting rooms in one duct stream need flows more than 0.5 CFM apart |
| `flow_undetermined` (existing, new use) | error | each Transfer room of a stream whose flow nothing sets (67.2.9), field `parameters.airflow_mode`, `related_ids` the stream's ducts | a closed duct loop or a branch whose rooms are all Transfer |
| `setpoint_wrong_side`, `room_dt_too_small` (existing, new form) | error | a Calculated governor with a lead-in (67.2.8), field `parameters.setpoint_f`, `related_ids` the lead-in rooms | no positive airflow brings its return air to the setpoint, or T_e is within 0.1 F of it |
| `room_setpoint_missed` (new) | warning | any room (67.10 L51): User airflow room (field `parameters.airflow_cfm`), Transfer room or Calculated follower (field `parameters.airflow_mode`) | the resulting room temperature misses the setpoint by more than 0.5 F |
| `reverse_flow` (existing, new text) | error | each link of a stream whose flow no component fixes, `related_ids` its components (67.10.3) | the real flows need it to run backwards through a component (R19.5); judged on real flows only |
| `invalid_parameter` (existing) | error | room, field `parameters.airflow_cfm` | `airflow_cfm` ≤ 0 or not finite; user mode without `airflow_cfm` |

Why `flow_conflict` is reused for the mismatch:
1. It already means "loads in one stream need different flows" (the v1 series rule), which is exactly this case.
2. The UI lists it, outlines the object, and shows its `related_ids` with no code change.
3. A new code would change both enums and the TS list for no new behaviour in any client.

Why `flow_undetermined` is reused for "nothing sets the flow" (the owner asked the architect to choose):
1. Its meaning is exactly the SPEC's reason: "the flow here is not set by any load, so it cannot be determined". It is what the engine already detects in that situation; 67.2.9 only moves it from the ducts to the rooms the user must change.
2. It is in the v2 and v3 result enums and in the UI's list, and the UI outlines any object it names.
3. The precedent for a new code, `coil_no_air_flow` (59.3), had a different meaning (no air through a coil at all, with no room on its loop). Here the rooms exist and air would flow; only its amount is open. L18: no new code without a new meaning.

`field` and the message tell the flavours of each reused code apart.

Why `room_setpoint_missed` is new: no existing warning means "a room does not reach its setpoint". `series_dt_adjusted` concerns a water coil's dT, and `mode_conflict` concerns a missing source type.

#### 67.4.4 `docs/SCHEMA.md` and the examples (V2.1-T15)

- **SCHEMA §8:**
  - the room parameters table: the two fields, the three modes, their default, the CFM basis, "used only in user mode" and "the app removes it on a mode change";
  - the room result row: `airflow_mode`;
  - 8.3: the code table counts (seven v3-only codes: six errors and one warning), the `room_setpoint_missed` row with its message, the `flow_conflict` row extended with rooms in series, the `flow_undetermined` row extended with Transfer rooms, and the `setpoint_wrong_side` and `room_dt_too_small` rows extended with the lead-in form;
  - a new subsection "Rooms in series (transfer air) and airflow mode", with the three modes, the governor, follower and lead-in rule, the 0.5 CFM match, the bypass advice, the 0.5 F warning, the all-Transfer rule and one example message of each kind;
  - from 67.10: the v2 `reverse_flow` row (about line 365: "The mass balance needs flow to run backwards through a boiler or chiller") becomes "The real flows need flow to run backwards through a component whose stream has nothing that fixes its flow (a boiler, chiller, coil air outlet or Transfer room); judged on real flows only", the 67.10.3 template and the RC-V17 example in the new subsection, and the `return_temp_f` and "Return air" wording of 67.10.9 item 5;
  - the fixture list;
  - one sentence on the version: "These fields were added to version 3 before v2 Phase 1 shipped. Files without them are unchanged (PLAN 67.4.5)."
- **New fixtures** (inputs exactly as in 67.6, built on `v3/valid/rc-r1.json` for the ring cases and on `v3/valid/rc-n.json` for the RC-N layout cases, both of which already have a chiller and the RC-S coil C1):
  - `v3/valid/`: `rc-v1-series-pair.json`, `rc-v4-setpoint-miss.json`, `rc-v5-parallel-user.json`, `rc-v8-series-calculated-match.json`, `rc-v9-series-transfer.json`, `rc-v10-transfer-lead-in.json`, `rc-v13-transfer-return-main.json`, and from 67.10 `rc-v16-transfer-branch-forward.json`;
  - `v3/engine-invalid/`: `rc-v2-series-calculated-mismatch.json`, `rc-v3-series-user-mismatch.json`, `room-user-airflow-missing.json`, `rc-v11-transfer-lead-in-wrong-side.json`, `rc-v12-all-transfer-ring.json`, `rc-v14-transfer-branch.json`, and from 67.10 `rc-v17-room-pulls-air-backwards.json`;
  - `v3/invalid/`: `room-airflow-cfm-zero.json`, `room-airflow-cfm-null.json`, `room-airflow-mode-null.json`, `room-airflow-mode-unknown.json` (`"auto"`).
- **One existing fixture edit:** `v3/results/air-kinds-shape.result.json` gains `"airflow_mode": "calculated"` on R1.
- Result fixtures that calculate end to end (`results/rc-v1…`, `rc-v4…`, `rc-v9…`) come with V2.1-T7, because until T7 every drawing with an Air side coil ends in the 59.4 interim error.

#### 67.4.5 v3 is already merged (V2.1-T4): an additive change within v3

V2.1-T4 merged the v3 schemas, and V2.1-T8 writes v3 files. This amendment **adds to v3 and does not bump the version**:
- **Backward compatible:** every existing v3 document, fixture and autosave is valid under the new schema, and absent means Calculated. It calculates bit for bit as before, except that rooms in series now follow 67.2 instead of T6's interim rule. Every v1, v2 and water-only v3 path is untouched (golden files, `contract_v3` V2.1-2 tests).
- **Not forward compatible, and acceptable:** a v3 file that uses the new fields is refused by a build from before V2.1-T15. Ajv sees a closed object, and the engine's `deny_unknown_fields` gives a `schema_violation`. No released build can be affected. Rooms can be drawn from V2.1-T9 on, but the two fields can be set in the app only from V2.1-T11 on, which comes after T15. Until v2 Phase 1 ships, v3 is a format under construction. Moving files between builds is by file, as the T8 note says.
- **A v4 would cost more than it gives.** It would need a fourth request schema, a v3 → v4 migration on both sides and a second autosave key, all for two optional fields.
- **Owner approval.** V2.1-T15 changes the contract (two request fields, one result field, one code), so it merges only after the owner approves on its PR, like V2.1-T4 and V2.1-T14. The owner's blanket approval of 2026-12-08 covers it; Maxwell merges it.

#### 67.4.6 Existing tests that change in V2.1-T15 (and only these)

| File | Change |
|---|---|
| `engine/tests/airside_network.rs`, `temperature_out_of_range_uses_the_air_range_and_words` | the advice text of 67.3 (`thermal.rs`). The rest of the expected message is unchanged. |
| `engine/tests/airside_network.rs`, `rooms_in_series_that_need_different_flows_are_a_flow_conflict_in_air_words` | replaced by the RC-V7 expectation (`setpoint_wrong_side` on R2 with the series wording). The test may be renamed. |
| `engine/tests/contract.rs`, `issue_codes_match_the_result_schema_enums_and_severity` | 4 warnings, 33 codes, `V3_ONLY` 7. The v2 warnings equal the Rust warnings minus `V3_ONLY`. |
| `engine/tests/contract_v3.rs`, `the_six_new_codes_are_v3_only_errors_at_the_end_of_all` | 33 codes. `V3_ONLY` is the six errors plus `room_setpoint_missed` (a warning). (29, 4). The test may be renamed. |
| `engine/tests/contract_v3.rs`, `the_v3_result_schema_accepts_each_new_code_and_the_v2_schema_refuses_it` | only if needed to place the new warning in `warnings` rather than `errors` |
| `engine/tests/contract_v3.rs`, `result_schema_accepts_a_built_result_of_every_new_kind_and_v2_rejects_them` | the `RoomResult` literal gains `airflow_mode` |
| `engine/tests/contract_v3.rs`, `the_engine_invalid_fixtures_report_the_documented_issues` | six new arms for the six new engine-invalid fixtures, and from 67.10 a seventh for `rc-v17-room-pulls-air-backwards.json` |
| `engine/tests/contract.rs`, `issue_code_serializes_to_exactly_the_section_14_4_strings` | (granted on PR #83, ruling 2) `"room_setpoint_missed"` appended to the expected strings |
| `engine/tests/contract_v3.rs`, the `VALUE_INVALID` list | (granted on PR #83, ruling 2) `room-airflow-cfm-zero.json` added: it fails the schema but parses in the Rust model, and the engine refuses it with `invalid_parameter` (AC4) |
| `ui/src/model/schema.v2.test.ts` (the v3 code tests, ~46–53 and 488–506) | the v3 warnings equal the v2 warnings plus `room_setpoint_missed`; 29 errors, 4 warnings, 33 codes |
| `ui/src/model/schema.v2.tester.test.ts` (115–132) | 4 warnings, 33 codes |

Any other existing test that needs an edit is a defect in the card. The developer flags it on the card instead of editing the test. The golden files are never edited or re-recorded.

Also accepted on PR #83 (ruling 2 and 3): the new UI enum-parity `it` in `ui/src/model/schema.v2.test.ts` with the `AIRFLOW_MODES` export in `ui/src/model/schema.ts` (test hardening), and the `README.md` section (docs only). The 67.10 orientation change needs no edit to an existing water test: `direction.rs` (`a_source_stream_forced_backwards_is_reverse_flow`, `a_free_reversal_does_not_leak_next_to_an_unrelated_zero_flow`, `ordinary_systems_need_no_re_orientation`), `orient.rs` (`reverse_flow_names_the_source_stream_and_its_sources`), `flow.rs` (`pipe_drawn_against_the_flow_is_reverse_flow`, which calls `flow::solve_flows` directly and keeps its text) and `api/tests/direction_live_binary_tester.rs` check codes, ids, `related_ids` and the word "backwards", which the 67.10.3 text keeps.

### 67.5 UI and guide (V2.1-T15 contract part, T11, T12, T13)

- **Types, in V2.1-T15** (the only UI file it touches besides the two tests above). `ui/src/model/schema.ts` gains:
  - `AirflowMode = 'calculated' | 'user' | 'transfer'`;
  - `RoomParameters.airflow_mode?` and `airflow_cfm?`;
  - `RoomResult.airflow_mode`;
  - `'room_setpoint_missed'` in `WARNING_CODES`.

  This must land in the same PR as the schema change, or the UI contract tests (which compare the TS lists with the v3 schema enums) fail on main. `checkDrawing` reads the schema file, so it accepts the new fields with no code change. Defaults (`defaults.ts`) do not change: a new room is Calculated, and neither field is written.
- **Inspector (V2.1-T11, 60.3):**
  - room fields: **Airflow mode**, a three-way `<select>` (Calculated, User airflow, Transfer), and **Airflow** (CFM | L/s, `airFlow` quantity, > 0, "Must be greater than 0."), shown only in User airflow mode, with the hint "At the room's supply-air temperature. Rooms in series must carry the same flow.";
  - in Transfer mode there is no Airflow field; a hint under the select reads "Takes the airflow of its duct stream, set by the other rooms in it.";
  - an empty Airflow field in User airflow mode is not a draft error, because the engine reports it on Calculate (L42);
  - the mode change is one undo step through `ops.setRoomAirflowMode(doc, ids, mode)`, for every selected room whose mode differs: to User airflow it writes `airflow_mode: 'user'`, to Transfer it writes `airflow_mode: 'transfer'`, and to Calculated it removes `airflow_mode` (absent is Calculated, as `max_water_gpm` follows its default). In every case it removes `airflow_cfm` (L47), so the Airflow field starts empty after a switch to User airflow (R21.2). A room already in the chosen mode is left untouched, and a selection in which no room changes is a no-op (no undo step);
  - Airflow commits on Enter or blur (48.7);
  - multi-edit (SameTypeView) of rooms adds Airflow mode (a mixed selection shows the select with no value until one is chosen) and Airflow (only when every selected room is in User airflow mode).
- **Results (V2.1-T12, 60.5):**
  - the room's Inspector Results gain an "Airflow mode" row (Calculated / User airflow / Transfer);
  - in User airflow and Transfer modes the "Return temperature" row is labelled "Room temperature" (R21.5);
  - card lines are unchanged;
  - `units/messages.ts` adds a ΔT suffix rule: an `F` token followed by ` apart` is a ΔT. This fixes a gap in 60.5 that T6's own `room_dt_too_small` template already has ("at least 0.1 F apart"), and it is needed by 67.2.5 and 67.2.8;
  - every new template of 67.2.4–67.2.9 and 67.3 (net.rs, orient.rs) gets one SI sample test (CFM, lb/hr, BTU/hr and absolute F convert; IP is verbatim), and from 67.10 also the 67.10.3 `reverse_flow` template (RC-V17) and the Calculated-follower warning lead (RC-V18);
  - `room_setpoint_missed` shows in the Issues panel and outlines the room as a warning, as every warning does; a `flow_undetermined` on a Transfer room outlines the room, as every error does.
- **Guide (V2.1-T13):** a subsection "Rooms in series (transfer air)" covers:
  - the three airflow modes, and when to use each: Calculated for a room that sets its own flow, User airflow for a known airflow, Transfer for a room that takes the air another room sends it;
  - that User airflow is CFM at the room's own supply-air temperature, so the same CFM typed on two rooms at different temperatures is not the same flow, and the message quotes the number that matches;
  - the 0.5 CFM match;
  - what to do about a mismatch (Transfer, User airflow at the quoted value, or a bypass duct);
  - that a stream needs at least one Calculated or User airflow room unless the junction balance sets its flow, and the error otherwise;
  - the 0.5 °F warning, which a Calculated room in series can also get on a very small stream (67.10, L51);
  - reverse flow (R19.5, 67.10.3): a Transfer room on a branch is fine while the real flow runs forward through it; a room that asks for more air than reaches it would pull air backwards through another room or a coil, and that is an error, with the RC-V17 example and what to change;
  - that switching a room to User airflow starts with an empty Airflow field.

  The traceability table adds R21.2, R21.3, R21.4 (the all-Transfer error), R21.6 and V2.1-10, mapped to the V2.1-T15 tests, and from 67.10 R19.4 (the role test of 67.10.9 item 3, and the 67.10.5 audit) and R19.5 (RC-V16, RC-V17).

### 67.6 Reference cases (V2.1-10; `docs/reference/series_rooms_ref.out.txt`)

All cases use the coil C1 of `v3/valid/rc-r1.json` (cooling, leaving air 55 F). **Ring** means D1 C1.out → R1.in, D2 R1.out → R2.in, D3 R2.out → C1.in, so R1 and R2 share one duct stream whose entry is D1. **RC-N layout** is `v3/valid/rc-n.json`: D1 C1.out → DJ1, D2 DJ1 → R1.in, D3 DJ1 → R2.in, D4 R1.out → DJ2, D5 R2.out → DJ2, D6 DJ2 → C1.in. cp_a = 0.240278972 BTU/(lb·F). Engine tests compare at 1e-6 relative (the SPEC floor is 0.5 %), and messages exactly.

| Id | Case | Inputs | Expected |
|---|---|---|---|
| RC-V1 | **Matching series pair** (V2.1-10) | ring; R1 Calculated cooling 24,000 @ 72 F; R2 User airflow cooling 4,000 @ 75 F, `airflow_cfm` 1313 | `ok`, no warning. Stream m = 5875.523331 lb/hr (R1, R2, C1 and every duct). R1 cfm 1270.62467 (55 F); R2 cfm 1312.594514 (72 F, the stream flow; the entry 1313 is 0.405 CFM away, a match); R2 supply 72.0, return (room temperature) **74.83333333** = 72 + 4000/(m·cp); C1 entering air 74.83333333, load 28,000 = 24,000 + 4,000; D3 cfm 1319.589488 |
| RC-V2 | **Two Calculated rooms, different flows** (V2.1-10) | ring; R1 Calculated 24,000 @ 72; R2 Calculated 4,000 @ 75 | `invalid`. R2 needs 5549.105368 against 5875.523331 (72.92 CFM apart). Two `flow_conflict`s, R1 first: R1 (field `parameters.airflow_mode`, related [R2]): `Room R1: it sets the air of its duct stream to 5875.5 lb/hr, but Room R2 in series with it needs a different flow (transfer air). Flows in series must match: set that room to Transfer, or to User airflow with the flow this room sets, or give the difference another path, such as a bypass duct.` R2 (field `parameters.airflow_mode`, related [R1]): `Room R2: it is in series with Room R1 (transfer air), so both carry the same air. Room R1 sets 5875.5 lb/hr, which is 1312.6 CFM at this room's 72.0 F supply air, but this room needs 5549.1 lb/hr to hold its 75.0 F setpoint. Flows in series must match: set this room to Transfer, or to User airflow at 1312.6 CFM, or give the difference another path, such as a bypass duct.` |
| RC-V3 | **User airflow mismatch** (V2.1-10) | ring; R1 Calculated 24,000 @ 72; R2 User airflow 4,000 @ 75, `airflow_cfm` 1250 | `invalid`. R1's error as in RC-V2. R2 (field `parameters.airflow_cfm`, related [R1]): `Room R2: it is in series with Room R1 (transfer air), so both carry the same air. Room R1 sets 5875.5 lb/hr, which is 1312.6 CFM at this room's 72.0 F supply air, but this room's airflow of 1250.0 CFM is 5595.3 lb/hr. Flows in series must match: set this room's airflow to 1312.6 CFM, set it to Transfer, or give the difference another path, such as a bypass duct.` **Boundary** (V_s = 1312.594514): 1312.10 and 1313.08 match (`ok`); 1312.08 and 1313.10 do not (`flow_conflict`) |
| RC-V4 | **User airflow setpoint miss** (V2.1-10, warning) | RC-V1 with R2's load 6,100 | `ok` with numbers. R2 return 76.32083333 (= 72 + 6100·17/24000), C1 load 30,100. One warning `room_setpoint_missed` on R2, field `parameters.airflow_cfm`: `Room R2: with its airflow of 1313.0 CFM it reaches 76.3 F, not its 75.0 F setpoint. To reach the setpoint, raise its airflow or lower the supply air temperature.` **Threshold controls:** load 4,927 gives return 75.48995833 (miss 0.490), no warning; 4,955 gives 75.50979167 (miss 0.510), warning |
| RC-V5 | **Parallel User airflow room** (V2.1-10) | RC-N layout; R1 Calculated 24,000 @ 75; R2 User airflow cooling 12,000 @ 72, `airflow_cfm` 650 | `ok`, no warning. R1 4994.194831 (unchanged from RC-N); R2 3005.679218 = 650 CFM at 55 F (its result cfm is 650 within 1e-9); R2 return 71.61586107 (miss 0.384); total 7999.874049; mixed return 73.72852548; C1 load 36,000; C1 cfm 1792.985735. Control at 600 CFM: return 73.00051616 and the warning `Room R2: with its airflow of 600.0 CFM it reaches 73.0 F, not its 72.0 F setpoint. To reach the setpoint, raise its airflow or lower the supply air temperature.` |
| RC-V6 | User airflow governor, Calculated follower | ring; R1 User airflow 24,000 @ 72, `airflow_cfm` 1300; R2 Calculated 4,000 @ 75 | `invalid`. m_s 6011.358436; R2 supply 71.61586107; R2 needs 4919.217693. R1 (field `parameters.airflow_cfm`): `Room R1: it sets the air of its duct stream to 6011.4 lb/hr, but Room R2 in series with it needs a different flow (transfer air). Flows in series must match: change this room's airflow, set that room to Transfer, or give the difference another path, such as a bypass duct.` R2 (field `parameters.airflow_mode`): `Room R2: it is in series with Room R1 (transfer air), so both carry the same air. Room R1 sets 6011.4 lb/hr, which is 1342.0 CFM at this room's 71.6 F supply air, but this room needs 4919.2 lb/hr to hold its 75.0 F setpoint. Flows in series must match: set this room to Transfer, or to User airflow at 1342.0 CFM, change the airflow of Room R1, or give the difference another path, such as a bypass duct.` |
| RC-V7 | Calculated follower on the wrong side | ring; R1 Calculated 24,000 @ 75; R2 Calculated 12,000 @ 72 (T6's series test) | `invalid`, one error: `setpoint_wrong_side` on R2 with the 67.2.5 text (the example there). R1 gets nothing (R2 has no demand to compare). |
| RC-V8 | Two Calculated rooms that match at their real inlets | ring; R1 Calculated 17,000 @ 72; R2 Calculated 3,000 @ 75 | `ok`. Both need 4161.829026 lb/hr (m·cp = 1000). R2 return 75.0 (1e-9 F), C1 load 20,000. At the 55 F seed, R2's demand would be 624.2743539, and T6's rule refuses this drawing. |
| RC-V9 | **Transfer room after the governor** (V2.1-10, R21.3) | ring; R1 Calculated cooling 24,000 @ 72; R2 **Transfer** cooling 4,000 @ 75 (no `airflow_cfm`) | `ok`, no warning, the RC-V1 numbers: stream m = 5875.523331; R2 cfm 1312.594514, `airflow_mode` `transfer`, return (room temperature) 74.83333333 (miss 0.167); C1 load 28,000. **Warning controls:** load 6,100 gives return 76.32083333 and the warning on R2, field `parameters.airflow_mode`: `Room R2: in Transfer mode it takes 1312.6 CFM from its duct stream and reaches 76.3 F, not its 75.0 F setpoint. To reach the setpoint, raise the airflow of its duct stream or lower the supply air temperature.`; 4,927 gives no warning and 4,955 gives the warning (as RC-V4) |
| RC-V10 | **Transfer room before a Calculated governor** (lead-in, L45) | ring; R1 **Transfer** cooling 24,000 @ 72; R2 Calculated cooling 4,000 @ 75 | `ok`, no warning. q_net 28,000; m = 28000/(cp·20) = 5826.560636 (R1, R2, C1, every duct). R1 cfm 1260.036131 (55 F), return 72.14285714 (miss 0.143); R2 supply 72.14285714, cfm 1302.005975, return 75.0 (1e-9 F); C1 load 28,000; D3 cfm 1309.000949. It is `ok` with `solve_air_with_max_iter(…, 2)` (plain substitution would have a factor of 6 here and diverge) |
| RC-V11 | **Lead-in that cannot reach the setpoint** | ring; R1 **Transfer** heating 10,000 @ 70; R2 Calculated cooling 4,000 @ 75 | `invalid`, one error: `setpoint_wrong_side` on R2, field `parameters.setpoint_f`, related [R1] (q_net −6,000): `Room R2: it is set to cooling at 75.0 F, but no airflow can bring it there. The air is 55.0 F before Room R1 (Transfer, upstream of it), and together with this room they cool the air by a net 6000 BTU/hr. Set this room to User airflow, or change the loads or setpoints.` |
| RC-V12 | **Every room of the stream in Transfer mode** (R21.4) | ring; R1 **Transfer** cooling 24,000 @ 72; R2 **Transfer** cooling 4,000 @ 75 | `invalid`, exactly two errors, R1 then R2: `flow_undetermined`, field `parameters.airflow_mode`, related [D1, D2, D3], each `Room {id}: it is in Transfer mode, so it takes the air of its duct stream, but no room in Calculated or User airflow mode sets the flow of that stream. Set this room, or another room in series with it, to Calculated or User airflow.` No duct and no coil issue. |
| RC-V13 | Transfer room on the common return (its flow set by the junction balance) | RC-N layout with D6 replaced by D6 DJ2 → R3.in and D7 R3.out → C1.in; R1 Calculated 24,000 @ 75; R2 Calculated 12,000 @ 72; R3 **Transfer** cooling 6,000 @ 77 | `ok`, no warning. R1 4994.194831, R2 2937.761665 (RC-N); R3 7931.956496, supply 73.88888889 (the DJ2 mix), cfm 1778.29807, return 77.03703704 (miss 0.037); C1 entering air 77.03703704, load 42,000, cfm 1788.790531 |
| RC-V14 | Transfer room alone in a parallel branch (R21.4) | RC-N layout; R1 Calculated 24,000 @ 75; R2 **Transfer** cooling 12,000 @ 72 | `invalid`, exactly one error: `flow_undetermined` on R2, field `parameters.airflow_mode`, related [D3, D5], with the RC-V12 text. The coil stream (D1, D6), undetermined with it, is not reported (67.2.9 rule 2). |
| RC-V15 | Transfer room before a User airflow governor | ring; R1 **Transfer** cooling 24,000 @ 72; R2 User airflow cooling 4,000 @ 75, `airflow_cfm` 1300 | `ok`, no warning. m = 5817.284765 (the fixed point m = 1300 × ρ_a(T_R2,in) × 60); R2 supply 72.17019205, cfm 1300 (1e-9), return 75.03189072 (miss 0.032); R1 return 72.17019205 (miss 0.170); C1 load 28,000 |
| RC-V16 | **Transfer room on a branch the junction balance sets, forward** (67.10, R19.5; the PR #83 reviewer's case) | split-return layout (below); R1 Calculated cooling 12,000 @ 65; R2 Calculated cooling 16,000 @ 85; R3 **Transfer** cooling 1,000 @ 68 | `ok`, no warning. R1 (= C1) 4994.194831; R2 3329.463221 (supply 65, R1's return); R3 1664.73161 forward, supply 65, cfm 367.0052971, return 67.5 (miss 0.5, under the 0.5 + 1e-9 threshold); DJ1 mix = C1 entering air 79.16666667; C1 load 29,000, cfm 1130.744531. The proxies give R3 −200 (Q/20 F: 600 − 800), which is not judged (67.10.2); the seeded pass 1 gives R3 +2774.552684 |
| RC-V17 | **A room that asks for more air than reaches it** (67.10.3, R19.5; the owner's example) | RC-V16 with R2 Calculated cooling 30,000 @ 85 | `invalid`, exactly two errors, D6 then D7: `reverse_flow`, no field, related [R3]. Pass 1 (seed) gives R3 +832.365805; pass 2 gives R2 6242.743539 > R1 4994.194831, so R3 −1248.548708. D6: `Duct D6: the real flows need 1248.549 lb/hr to run backwards through Room R3 (out port to in port). At duct junction DJ2, where this duct's stream starts, the other ducts take 6242.744 lb/hr out but bring only 4994.195 lb/hr in, and the difference can only come back through this stream. Reverse flow through a component is not allowed: lower the flow taken out at DJ2, or give DJ2 another supply.` D7: the same with `Duct D7` and `this duct's` |
| RC-V18 | **Calculated follower that matches but misses its setpoint** (67.10, L51; Q2 (b)) | ring; R1 Calculated cooling 180 @ 72; R2 Calculated cooling 220 @ 92 | `ok` with numbers. m_s 44.06642498 lb/hr; V_s (R2 result cfm, at 72 F) 9.844458852; R2 needs 10.227299 CFM (0.383 CFM away: a match); R2 return 92.77777778 (miss 0.778); C1 load 400. One warning `room_setpoint_missed` on R2, field `parameters.airflow_mode`, related [R1]: `Room R2: it carries 9.8 CFM, the flow Room R1 sets, and reaches 92.8 F, not its 92.0 F setpoint. To reach the setpoint, raise the airflow of its duct stream or lower the supply air temperature.` **Control:** R2 215 BTU/hr gives a match (0.150 CFM), return 92.30555556 (miss 0.306), no warning |
| RC-V19 | **A known limitation** (67.10.6). It was V2.1-T16's acceptance case; T16 was dropped (Q-V2.1-16, 67.10.12), and RC-V19 is now one case of V2.1-T18's sweep: a forward Transfer branch that the seeded first pass shows backwards | parallel-then-return layout (below); R1 Calculated cooling 12,000 @ 65; R3 **Transfer** cooling 2,000 @ 62; R2 Calculated cooling 16,000 @ 75 | **Correct answer (the target for V2.1-T18; V2.1-T18b criterion 2, 67.10.13):** `ok`, no warning: R1 4994.194831, R2 (= C1) 6242.743539, R3 1248.548708 forward (D4, D5 `a_to_b`), R3 return 61.66666667 (miss 0.333), R2 supply 64.33333333, C1 load 30,000. **T15 and T17 give `reverse_flow` on D4 and D5**, because pass 1 at the 55 F seed gives R2 3329.463221 < R1, so R3 −1664.73161 (T17's seed proxy is the same −1664.73161; a sensed stream is not judged at stage 3). Neither T15 nor T17 pins this wrong answer in a test |
| RC-V20 | **V2.1-T17's acceptance case** (67.10.5 A6, 67.10.10; Q-V2.1-14 (b)): equal room loads | RC-V16 with R2 Calculated cooling 12,000 @ 85 | **With T17:** `ok` with numbers. The seed proxies are R1 4994.194831, R2 1664.73161 and R3 +3329.463221 (no cancellation). R1 (= C1) 4994.194831; R2 2497.097416 (supply 65, cfm 550.5079457); R3 2497.097416 forward, cfm 550.5079457, return 66.66666667 (miss 1.333); DJ1 mix = C1 entering air 75.83333333; C1 load 25,000, cfm 1123.749557. One warning `room_setpoint_missed` on R3, field `parameters.airflow_mode`, `related_ids` []: `Room R3: in Transfer mode it takes 550.5 CFM from its duct stream and reaches 66.7 F, not its 68.0 F setpoint. To reach the setpoint, lower the airflow of its duct stream or raise the supply air temperature.` **Before T17** (T15): `zero_flow` on D6 and D7 (proxies 600 − 600 = 0). Not a T15 test |

**Split-return layout** (RC-V16, RC-V17, RC-V20): D1 DJ1 → C1.in, D2 C1.out → R1.in, D3 R1.out → DJ2, D4 DJ2 → R2.in, D5 R2.out → DJ1, D6 DJ2 → R3.in, D7 R3.out → DJ1. Its streams are DJ1 → C1 → R1 → DJ2 (R1 governs), DJ2 → R2 → DJ1 (R2 governs) and DJ2 → R3 → DJ1 (nothing fixes its flow). **Parallel-then-return layout** (RC-V19): D1 C1.out → DJ1, D2 DJ1 → R1.in, D3 R1.out → DJ2, D4 DJ1 → R3.in, D5 R3.out → DJ2, D6 DJ2 → R2.in, D7 R2.out → C1.in. RC-V16…RC-V20 are in `series_rooms_ref.out.txt` (added by this amendment).

### 67.7 Tasks and waves

**Which tasks change:**

| Task | Change |
|---|---|
| V2.1-T6 (PR #76, merged) | **None.** It publishes no air numbers (the 59.4 interim), and its 0.5 % room series rule is an interim behaviour that V2.1-T15 replaces. |
| V2.1-T14 (PR #78, merged) | None. It ran before V2.1-T15, because both edit `drawing.rs` and `docs/SCHEMA.md`. |
| **V2.1-T15 (new)** | Rooms in series and the three room airflow modes: engine, contract and UI types (card in 64). **Owner approval before merge** (covered by the owner's blanket approval of 2026-12-08; Maxwell merges). Round 1 (fix round after PR #83 round 0) follows 67.10.9. |
| V2.1-T16 (**dropped after its spike**, Q-V2.1-16 → C, 67.10.12; was approved as Q-V2.1-15) | Nothing of it merges. Its follow-up is V2.1-T18a and V2.1-T18b (67.10.13). Original entry: judge the direction of a stream whose flow no component fixes on the converged state only (RC-V19), with one shared stage-4 loop for both media. Its spike is its first step, behind a gate (67.10.11). **Owner approval before merge** (covered by the blanket approval of 2026-12-08). Runs after V2.1-T17. |
| **V2.1-T17 (new)** | The general orientation proxy (Q-V2.1-14 (b); 67.10.10, card in 64): every proxy is the load's seed flow; RC-V20 and example R solve. **Owner approval before merge** (covered by the blanket approval of 2026-12-08). Runs after V2.1-T15 and before V2.1-T16. |
| V2.1-T7 | Depends on V2.1-T15 as well, and (from Q-V2.1-14/15) on V2.1-T17. Since Q-V2.1-16 (67.10.12) it does not depend on V2.1-T16, and the RC-V19 item of its criterion 8 is skipped. The v3 result's `warnings` are the air warnings (`AirSolution.warnings`, room-id order) followed by today's water warnings. It adds `results/rc-v1-series-pair.result.json`, `results/rc-v4-setpoint-miss.result.json` and `results/rc-v9-series-transfer.result.json`, and criterion 8 (V2.1-10 end to end, with the RC-V19 and RC-V20 fixtures). Its rated flow rule is also the coil's stage-3 proxy (67.10.10). Optional hint: the L16 clamp check can use the same "check at convergence" place in `iterate` as T15's follower check. |
| V2.1-T8 (PR #75, merged) | None. T15 adds the new types to `schema.ts` afterwards. |
| V2.1-T9, V2.1-T10 (merged) | None. |
| V2.1-T11 | Depends on V2.1-T15 as well. Adds the 67.5 room fields (the three-way Airflow mode select, Airflow in User airflow mode only), `ops.setRoomAirflowMode`, criterion 10 and the tester steps. |
| V2.1-T12 | Depends on V2.1-T15 as well. Adds the 67.5 result rows, the ` apart` ΔT rule, the new message samples and criterion 7. |
| V2.1-T13 | Adds the 67.5 guide subsection and the traceability rows, and (from Q-V2.1-14/15) how directions are decided and the R19.4/R19.5 traces. |
| **V2.1-T18a (new, 67.10.13)** | The spike for directions and room checks on settled flows: at least two mechanisms and the oscillation trigger measured on the whole sweep and G2–G11, recorded in `SPIKE.md`. A docs-only PR that merges on ACCEPT; if the gate fails it blocks (`needs_input`). |
| **V2.1-T18b (new, 67.10.13)** | The build: rules 1–7 of 67.10.13, the one stage-4 loop in `stage4.rs`, the permanent sweep test, the RC-V19 fixture and the guide's 19.17 bullet. **Owner approval before merge.** Waits for T18a and the owner's answers to Q-V2.1-17 and Q-V2.1-18. |

**Lanes and waves** (this updates 62.2 from wave 4 on; at most two cards at once, one per lane; amended for the owner's answers to Q-V2.1-14 and Q-V2.1-15):

| Engine lane | UI lane | Why |
|---|---|---|
| V2.1-T6, V2.1-T14 (merged) | V2.1-T8, V2.1-T9, V2.1-T10 (merged) | as planned |
| **V2.1-T15** (fix round 1 in flight, PR #83) | – | T15 needs T6 (air solve), T14 (`drawing.rs`, SCHEMA §8) and T8 (`schema.ts`, the UI contract tests), all merged. Its UI files (`model/schema.ts`, `schema.v2.test.ts`, `schema.v2.tester.test.ts`) belong to no in-flight UI card. |
| **V2.1-T17** (the general proxy rule) | – | It needs T15's `orient(…, judge)`, roles and seed step with lead-ins. It is small and certain, so the owner's Q14 answer ships even if T16's spike fails, and T16's spike then measures stage 4 on the final stage 3 (L56). |
| ~~V2.1-T16~~ (dropped, 67.10.12) | – | Its spike failed G1, and the owner chose C (Q-V2.1-16). |
| V2.1-T7 | – | T7 builds the coupled result on T15's air semantics, after T17 (its `solve.rs`, `system.rs`, `lib.rs` and `SCHEMA.md` edits come after T17's). The stage-4 loops stay two (A10) until V2.1-T18. |
| – | V2.1-T11 ‖ V2.1-T12 | Both need T7 and T15 (wave 6 as before). |
| – | V2.1-T13 | as before |
| **V2.1-T18a** (spike, docs-only PR) | – | After T7 (merged). The owner started it on 2026-12-09 (67.10.13). Its probe code stays on a spike branch, so it touches no UI file. |
| **V2.1-T18b** (build) | – | After T18a's gate and the owner's answers to Q-V2.1-17 and Q-V2.1-18. It edits `solve.rs`, `orient.rs`, `lib.rs`, `system.rs` and `OWNER_GUIDE.md`, so no other engine card runs beside it. |

**Hotspots, added to 62.2:**
- `engine/src/solve.rs`, `orient.rs`, `flow.rs` and `system.rs`: T6 → T15 → T17 → T7 → T18b (`flow.rs`: T15 → T17 → T7); T16 was dropped (67.10.12); T18a merges docs only;
- `engine/src/lib.rs` (stage-4 loop): T15 → T17 (call site) → T7 → T18b, which moves the loop into the new `engine/src/stage4.rs` (A10);
- `engine/src/drawing.rs`: T4 → T14 → T15 → T7; `docs/SCHEMA.md`: T4 → T14 → T15 → T17 → T7 → T18b (T17 and T18b add fixture-list lines only);
- `engine/tests/contract_v3.rs`: T4 → T6 → T15 → T7;
- `engine/tests/series_rooms.rs`: T15 → T18b (the one L63 edit only);
- `ui/src/model/schema.ts`: T8 → T15;
- `docs/OWNER_GUIDE.md`: T17 (one row, 67.10.10) → T13 → T18b (19.17).

### 67.8 Risks and open questions for the owner

**Answered (owner, 2026-12-08; SPEC PR #82):**
- **Q-V2.1-10: how close must two flows in series be?** 0.5 CFM at the downstream room's supply-air temperature, with the matching airflow quoted in the message (L38).
- **Q-V2.1-11: the setpoint warning threshold.** 0.5 °F (0.28 K) (L40).
- **Q-V2.1-12: a room that just takes the flow it is given.** Yes: the Transfer mode (L44–L46, 67.2.8, 67.2.9).
- **Q-V2.1-13: pre-fill the airflow when switching to User airflow?** No: the field starts empty (L42, L47).

No question is open. One reading of the SPEC is recorded in 67.9 and can be reversed at the T15 approval with a one-rule change.

**Answered after 67.10 (owner, 2026-12-08: "recommendations approved for Q14 and 15"):**
- **Q-V2.1-14: proxy zeros on air streams → (b).** Every orientation proxy becomes the load's own flow rule at its seed temperature: one general rule instead of a proxy formula per kind (R19.4), with the proxy-zero rule kept. The owner accepts that this changes part of the 2026-12-03 water outcome: example R solves as in v1, and R0 stays `zero_flow`. Design: 67.10.10. Task: **V2.1-T17** (64), a small card of its own before T16 (L56).
- **Q-V2.1-15: V2.1-T16 → yes.** It judges a sensed stream's direction at convergence (67.10.11). It goes in the engine lane after T15 and before T7, after T17 (L56), and is owner approval before merge (covered by the blanket approval). Its spike is its first step (L58).

**Answered after T16's spike (owner, 2026-12-08: "I agree with C too"):**
- **Q-V2.1-16: T16's spike failed G1. How to go on? → C.** The current T16 design is dropped now, so T7 goes ahead on T15 and T17. A redesign, V2.1-T18, follows after T7. It decides directions and transient room checks only on settled flows, and its spike must pass the whole 576-case sweep plus G2–G8 before anything is built (67.10.12, L59–L63). The options were: A) drop T16 for Phase 1 (the plan's default); B) build T16 with the developer's damped warm start (it solves RC-V19 and 37 of the 171 forward drawings that the seed shows backwards); C) drop now and redesign after T7 (recommended: "B fixes the test case, not the problem").

No question is open from 67.10.12. The two-steady-state rule and the oscillation finding go to the owner with the V2.1-T18 cards as Q-V2.1-17 and Q-V2.1-18 below.

**Status (2026-12-11):** the owner answered Q-V2.1-17 → (a) and Q-V2.1-18 → (b) (63.5 item 11). The T18a spike then failed its gate, and V2.1-T18 is parked (63.5 item 12). The questions below are kept as asked.

**Open (asked with 67.10.13, 2026-12-11):**
- **Q-V2.1-17: when a forward and a reversed steady state both exist, which is the answer?** Recommended: **(a) the drawn (forward) state wins**, because reverse flow is an error only when the real flows force it, and in the sweep a reversed state exists only on a degenerate identity where R1's flow is undetermined. Other options: (b) the reversed state wins; (c) forward wins with a warning. Details in 67.10.13.
- **Q-V2.1-18: may an oscillation fix change golden digits?** Recommended: **(b) a relaxation that only a detected oscillation turns on**, because every non-oscillating system then stays bit-identical and L3 holds. Other options: (a) leave the 40 drawings as `not_converged`, a listed limitation; (c) damp every pass, which re-records every golden once and slows every system. Details in 67.10.13.
- V2.1-T18a may start on the recommended answers. V2.1-T18b waits for both answers.

**Open after 67.10 (non-blocking for T15). Both answered on 2026-12-08; see above. The original wording is kept for the record:**
- **Q-V2.1-14: proxy zeros on air streams.** The owner's proxy-zero ruling (15.1, 2026-12-03) was made for water, where `Q / dT` cancels exactly only in contrived designs. Air rooms' proxies are `Q / 20 F`, so two rooms of equal load in the RC-V16 layout cancel exactly and give `zero_flow` on a Transfer branch whose real flow is 2,497 lb/hr (RC-V20). Options: **(a)** keep the ruling and document it in the guide; **(b, recommended)** make every proxy the load's own flow rule at its seed temperature (one general rule instead of one proxy formula per kind, R19.4), keeping the zero rule. Under (b), RC-V20's proxies are 1200/cp and 400/cp (no cancellation), and the water example R would solve as v1 did (X ≈ 4.64), while R0 stays `zero_flow`. Because (b) changes part of the 2026-12-03 outcome for water, it is the owner's call; it would be a small follow-up task (orient.rs `proxy_flows` and its tests).
- **Q-V2.1-15: V2.1-T16.** Approve the proposed follow-up (67.10.7) and its place in the engine lane (recommended: after T15 and before T7).

**Risks:**
- **The same CFM is not the same flow.** User airflow is at each room's own supply temperature, as the owner decided. For example, 1,313 CFM entered on R2 at 72 F is the same air as 1,270.6 CFM at the coil's 55 F. A user who types one CFM number on every room of a stream will often get the mismatch error. The message offers Transfer and gives the matching number, and the guide explains it (67.5).
- **Convergence with a lead-in.** A Calculated governor's lead-in is solved in closed form (L45), so it adds no iteration. A User airflow governor's lead-in converges with a factor of about ΔT/T_abs (RC-V15: 0.03). A Calculated governor fed by a branching junction whose mix depends on its own flow converges as today's water and air mixing loops do, and `not_converged` names it otherwise.
- **Dropped cascade issues (67.2.9 rule 2).** When a Transfer room gets `flow_undetermined`, other undetermined splits of the same calculation are not reported until it is fixed. A drawing with two independent open splits therefore shows the second one only on the next Calculate. This is the price of not telling the user to "put a room in this branch" when the fix is the Transfer room.
- **Proxy flows.** A User airflow room's orientation proxy (1.08 × CFM) sits on the same scale as a Calculated room's (Q/20 F), and a Transfer room has none. A drawing whose proxies cancel exactly on a free duct gets `zero_flow`, by the owner's proxy-zero ruling (15.1). That is the same accepted edge case as today, now also reachable with User airflow values and Transfer branches; with equal room loads it is easy to reach (RC-V20, Q-V2.1-14). Since 67.10 a proxy's sign is never judged for a stream whose flow no component fixes. **Resolved by V2.1-T17 (67.10.10):** every proxy is the load's seed flow, so `zero_flow` needs flows that cancel at the supply temperature; RC-V20 solves.
- **Transient reversal (67.10.6, RC-V19).** T15 judges the direction of such a stream on the first stage-4 pass that shows it backwards. Pass 1 runs at seed temperatures, so a branch that is forward at convergence can be refused. V2.1-T16 removes this. **Risk of T16 itself:** a reversed orientation can have no steady state (RC-V17), and the re-orientations can cycle. The spike measures both before anything is built (gate G1–G8, 67.10.11). If it fails, T16 blocks and RC-V19 stays a documented limitation. **Outcome (Q-V2.1-16, 67.10.12):** the spike failed G1, and T16 was dropped. RC-V19 stays a known limitation until V2.1-T18. The 576-case sweep shows that the class is larger than RC-V19: 171 forward drawings that the seed shows backwards, 13 that a transient room check refuses, and 40 that oscillate on the first attempt. **V2.1-T18 (67.10.13):** a spike (T18a) behind the whole sweep and G2–G11, then the build (T18b). **Remaining risk:** no mechanism passes S2a without carrying the drawn orientation through a pass that shows the stream backwards; then T18a blocks with its tables and RC-V19 stays a listed limitation.
- **First-attempt oscillation (67.10.12, S2b).** 40 of the 576 RC-V19-layout drawings give `not_converged` on main although a valid forward state exists. Damping every pass would solve them but changes golden digits (L3), so it is an owner decision with V2.1-T18. This extends the 63.4 "Convergence in mixing loops" risk to air streams. **Now Q-V2.1-18 (67.10.13):** recommended is a relaxation only on detected oscillation. Its risk is a trigger that fires on an ordinary system; T18a measures that on every golden fixture and every existing test, and T18b pins it with a trigger-off unit test.
- **Rule errors at stage 3 (V2.1-T17, 67.10.10).** A load whose own rule refuses its seed temperature is now reported by stage 3, one stage earlier than before. The issues are the same whenever the stage-3 seed equals the iteration's seed. The precedence changes: such a drawing that also has a `flow_conflict` or `zero_flow` shows the rule error first, while a rank-deficient one still shows `flow_undetermined` first. The stage-3 seed can differ from the iteration's only where sources of different supply temperatures are joined through an open stream.
- **Judgements at a seed (audit A17).** The iteration's seed step (since T5 and T6) reports a load's rule error at the seed temperature, which is a guess when several sources at different temperatures are equally near. No Phase 1 reference case reaches it, and a dual-duct mixing box is rank deficient before that (`flow_undetermined`). This is recorded as a known limitation with no task (67.10.5).
- **Interim on main until T15.** Rooms in series give T6's 0.5 % `flow_conflict`. Nothing user-facing shows air numbers before T7, and T15 merges before T7.
- **Contract within v3** (67.4.5). Files with the new fields do not open in pre-T15 builds. No released build is affected.

### 67.9 Notes on the SPEC text (no SPEC change made)

- **R21.4, "a duct stream whose rooms are all in Transfer mode, so nothing sets its flow".** The plan raises the error when nothing sets the flow of such a stream (L46, 67.2.9): always for a closed duct loop or a branch whose rooms are all Transfer (RC-V12, RC-V14). It does not raise it when the junction balance sets the stream's flow from the rooms in other branches, for example a Transfer room on a common return main (RC-V13), because that flow is set "by the other rooms" (R21.3) and the stated reason ("nothing sets its flow") does not hold. If the owner prefers the literal reading (every all-Transfer `flow.rs` stream is an error, whatever the balance gives), only the trigger of rule 1 changes.
- **R21.6, "the only allowed difference is numerical rounding".** The owner fixed it at 0.5 CFM (L38). A Calculated follower that matches within 0.5 CFM returns at its setpoint to within that tolerance, not exactly (R21.3 "the return air leaves at the setpoint"). RC-V8 shows the exact case. Since 67.10 (owner, Q2 (b), R21.6) a follower whose return misses by more than 0.5 F gets `room_setpoint_missed` (RC-V18).
- **R21.5, "volumetric flow at the supply temperature".** For a User airflow follower, this is the stream's flow, which may differ from the typed airflow by up to 0.5 CFM. The plan shows the flow the room actually carries.
- **R21.4 and User airflow.** The SPEC limits "wrong side" and "too close" to Calculated mode, but does not say what a User airflow or Transfer room with its supply on the wrong side gets. The plan gives it the setpoint warning with a dedicated fix text (67.2.6), not an error.
- **R21.4 and a Calculated room after Transfer rooms.** The SPEC's "wrong side" and "too close" are about the supply air. For a Calculated governor with a lead-in, the plan judges them on the air before the lead-in and the net load (67.2.8), because the room's own supply depends on its flow. With no lead-in this is exactly the SPEC's rule.
- **R21.2, "the field starts empty".** The app removes `airflow_cfm` on every mode change (L47), so the field is empty after any switch to User airflow, not only after a switch from a room with results.

### 67.10 General flow logic and reverse flow (owner principle, 2026-12-08; SPEC R19.4, R19.5; T15 round 1)

**Owner, 2026-12-08.** On PR #83 the architect raised three design questions (issuecomment-7520830657). The owner answered "recommendations approved": **Q1 B** (a Transfer branch whose flow the junction balance sets is judged on real flows, not on proxies), **Q2 (b)** (a Calculated follower that misses its setpoint gets the warning) and **Q3** (the SPEC sign fix in R21.3). SPEC PR #84 (merged) records the answers in R19.4, R19.5, R21.3 and R21.6, and adds "allow or disallow reverse flow" to "Planned next". The owner also stated the principle that R19.4 now holds:

> "The long term goal here is to be able to create new components who manipulate the flows in various ways without ever needing to adjust how the underlying loop simulation runs. The loop logic should generally never build in one-off cases, it should only expand it's generalized logic to be able to accept a given case. This should highlight physically impossible scenarios which should be rejected and clearly identified."

This section states Q1 B in general terms, adds one reverse-flow message, applies Q2 (b) and the PR #83 rulings, records the R19.4 audit of 67 and of the T5/T6 net core, proposes one follow-up task and notes how Phase 2's reverse-flow setting fits. The T15 fix round (round 1) is 67.10.9.

**Owner answers to Q-V2.1-14 and Q-V2.1-15 (2026-12-08, "recommendations approved for Q14 and 15").** Q-V2.1-14 → (b): one general orientation proxy, the load's own flow rule at its seed temperature, with the zero rule kept. The owner accepts that this changes part of the 2026-12-03 water outcome: example R solves as in v1, and R0 stays `zero_flow`. Q-V2.1-15 → yes: V2.1-T16, in the engine lane after T15 and before T7, owner approval before merge, covered by the blanket approval. The decisions are L53–L58 (67.10.1). The proxy rule is 67.10.10 (new task V2.1-T17), and T16's design and spike are 67.10.11. 67.10.5–67.10.8 carry pointers.

**Owner answer to Q-V2.1-16 (2026-12-08, "I agree with C too").** T16's spike failed G1, and the owner chose C: the 67.10.11 design is dropped, T7 goes ahead on T15 and T17, and the redesign V2.1-T18 follows after T7, behind the 576-case sweep. The decisions are L59–L63, and the findings, the sweep and the T18 placeholder are 67.10.12.

#### 67.10.1 Decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| L48 | **Every stream is classified by what its components declare, never by their kind.** A *fixed-flow* stream has a component that fixes a flow (`is_load()`). A *sensed* stream has no such component but at least one component with an in → out sense (today a boiler, a chiller, a coil air outlet or a Transfer room). An *open* stream has no component. These are today's `Kind::Coil`, `Kind::Source` and `Kind::Free`, now defined by role. | R19.4. The code already decides with `is_load()`. Only the plan's wording named Transfer rooms. |
| L49 | **The direction of a stream whose flow no component fixes is decided by the real flows (Q1 B).** Stage 3 on proxy flows never judges the sign of a sensed stream. A sensed stream enters stage 4 in its drawn sense. Any stage-4 pass that needs a reversal re-runs stage 3 on that pass's real flows. That run flips open streams and judges sensed streams. A sensed stream whose real flow runs against its sense is `reverse_flow` (67.10.2). | R19.5: "from the real flows, not from a guess". Proxies are not proportional to real air flows. The PR #83 reviewer's case (RC-V16) was refused on a proxy sign. The rule holds for water too: a water source stream is a sensed stream. |
| L50 | **One `reverse_flow` message for every sensed component (67.10.3).** It quotes the real flow and the junction balance that forces it. It replaces the three texts (water source, Air side coil, Transfer room). | R19.5: name the component and explain the condition in plain words. The old texts advised reconnecting the component, which is wrong when the drawing is right and the flows are impossible (RC-V17). |
| L51 | **The setpoint warning applies to every room (Q2 (b)).** Any room whose return misses its setpoint by more than 0.5 F gets `room_setpoint_missed`, whatever its mode. A Calculated governor never misses (its return is at the setpoint to round-off), so in practice the warning goes to User airflow rooms, Transfer rooms and Calculated followers (RC-V18). | Owner, R21.6. The rule has no mode condition. |
| L52 | **Pass-through elements and outlet-state loads are roles.** `ComponentData::is_pass_through()` means "takes whatever flows and adds its own heat; fixes neither flow nor temperature". Today it is true only for a Transfer room. `ComponentData::sets_outlet_state()` means "a load whose flow rule brings its outlet to a fixed state". Today it is true only for a Calculated room. These two methods, `is_load()`, `is_source()` and `series_rule()` make every flow, orientation and lead-in decision. A mode or kind appears only in a component's own flow rule, in input checks and in message wording. | R19.4: a future component that passes air through, or that holds its outlet at a setpoint, joins the lead-in rule (67.2.8) and the all-Transfer rule (67.2.9) by declaring its role. The core does not change. |
| L53 | **Every orientation proxy is the load's seed flow** (Q-V2.1-14 (b)): its own flow rule at its seed temperature, computed by the same function as the iteration's seed step. The zero rule (\|f\| ≤ ε → `zero_flow`) is unchanged, and the per-kind proxy formulas go (67.10.10). | Owner decision. R19.4: one rule for every load, and a future load (T7's rated coil) gets a proxy by having a flow rule. For water it is v1's first-pass flow, so R solves as in v1, while R0's flows still cancel. |
| L54 | **The stage-3 seed walk is the iteration's walk**, with a stream that has a component walked only against its sense, and an open stream walked both ways. If no source is found, the walk is repeated over every link in both directions. | Open streams have no direction yet at stage 3. With no open stream on the walk this equals the iteration's seed exactly, so the proxy equals stage 4's first-pass flow. |
| L55 | **When a load's rule fails at its stage-3 seed,** a rank-deficient balance still gives its `flow_undetermined` issues. Otherwise stage 3 returns the rule errors exactly as the seed step reports them. | A balance cannot be judged with a load whose flow is undefined. The errors are the ones the seed step reports one stage later today, and `flow_undetermined` does not depend on any flow, so undetermined drawings keep today's answer. |
| L56 | **The proxy rule is its own small card, V2.1-T17, ahead of V2.1-T16** (not folded into T16). | T17 is certain and small, with no spike. Shipping it first means the owner's Q14 answer lands even if T16's spike fails. T16's spike then measures stage 4 on the final stage 3. The two cards share `orient.rs`, `solve.rs`, `lib.rs` and `system.rs`, so they run one after the other in the engine lane anyway. |
| L57 | **T16: a sensed stream follows its real sign during stage 4, and the verdict comes at convergence** (Q-V2.1-15). A reversed sensed stream is represented by swapping its components' ports. A converged reversal is `reverse_flow` on the converged flows. If the reversed orientation has no steady state, the result is the judged run of the first pass that showed it backwards, which is T15's verdict (67.10.11). | R19.5: "from the real flows, not from a guess" (RC-V19). The port swap needs no per-kind code, because a source still fixes its outlet temperature and a pass-through element still adds its heat. The fallback keeps RC-V17's answer, which has no steady state in either sense. |
| L58 | **T16's spike is the card's first step, behind a gate (G1–G8), recorded in `docs/tasks/<card>/SPIKE.md`.** If any gate fails, the card blocks (`needs_input`) with nothing merged. | The mechanism is not proven: a reversed orientation can have no steady state, and re-orientations can cycle. One card keeps the spike and the build together. The gate stops a bad design before any code is reviewed, and the owner decides with measurements in hand. |
| L59 | **V2.1-T16's 67.10.11 design is dropped** (Q-V2.1-16 → C). Neither the mechanism as written nor the developer's damped warm start (Option B) merges. | G1 failed. B passes the gate, but the sweep shows that the fallback rule, not the damping, is the limit: B solves 37 of 171 forward drawings that the seed shows backwards. B fixes the test case, not the class (67.10.12). |
| L60 | **The engine lane runs T15 → T17 → T7.** RC-V19 stays a known limitation (67.10.6), V2.1-T13's guide lists it, and the RC-V19 item of T7's criterion 8 is skipped. | This is the 67.10.11 default path. T7 does not need T16, and the owner's Q14 answer (T17) has already shipped (L56). |
| L61 | **Follow-up V2.1-T18 after T7:** directions and transient room checks are judged on settled flows only. Its spike must pass the whole 576-case sweep (67.10.12) plus G2–G8 before anything is built. It is a placeholder, not on the board, until Maxwell starts it. | Owner decision. A gate made of single reference cases passed a mechanism that fails its class. A sweep with a closed-form truth tests the class. After T7, the redesign covers the coupled loop too. |
| L62 | **The first-attempt oscillations (40 of 576, `not_converged`) are recorded for V2.1-T18.** A fix that damps every pass changes the golden digits, so it is an owner decision then. | L3 keeps the goldens byte-identical. The redesign touches the same iteration, so the two are measured together. |
| L63 | **Source-text guard vs a shared loop:** a card that moves the stage-4 `orient` calls into a shared module lists one edit of T15's `the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium`, in which the `orient(&coil_flow, ` assertion moves with the call. A substring kept in a comment is not accepted. | A source-text test must pin code. T16's AC6 and the unedited T15 test could not both hold. That was a plan error (architect ruling on card t_caef2464, kept for V2.1-T18). |
| L64 | **Only a settled state gives an answer, and room checks are judged there** (67.10.13 rules 1 and 2). Inside stage 4 a load whose rule refuses the pass's supply keeps its last flow; its error is reported only at a settled state, with the settled numbers. | In 133 of Option B's 134 misses a room check failed at a transient state (67.10.12). A transient supply is not the design's supply. Where today's error already comes at a settled pass, nothing changes. |
| L65 | **The seed step is unchanged:** its rule errors stay at stage 3 (L55, A17). | Changing it would move T17's precedence and the goldens. It is out of T18's scope. |
| L66 | **The drawn (forward) settled state wins over a reversed one** (Q-V2.1-17 (a), recommended; owner to confirm). | Reverse flow is an error only when the real flows force it (R19.5). In the sweep a reversed state exists only on a degenerate identity with no unique numbers (67.10.13). |
| L67 | **`reverse_flow` needs evidence:** a settled reversed state with no forward one, or no settled state and a last forward pass that needed the reversal. A failed attempt alone is never the verdict. | This is what failed in 67.10.11: its fallback took "the reversed attempt failed" as proof. RC-V17 keeps T15's messages through case (ii), the injection loop its converged numbers through case (i). |
| L68 | **The oscillation fix is a relaxation that only a detected oscillation turns on** (Q-V2.1-18 (b), recommended; owner to confirm). The trigger is a numeric symptom, never a kind, medium or layout, and its factor is chosen on the whole sweep. | Non-oscillating systems stay bit-identical, so L3 holds without a re-record. B's every-pass damping changed every golden digit (67.10.12). |
| L69 | **One stage-4 loop in `engine/src/stage4.rs`** for both media, with `MAX_REORIENTATIONS` defined once and each medium's builder passed in (A10). | R19.1 and R19.4: the loop logic must not exist twice. T18b rewrites the loop anyway, so unifying it now is cheap (67.10.12). The L63 edit is its only test edit. |
| L70 | **V2.1-T18 is two cards: T18a (spike, docs-only PR) and T18b (build, owner approval).** | The spike measures several mechanisms on 576 drawings and eleven gates; the build adds one loop for two media and five test groups. One worker run cannot hold both, and the owner sees the numbers before any build code exists. |
| L71 | **The sweep is a permanent test whose truth is computed in the test** from the inputs (closed form, integer class tests, the four class counts asserted). | A recorded outcome list would pin whatever the engine gives. A closed form tests the class, which a gate of single cases did not (L61). |

#### 67.10.2 Orientation and the stage-4 loop

**Stage 3, `Topology::orient(flows, judge)`:**
- With **`judge = false`**, the first orientation runs on proxy flows. As before:
  - rank deficiency gives `flow_undetermined`;
  - inconsistency gives `flow_conflict`;
  - |f| ≤ ε gives `zero_flow` on every unknown stream, open or sensed (owner ruling of 2026-12-03, unchanged);
  - an open stream's sign gives its direction.

  A sensed stream's sign is **not** judged. The stream enters stage 4 in its drawn sense, whatever its proxy flow.
- With **`judge = true`**, every later orientation runs on the real load flows of a stage-4 pass. It does the same, and in addition a sensed stream with f < −ε gives `reverse_flow` with the 67.10.3 text.

**Stage 4.** The same rule applies in `lib.rs` `calculate_traced` (water) and in `system.rs` `solve_network` (air):
- A pass that reports any `reverse_flow` re-runs stage 3 with `judge = true` on that pass's load flows. This replaces "a free reversal, or reversals only". The re-run either returns its issues (sensed reversals, or zero flows on real flows) or returns a new orientation, and the iteration continues warm-started, as before.
- There are at most 2 re-orientations, as before. When the limit is reached, stage 3 runs once more with `judge = true` on the failing pass's flows. Its issues are returned if it has any. Otherwise the result is `not_converged` with today's text.
- Stage 4 never reports its own `reverse_flow`. Every `reverse_flow` a user sees comes from stage 3 on real flows. Helpers that this leaves unused (in T15's code: `name_sources`, `Topology::source_stream_sources`, and `Topology::is_free_pipe` if nothing else calls it) are removed.

**Water.** Every water drawing that solves today solves identically: the proxy pass never failed on a sensed sign for it, so its passes are unchanged. Three things change:
- (a) A source stream whose proxy flow is negative but whose real flow is positive now solves, as in v1 (15.2).
- (b) A source-stream reversal is reported with the 67.10.3 text. The code, the object ids and the `related_ids` are unchanged.
- (c) A pass that reports a source reversal next to a `zero_flow` now re-orients. Stage 3 then reports both on the same real flows.

No golden file contains `reverse_flow`, so the goldens stay byte-identical (L3).

**Checked against the cases:**
- **RC-V16** (the PR #83 reviewer's case):
  - the proxies give R3 −200, which is not judged;
  - pass 1, at the 55 F seed, gives R3 +2774.55 forward;
  - from pass 2 on, R2 runs at its real 65 F supply (3329.46), and R3 is +1664.73 forward. The result is `ok`.
- **RC-V17** (the owner's example in R19.5):
  - pass 1 is forward (R3 +832.37);
  - pass 2 has R2 needing 6242.74, which is more than R1's 4994.19. The re-orientation on pass 2's flows gives `reverse_flow` on D6 and D7, quoting 1248.549 lb/hr.

**Stage 2 stays as it is.** Some checks use a sensed stream's drawn sense: `direction_conflict`, `node_no_outlet` and `node_no_inlet`. In Phase 1 such an arrangement needs some sensed component to run backwards, which is exactly the error R19.5 asks for, and it is found before any solve (67.10.8 covers Phase 2).

#### 67.10.3 The `reverse_flow` message (R19.5)

For a sensed stream S whose real flow f is below −ε, stage 3 (`judge = true`) reports one issue per link of S, in link-id order:
- the object is the link and there is no field;
- `related_ids` are the components of S in id order;
- the message is:

`{Link} {id}: the real flows need {−f:.3} lb/hr to run backwards through {elements} (out port to in port). At {junction} {J}, where this {link}'s stream starts, the other {link}s take {out:.3} lb/hr out but bring only {in:.3} lb/hr in, and the difference can only come back through this stream. Reverse flow through a component is not allowed: lower the flow taken out at {J}, or give {J} another supply.`

The placeholders:
- `{Link}` and `{link}` are `Pipe`/`pipe` or `Duct`/`duct` (`net::link_word`). `{junction}` is `junction` or `duct junction` (`net::junction_word`, in lower case).
- `{elements}` lists the components of S in flow order (drawn sense), each as `net::component_label` (`Boiler B1`, `Room R3` …), joined as `A`, `A and B` or `A, B and C`.
- J is the junction at the upstream end of S in its drawn sense, which is the end its flow should come from.
- `{out}` and `{in}` sum the absolute real flows of the other streams at J, by their real direction. A stream with both ends at J counts in neither. By the junction balance, out − in = −f.

A sensed stream with no end junction (a closed loop) never reaches this check, because it is `flow_undetermined`. The text keeps the word "backwards", which the existing water tests check. Its numbers are all lb/hr and it has no ΔT token, so the SI rewrite converts it. The example is RC-V17 (67.6). In water the same template reads `Pipe P1: the real flows need … lb/hr to run backwards through Boiler B1 (out port to in port). At junction J2, …`.

#### 67.10.4 The setpoint warning on a Calculated follower (Q2 (b))

The amended 67.2.6 holds the rule. Its parts:
- the lead `Room {id}: it carries {cfm:.1} CFM, the flow Room {g} sets, and reaches {T_ret:.1} F, `;
- field `parameters.airflow_mode`;
- `related_ids` `[g]`;
- *its airflow* reads `the airflow of its duct stream`.

The case is RC-V18. A matching follower returns within |T_set − T_in| × 0.5 / V_s of its setpoint, so the warning fires only on streams below about |T_set − T_in| CFM.

#### 67.10.5 The R19.4 audit

The audit reviewed every rule of 67, and the T5/T6 net core it relies on (15.1–15.2, `orient.rs`, `flow.rs`, `solve.rs`, `system.rs`, `net.rs`, `graph.rs`), for one-off cases keyed to a component kind, a medium or a layout.

| # | Rule (where) | One-off for | Verdict | Action |
|---|---|---|---|---|
| A1 | Stage 3 judges a sensed stream's sign on proxies (15.1; 67.3 `orient.rs`) | an assumption that proxies have real signs, which holds only for water coils (`Q/dT` ∝ real flow); room proxies are `Q/20 F` and `1.08 × CFM` | **Recast:** L49, 67.10.2. Covers RC-V16 (forward, now `ok`) and RC-V17 (backwards, `reverse_flow` on real flows) | T15 round 1 |
| A2 | Three `reverse_flow` texts by kind: water source, Air side coil, Transfer room (67.3) | component kind | **Recast:** one template by role (67.10.3). The names come from `component_label` | T15 round 1 |
| A3 | The lead-in (L45, 67.2.8): "a Calculated governor with Transfer rooms upstream" | room mode and the Transfer kind | **Recast:** a load whose flow rule sets its outlet state is solved by one energy balance, m = (q_g + Σ q_t) / (h_set − h_e). The balance runs from the nearest upstream point whose state does not depend on the stream's flow (a source's outlet, or the stream's entry duct) over every pass-through element in between. Loads whose rule targets a ΔT (water coils: the inlet enters only through cp) or a volume (User airflow: only through ρ) are evaluated at their own inlet. Their substitution factor is small (RC-V15: 0.03), so they need no closed form. The case is covered: a Calculated room is an outlet-state load and a Transfer room is a pass-through element. With no pass-through element upstream, the rule is the load's own rule. A future duct heater with a fixed load, or a future load with a leaving-state setpoint, needs no core change. | T15 round 1: `flow::lead_in` walks on `is_pass_through()`, and `iterate` picks lead-in loads by `sets_outlet_state()` (T15's `solve.rs` matches `Room { airflow_mode: Calculated }` there) |
| A3′ | The lead-in's closed form assumes that each pass-through element adds a fixed heat | none today | **Known limitation.** A future pass-through element whose heat depends on its flow (for example a coil at fixed effectiveness) would leave the lead-in and be iterated. No such element exists. | Record only |
| A4 | 67.2.9 rule 1: "a stream with at least one Transfer room" | component kind | **Recast:** "an open or sensed stream with at least one pass-through element" (`is_pass_through()`). The message stays the element's own. Rule 2 (drop the other `flow_undetermined` issues) is a reporting choice with no kind in it, and stays. | T15 round 1 |
| A5 | 67.2.6: only User airflow and Transfer rooms get the warning | room mode | **Recast:** every room (L51) | T15 round 1 |
| A6 | Proxy flows per kind (`Q/dT`, `Q / ROOM_PROXY_DT_F`, `USER_AIRFLOW_PROXY × CFM`), together with the proxy-zero rule (15.1, owner 2026-12-03) | kind constants; air proxies are not proportional to real flows | **Known limitation:** two rooms of equal load cancel exactly and give `zero_flow` on a Transfer branch that really carries 2,497 lb/hr (RC-V20). **Proposal (Q-V2.1-14):** one general proxy, each load's own flow rule at its seed temperature, with the zero rule unchanged. It changes part of the 2026-12-03 outcome for water (example R would solve as in v1), so it is the owner's call. **Owner chose (b) on 2026-12-08: recast** (L53–L55, 67.10.10). | V2.1-T17 |
| A7 | 67.10.2 judges the first pass that shows a sensed stream backwards, and pass 1 runs at seed temperatures | a guess (the seed), not a kind | **Known limitation:** RC-V19 is forward at convergence but backwards at the seeded pass 1, so T15 refuses it. **Proposal:** V2.1-T16 (67.10.7). **Owner approved on 2026-12-08: recast** (L57, 67.10.11). **T16 dropped after its spike (Q-V2.1-16, 67.10.12): a known limitation again, moved to V2.1-T18,** which also covers transient room checks. | V2.1-T18b (67.10.13) |
| A8 | Two series rules by load: `WithinTolerance` (water coils, judged each pass, 0.5 %) and `MustMatch` (rooms, judged at convergence, 0.5 CFM) (L36) | medium and kind | **Known limitation, kept for L3 and SPEC R23.4** (a Direct load coil in series keeps the v1 rule, and the v1/v2 results stay byte-identical). Each load declares its rule and the core treats both generally. **Proposal:** when Phase 2 allows a water behaviour change, ask the owner whether water coils in series should also be judged at convergence. | No task now |
| A9 | Air side coils in series on the water side are refused (58.4, SPEC R23.4) | component kind | **Known limitation, required by the SPEC for Phase 1.** **Proposal for Phase 2:** give a rated coil the `MustMatch` rule (its water flow is a load flow at a duty), so that rated coils in series follow 67.2 like rooms. | Owner, with Phase 2 |
| A10 | Two copies of the stage-4 orientation loop: `lib.rs` `calculate_traced` (water) and `system.rs` `solve_network` (air, T6) | medium | **Known limitation** (a duplicated loop, R19.1). T15 round 1 keeps every decision in `Topology::orient(…, judge)`, and both loops call it the same way. **Proposal:** fold the two loops into one in V2.1-T16, which edits both anyway. **Approved with T16** (67.10.11, build item 4). **T16 dropped (67.10.12): stays a known limitation and goes with V2.1-T18**, because unification is cheap only alongside the reversal work. | V2.1-T18b (67.10.13) |
| A11 | `required_flow`'s dispatch on the room mode; `room_flow`'s 0.1 F rule; T6's room errors | component-local | **Compliant:** a component's own flow rule is its declaration. The core never asks the mode. | None |
| A12 | Wording by medium and kind: Pipe/Duct, coil/room words (55.4), the thermal advice (67.3), the series wording (67.2.4, 67.2.5), the 58.2 `coil_no_air_flow` mapping | reporting | **Compliant:** detection is general and only the words differ. | None |
| A13 | Stage 2: `direction_conflict`, `node_no_outlet`/`node_no_inlet` on sensed streams | none | **Compliant in Phase 1** (an impossible arrangement, found early). In Phase 2 they become policy checks (67.10.8). | None |
| A14 | 67.2.2: "with no `MustMatch` load and no Transfer room, `iterate` runs today's code" | presence of kinds | **Compliant:** it is a byte-identity guarantee for water. The general path with no deferred follower and empty lead-ins is the same computation. Read it as "no deferred follower and no lead-in". | None |
| A15 | `seed_temperature` (the nearest upstream source), and `is_source()`/`is_load()` in `net.rs`, `flow.rs` and `orient.rs` | role | **Compliant** | None |
| A16 | `Network::check_parameters`, with one arm per kind | component-local input checks | **Compliant** | None |
| A17 | The iteration's seed step reports a load's rule error at its seed temperature (since T5/T6; from T17 also at stage 3, L55) | a guess (the seed), not a kind | **Known limitation, no task.** When several sources at different temperatures are equally near a load, the seed is the one whose id sorts first, and the rule can refuse that temperature although the real mixed supply would pass. No Phase 1 reference case reaches it. The obvious layout, a dual-duct mixing box (two coil outlets into one junction feeding a room), is rank deficient first (`flow_undetermined`, L55). **Proposal:** revisit if a drawing with a determined multi-temperature mix appears; the fix would belong in the seed rule, not in any kind. | Record only |

**What T15 round 1 changes:** A1, A2, A3, A4 and A5, all recast as general rules.

**What remains:**
- A6 is an owner question, Q-V2.1-14.
- A7 and A10 go to the proposed V2.1-T16.
- A8 and A9 are SPEC-required Phase 1 limitations, with Phase 2 proposals.
- A3′ concerns no element today.

**After the owner's answers of 2026-12-08:** A6 is recast by V2.1-T17 (67.10.10), and A7 and A10 by V2.1-T16 (67.10.11). A17 is recorded only. A8 and A9 stay Phase 1 limitations, and A3′ still concerns no element.

**After Q-V2.1-16 (67.10.12):** T16 was dropped, so A7 and A10 are known limitations again. Both move to the V2.1-T18 placeholder after T7.

**After the owner started V2.1-T18 (2026-12-09, 67.10.13):** A7 is resolved by V2.1-T18b's rules 1, 2 and 5 (a sensed stream and the room checks are judged on settled flows only). A10 is resolved by its rule 7 (one loop in `stage4.rs`, L69). Both stay known limitations until T18b merges.

#### 67.10.6 Known limitation: a transient reversal (RC-V19)

T15 judges a sensed stream on the first pass that shows it backwards. Pass 1 uses seed temperatures, which are the coil setpoint for every room. That underestimates the flow of a room fed by return air, so a branch that is forward at convergence can show backwards at pass 1. RC-V19 is an example:
- a Transfer room R3 sits in parallel with R1;
- both feed a common-return Calculated room R2;
- at the 55 F seed, R2 needs 3,329 lb/hr, which is less than R1's 4,994, so R3 shows −1,665;
- at convergence R2 carries 6,243 lb/hr and R3 carries +1,249 forward.

T15 refuses it, and so did T15 round 0 (main has no Transfer mode yet). This is not a regression, but it is a false error, and R19.5 asks for the converged real flows. T15 does not pin this answer in a test. V2.1-T16 fixes it.

**Owner, 2026-12-08 (Q-V2.1-15):** V2.1-T16 is approved. T17 does not change this case, because the seed proxy shows R3 backwards just as pass 1 does. The fix is T16's (67.10.11).

**Owner, 2026-12-08 (Q-V2.1-16 → C):** T16's spike failed on this case, and T16 was dropped. RC-V19 stays a known limitation in Phase 1 until V2.1-T18, and V2.1-T13's guide lists it. The 576-case sweep (67.10.12) shows that the class is wider. It includes forward drawings that a transient room check refuses (13) and drawings that oscillate on the first attempt (40).

#### 67.10.7 Proposed follow-up: V2.1-T16, judge a sensed stream's direction at convergence

**Approved by the owner on 2026-12-08 (Q-V2.1-15); dropped after its spike (Q-V2.1-16 → C, 67.10.12).** The design, the spike gate and the card are in 67.10.11 and §64 (V2.1-T16). The sketch below is the proposal as the owner saw it, and 67.10.11 supersedes it where they differ.

(Original text, before the answer:) This proposal is not on the board. The owner decides on this plan's PR (Q-V2.1-15).

- **Goal.** The direction of every stream whose flow no component fixes is judged on the converged state only. One stage-4 loop serves both media (A10).
- **Design sketch.** The engine represents a reversed sensed stream, which R19.5 asks it to be able to do:
  - the directed description swaps the `in` and `out` ports of the components of a sensed stream whose real flow is negative;
  - each component declares how it behaves reversed: a pass-through element applies its heat to whatever flows through it, and a source fixes the temperature leaving it;
  - a pass with a sign change on a sensed stream re-orients like an open stream, but does not end the calculation;
  - at convergence, a sensed stream that runs reversed is `reverse_flow` in Phase 1, quoting the converged flows with the 67.10.3 text.

  The hard part is a drawing with no steady state in either sense. RC-V17 reversed has none: R2 can never reach 85 F. It must still give RC-V17's `reverse_flow`, not `not_converged`. One candidate is to report the forward orientation's reversal when the reversed orientation fails to converge, but RC-V19 shows that this alone is not enough. The card must settle it with a short spike first (the `spike` approach): try the per-pass signed representation and a feasible start, and measure them on RC-V16, RC-V17 and RC-V19 before building.
- **Acceptance (outline):**
  - RC-V19 is `ok` with the 67.6 values;
  - RC-V16 and RC-V17 are unchanged;
  - every T15 case and every existing test is unchanged;
  - the goldens are byte-identical;
  - one shared stage-4 loop serves both media.
- **Files:** `engine/src/orient.rs`, `lib.rs`, `system.rs` and the two directed builders, plus tests.
- **Size:** a spike plus one card.
- **Owner approval before merge:** it changes how the water path handles reversed source streams.
- **Order (recommended):** the engine lane after T15 and before T7, because T7 builds its coupled loop on the same files. If the owner prefers to ship v2 Phase 1 first, it goes after T13, and RC-V19 stays a documented limitation in the guide.

#### 67.10.8 Room for an "allow reverse flow" setting (v2 Phase 2; not a task)

SPEC "Planned next" asks for a user setting that allows or disallows reverse flow, with a clear warning and explanation when allowed. The Phase 1 design leaves room for it as follows:
- **One policy point.** The decision is the judge step of stage 3 (67.10.2), applied to sensed streams. "Disallow" (Phase 1) gives `reverse_flow` there. "Allow" would orient the stream by its sign, as for an open stream, represent its components reversed (V2.1-T16's mechanism), solve, and add a warning (a new code, for example `reverse_flow_allowed`) with the same 67.10.3 explanation.
- **Components declare their reverse behaviour.** A pass-through element or an opening (relief) is symmetric. A load never runs reversed, because its flow rule gives a positive flow by definition. A source's reversed behaviour is its own declaration.
- **The stage-2 checks become policy checks.** These are `direction_conflict`, `node_no_outlet` and `node_no_inlet`. Under "allow" they apply only to components that declare "never reversed".
- **Nothing else in the core knows the drawn sense.** `flow.rs`, `thermal.rs` and `solve.rs` work on the directed graph, so the setting changes only the judge step, the directed builders and the stage-2 policy.
- **The setting itself** would be a drawing-level option carried in the request. Phase 2 plans it.

T15 builds nothing that prevents this. Its one judge flag is the policy point.

Since 67.10.11, V2.1-T16 builds most of the "allow" mechanism: the follow mode, the reversed builders and the solve to convergence. In Phase 1 the verdict at convergence turns a converged reversal into `reverse_flow`. "Allow" would instead return the converged numbers with the planned warning, so the policy point moves from the stage-3 judge flag to that verdict.

Since Q-V2.1-16 (67.10.12), T16 is dropped, and this paragraph applies to whatever mechanism V2.1-T18 builds. Until then the policy point is still T15's judge flag.

#### 67.10.9 T15 fix round (round 1): requirements

These items are what the developer does on PR #83's branch. T15 stays **owner approval before merge** (covered by the owner's blanket approval of 2026-12-08). Items 1–5, 8 and 9 are required. Items 6 and 7 were non-blocking in round 0 and are required now, because they are small and in the same files.

1. **Orientation by role, judged on real flows (L48, L49, 67.10.2).**
   - **Files:** `engine/src/orient.rs`, `engine/src/lib.rs` (`calculate_traced` and the helpers it leaves unused only; a scope exception granted here) and `engine/src/system.rs` (`solve_network`).
   - **Change:**
     - `Topology::orient` takes `judge: bool` (or a two-value enum);
     - the first call uses proxies with `judge = false`, and every re-orientation uses `judge = true`;
     - any `reverse_flow` in a pass re-orients;
     - at the limit, one last judged run, whose issues are returned, or `not_converged`;
     - remove the stage-3 Transfer `reverse_flow` text and the helpers left unused.
   - **ACs:**
     - RC-V16 is `ok` with the 67.6 values and no warning;
     - RC-V17 gives exactly the two 67.6 errors;
     - the water tests listed in 67.4.6 pass unedited;
     - the v1/v2 goldens are byte-identical;
     - `ordinary_systems_need_no_re_orientation` passes;
     - new water test: a source stream whose proxy flow is negative but whose real flow is positive solves `ok`. A suggested construction is `direction.rs`'s `near_balanced`, with X replaced by a boiler B2 drawn Ja → B2 → Jb, whose supply temperature equals the water at Jb. The test asserts the proxy sign (q3/20 < q2/20). If the construction does not give a positive real flow, the developer builds another one with the same property and says so in the handoff;
     - order independence of RC-V16 and RC-V17 (criterion 7).
2. **The one `reverse_flow` text (L50, 67.10.3).**
   - **Files:** `orient.rs`.
   - **ACs:**
     - RC-V17 matches its message exactly;
     - the water exact-structure test of criterion 6 passes;
     - the existing water reverse-flow tests pass unedited.
3. **Roles (L52; audit A3, A4).**
   - **Files:** `graph.rs` (`is_pass_through()`, `sets_outlet_state()`, with doc comments stating the role), `flow.rs` (`lead_in` walks on `is_pass_through()`), `solve.rs` (`iterate` picks lead-in loads by `sets_outlet_state()`, with no `AirflowMode` match outside `required_flow`), `system.rs` (`map_air_flow_issues` rule 1 keys on `is_pass_through()`) and `orient.rs` (no `is_transfer()`).
   - **`is_transfer()`** may stay for wording and fields only.
   - **ACs:**
     - every RC-V9…RC-V15 result is unchanged;
     - the developer's source-text test in `series_rooms.rs` (`the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium`, the developer's own file) asserts the two new role methods exist and that `orient.rs`, `flow.rs` and the `iterate` function of `solve.rs` do not call `is_transfer()`.
4. **The setpoint warning on every room (L51, 67.2.6, 67.10.4).**
   - **Files:** `system.rs` (`build_solution`).
   - **ACs:**
     - RC-V18 at 220 gives exactly the 67.6 warning, with `related_ids` [R1];
     - RC-V18 at 215 gives none;
     - RC-V1, RC-V8, RC-V10, RC-V13, RC-V15 and RC-V16 give no warning;
     - every existing warning test is unchanged.
5. **The result-contract wording (ruling 1 on PR #83).**
   - **Files:** `schema/calculation-result.v3.schema.json` (`roomResult.description`) and `docs/SCHEMA.md` §8.
   - **Exact text:**
     - the description becomes: `Result for a room. cfm is at the supply temperature and is the flow of the room's duct stream. return_temp_f is the room's actual outlet air temperature in every mode: the setpoint for a calculated room that sets its stream's flow; for a calculated room that follows another flow-setting room in its stream, its actual return, which can miss the setpoint because series flows match only within 0.5 CFM (a miss of more than 0.5 F gives room_setpoint_missed); and the resulting room temperature in user and transfer modes.`
     - In SCHEMA.md, the room result row reads `` `return_temp_f` (the room's actual outlet air temperature in every mode; the resulting room temperature in User airflow and Transfer modes) ``.
     - The Calculated row's "Return air" cell in the airflow-mode table reads `the setpoint when the room sets its stream's flow; when it follows another flow-setting room (flows matched within 0.5 CFM), its actual return, which may miss the setpoint (warning above 0.5 F)`.
     - The v2 `reverse_flow` row (about line 365) becomes `The real flows need flow to run backwards through a component whose stream has nothing that fixes its flow (a boiler, chiller, coil air outlet or Transfer room); judged on real flows only`.
     - The rooms subsection gains the 67.10.3 template with the RC-V17 example and the Calculated-follower warning with the RC-V18 example.
6. **The owner guide prose (ruling 5).** In `docs/tasks/t_b2c32b98/OWNER_GUIDE.md`:
   - say the blanket approval covers T15;
   - say that only the follower's message quotes the matching CFM;
   - say that the closed form removes iteration on the lead-in, not on upstream mixing;
   - list the parity test and the README in the scope note;
   - add a short RC-V17 walkthrough (what the reverse-flow error means and what to change).
7. **Test hardening (ruling 6).**
   - the three heating rows of the 67.2.6 advice get a test each;
   - the permutation test compares the whole solution: every room, duct, duct junction and coil air field, plus the warnings;
   - add RC-V16, RC-V17 and RC-V18 to the permutation test.
8. **Fixtures and contract tests.**
   - **New fixtures:** `schema/examples/v3/valid/rc-v16-transfer-branch-forward.json` and `schema/examples/v3/engine-invalid/rc-v17-room-pulls-air-backwards.json`, in the split-return layout of 67.6. They use the chiller and coil C1 of `rc-n.json`, with the ducts named exactly as 67.6.
   - **Contract tests:** one new arm in `contract_v3.rs` `the_engine_invalid_fixtures_report_the_documented_issues`, plus the SCHEMA fixture list.
   - **Granted on PR #83 (ruling 2), now in 67.4.6:** the `contract.rs` serialized-strings edit and the `contract_v3.rs` `VALUE_INVALID` edit, the UI parity test with `AIRFLOW_MODES`, and the README section (ruling 3).
9. **AC4 wording (ruling 4).** The AC4 bullet now splits the schema refusal from the engine refusal (64, V2.1-T15 criterion 4). The developer's behaviour is already correct, so there is no code change. The tester checks `room-airflow-cfm-zero.json` → HTTP 200 `invalid_parameter`, and the three others → HTTP 422 `schema_violation`.
10. **Existing tests.** No existing test is edited beyond 67.4.6. The developer's own `series_rooms.rs` is free to change; the round-0 test of the withdrawn Transfer text is replaced by item 2's tests. If any other existing test fails, the developer flags it on the card instead of editing it.
11. **Merge and CI.**
    - If `origin/main` has moved, merge it with a normal merge commit.
    - `cargo fmt --check`, `clippy -D warnings`, `cargo test --workspace` and the UI checks pass.
    - `ci` and `portability (windows)` are green on the exact head.
    - The tester follows criterion 9, including the round-1 additions.

#### 67.10.10 The general orientation proxy (Q-V2.1-14 (b); V2.1-T17)

**Owner, 2026-12-08** ("recommendations approved for Q14 and 15"). Q-V2.1-14 → (b): every orientation proxy becomes the load's own flow rule at its seed temperature. This is one general rule instead of a proxy formula per kind (R19.4), and the proxy-zero rule stays. The owner accepts that this changes part of the 2026-12-03 water outcome (15.2): example R solves as in v1, and R0 stays `zero_flow`.

**The rule (L53).**
- A load's **proxy** is its **seed flow**: the flow the iteration's seed step gives it (67.2.2 step 2). That is its own flow rule (`required_flow`, or the lead-in rule of 67.2.8 for a governor with a lead-in) at its seed temperature. For a water coil it is `Q / |h(T_seed) − h(T_seed ∓ dT)|`, v1's first-pass flow. For a Calculated room it is `Q / (cp·|T_set − T_seed|)`, and for a User airflow room `airflow_cfm × ρ_a(T_seed) × 60`.
- **One function computes the seed flow.** The seed step of `iterate` and stage 3 both call it. No flow rule exists twice (R19.1).
- **Only the loads the seed step evaluates get a proxy:** every load that is not a deferred follower. Sources, pass-through elements, deferred followers and junctions have none (0), just as a Transfer room has none today.
- **The rest of stage 3 is unchanged:**
  - a coil stream's fixed flow is still its governor's proxy (the first load in its flow sense);
  - rank deficiency gives `flow_undetermined`, and inconsistency gives `flow_conflict`;
  - |f| ≤ ε gives `zero_flow` on every unknown stream (the owner's zero rule, kept);
  - open streams take their direction from their sign, and sensed streams enter stage 4 in their drawn sense (67.10.2);
  - ε stays `ZERO_FLOW_FACTOR × max(1, largest proxy)`. The proxies are now real flows in lb/hr, on the same scale as a re-orientation run.
- **The per-kind formulas go:** `ROOM_PROXY_DT_F`, `USER_AIRFLOW_PROXY` and the per-kind match in `proxy_flows`. A future load gets its proxy by having a flow rule. For example, V2.1-T7's rated coil gets whatever its seed step computes, and T7 adds no proxy formula.

**The stage-3 seed temperature (L54).** Stage 3 runs before the open streams have a direction. Its seed walk is therefore the iteration's (`solve::seed_temperature`), with one difference in how links are walked:
- **the iteration's walk:** the source the fewest links back from the load's inlet, with ties going to the source whose id sorts first, byte-wise. When the load has a lead-in, the walk starts from the first element of the lead-in. The lead-in lies within the governor's stream, whose sense is fixed, so it is the same lead-in `flow::lead_in` finds;
- **the difference:** a link of a stream that has a component is walked only against that stream's sense, and a link of an open stream is walked in both directions;
- **if no source is found that way,** the walk is repeated over every link in both directions. Stage 2 guarantees a source in every connected part.

When no open stream lies on the walk, this is exactly the iteration's seed: the same source and the same temperature, so the proxy is bit for bit the flow of stage 4's first pass. The two seeds can differ only where sources of different supply temperatures are joined through an open stream. Then the proxy is a guess at another temperature, which is all a proxy is: stage 4 seeds again on the directed graph and re-orients on real flows, as before. In example R, C3's nearest source is reached through the open pipe X. There is one boiler, so the temperature is the same either way.

**When a load's rule fails at its stage-3 seed (L55).** A load's rule can refuse its seed temperature. A water coil can give `temperature_out_of_range`. A Calculated room can give `setpoint_wrong_side` or `room_dt_too_small`, including the lead-in forms. Then:
1. if the junction balance is rank deficient, stage 3 returns its `flow_undetermined` issues. These do not depend on any flow value, so they are the issues it returns today;
2. otherwise stage 3 returns the rule errors exactly as the seed step reports them (the same issues, in component-id order) and stops.

These are the issues today's seed step reports one stage later, at the same temperature, whenever the seeds agree. Two things differ:
- **Precedence.** A drawing whose stage 3 also had a `flow_conflict` or a `zero_flow` now shows the rule error first. The other issue shows on the next Calculate.
- **Undetermined drawings.** A rank-deficient drawing whose stage 3 also had value-based issues now returns only its `flow_undetermined` issues.

A dual-duct mixing box (two coil outlets into one junction feeding a room) is rank deficient, so it keeps today's `flow_undetermined` (audit A17).

**What changes, and what does not:**

| Case | Before (main, and T15) | With T17 |
|---|---|---|
| **R** (15.2): B1 at 180 F; C1 60,000/20, C2 40,000/20, C3 80,000/40 | `zero_flow` on X (proxies 2000 = 2000) | `ok`. The seed flows at 180 F are v1's first-pass flows and do not cancel. X runs Ja → Jb at 4.640771319312989 lb/hr, as in v1, with no re-orientation (15.2: the same directed graph as v1, 1e-12) |
| **R0**: C3 40,000/20 | `zero_flow` on X | Unchanged: both coils are seeded at 180 F, so their seed flows cancel exactly |
| **R-B2**: R with X replaced by a boiler B2 at 180 F (`Ja → B2.in`, `B2.out → Jb`) | `zero_flow` on B2's two pipes | `ok`. B2 carries X's flow, because B2 delivers 180 F water at Jb just as X carries Ja's 180 F water |
| R0 with B2 | `zero_flow` on B2's two pipes | Unchanged |
| **RC-V20** | `zero_flow` on D6, D7 | `ok`, with one warning on R3 (67.6) |
| RC-V1…RC-V18 | — | Identical. Every stream has a component, so the stage-3 orientation does not depend on the proxy values. No proxy is zero, and every seed the seed step accepts is accepted here |
| RC-V19 | `reverse_flow` on D4, D5 | Unchanged (V2.1-T16's case; T16 was dropped, so RC-V19 stays a known limitation until V2.1-T18, 67.10.12). The seed proxy, like pass 1, shows R3 backwards. A sensed stream is not judged at stage 3, and pass 1 judges it |
| Water drawings that solve today | — | Identical when every open stream has the same sign under both proxies, which includes every drawing with no open stream. Where an open stream's sign differs, the number of re-orientations changes, and the results agree to the iteration's tolerance (15.2) |

**Golden files (L3): no golden file is affected, so nothing is re-recorded.** The architect checked all 46 fixtures (`engine/tests/golden/**`, on main 43ab3b6) with a stream probe:
- **The 18 fixtures that solve** have no open stream: `valid/*` (6), `v2/valid/*` (8), `v2/connectors/valid/ac5-layouts.json`, and the three that the engine calculates although the JSON Schema refuses them (`v2/invalid/bad-color.json`, `v2/invalid/route-one-point.json`, `v2/connectors/geometry-invalid/default-anchor-with-layout.json`). Their stage-3 orientation is fixed by the component ports. Each source stream carries the sum of its loads, which is positive and never zero, and every seed flow succeeds, because they solve today with the same seed. The directed graph is unchanged, and so is stage 4, byte for byte.
- **`v2/connectors/valid/all-layouts.json`** stops at stage 1 (`pipe_open_end`).
- **The other 21 `invalid`, `v2/invalid` and `v2/connectors/*invalid` fixtures** stop before stage 3 (`schema_violation`, `invalid_parameter`, `port_unconnected` / `port_multiple_pipes`).
- **The engine-invalid fixtures** `junction-dead-end`, `junction-only-receives`, `no-source`, `open-end` and `two-out-ports` stop at stage 1 or 2. `parallel-sources-header` gives `flow_undetermined`, a rank result that does not depend on the proxies, and its coil's seed flow succeeds (C1 at 180 F).

A golden failure on the T17 card is therefore a defect, never a re-record. The developer stops and flags it, and the architect takes it to the owner.

**Existing tests that change (exact list).** The architect grepped `engine/tests` and `api/tests` on main 43ab3b6 and on the PR #83 head 90b1ee4 (T15 round 1).
- **No existing test pins the 2026-12-03 outcome** for R or for the B2 variant. No test uses C3 = 80,000 at dT 40, and none asserts `zero_flow` where the seeded flows differ. So the owner's reversal changes no assertion.
- **The `zero_flow` tests all use the R0 class:** equal loads and dTs fed from one boiler. They are `orient.rs` `zero_flow_on_a_balanced_free_pipe`, `direction.rs` `a_cross_connection_with_equal_coil_flows_carries_no_flow` and `api/tests/direction_live_binary_tester.rs` `balanced_cross_connection_reports_zero_flow_on_x_only`. They pass unedited.
- **`direction.rs` `a_free_reversal_does_not_leak_next_to_an_unrelated_zero_flow`** (`two_loops`) passes unedited. X_2's C3 is chosen so that the seeded flows are equal, so it still gives exactly `zero_flow` on X_2. That zero now comes from stage 3, and loop 1 (C3 79,950 at 40 F) no longer needs a re-orientation. The test's purpose, no leaked `reverse_flow`, holds by construction since 67.10.2.
- **`direction.rs` `a_near_balanced_cross_connection_is_re_oriented_in_stage_4`** passes unedited. C2 and C3 are both seeded at 180 F, so the seed flows still say Jb → Ja, and stage 4 still re-orients (1–2).
- **`direction.rs` `ordinary_systems_need_no_re_orientation`** passes unedited. None of its drawings has an open stream whose sign could change: the converging layouts' `PM` carries the sum of the coil flows.
- **`series_rooms.rs` (T15) `a_water_source_stream_with_a_negative_proxy_and_a_positive_real_flow_solves`** passes unedited. C3's seed is now B2's 160 F, so its proxy and pass 1 are both positive.
- **Comment-only edits, granted.** No assertion, input or name changes except as stated:
  1. `engine/tests/direction.rs`: the doc comment of `near_balanced` ("the `Q / dT` proxy flows …") and its inline comment `// Proxy: q3 / 20 < q2 / 20 (Jb to Ja). …` may describe the seed flows: both coils at 180 F, q3 / r180 < q2 / r180;
  2. `engine/tests/direction.rs`: the doc comments of `two_loops` and `a_free_reversal_does_not_leak_next_to_an_unrelated_zero_flow` may say that the zero now comes from stage 3;
  3. `engine/tests/series_rooms.rs`: in `the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium`, the comment "(`orient.rs` keeps its per-kind proxy constants: 67.10.5 A6, …)" may be removed;
  4. `engine/tests/series_rooms.rs`: the comment of `a_water_source_stream_with_a_negative_proxy_and_a_positive_real_flow_solves` may say "negative under the former `Q / 20 F` proxy". The test may be renamed. Its assertions stay.
- **Any other failing test is a defect in the card.** The developer flags it on the card and does not edit the test.

**RC-V20 under T17** (`series_rooms_ref.out.txt`, "RC-V20 under V2.1-T17"):
- **Proxies:** the seed proxies are R1 4994.194831, R2 1664.731610 and R3 +3329.463221.
- **Result:** `ok`.
  - R1 (= C1): 4994.194831.
  - R2: 2497.097416 (supply 65 F, cfm 550.5079457, return at its 85 F setpoint).
  - R3: 2497.097416 forward, cfm 550.5079457, return 66.66666667 (miss 1.333).
  - DJ1 mix = C1 entering air: 75.83333333.
  - C1: load 25,000, cfm 1123.749557.
- **One warning:** `room_setpoint_missed` on R3, field `parameters.airflow_mode`, `related_ids` []:

`Room R3: in Transfer mode it takes 550.5 CFM from its duct stream and reaches 66.7 F, not its 68.0 F setpoint. To reach the setpoint, lower the airflow of its duct stream or raise the supply air temperature.`

**The owner-guide row (V2.1-T17 edits this row of `docs/OWNER_GUIDE.md` only).** It replaces the row that begins `| A cross pipe between two branches whose coils' load/dT balance exactly` with this exact line:

```text
| A cross pipe between two branches whose coils need exactly the same flow at their supply temperature (for example two coils of 40000 BTU/hr at dT 20 on one boiler) | `zero_flow` on the cross pipe. A real design does not balance that exactly, so the engine treats it as an input mistake rather than solving for a tiny flow. Change a load or a dT. Loads that only look balanced, such as 40000 BTU/hr at dT 20 against 80000 at dT 40, solve: the engine compares the flows the coils need at their supply temperature. |
```

#### 67.10.11 V2.1-T16: a sensed stream's direction judged at convergence (Q-V2.1-15)

**Dropped (owner, 2026-12-08, Q-V2.1-16 → C).** The spike failed G1, and nothing below is built. The section is kept for the record and for V2.1-T18, which reuses gates G2–G8. The findings and the follow-up are in 67.10.12.

**Owner, 2026-12-08:** V2.1-T16 is approved (Q-V2.1-15). It goes in the engine lane after T15 and before T7, behind V2.1-T17 (L56). It is owner approval before merge, covered by the blanket approval.

**The rule (L57).**
- **Stage 3's first run is unchanged** (T17's proxies, `judge = false`).
- **Follow mode.** In stage 4, a pass that needs any stream to run against its current orientation re-runs stage 3 on that pass's load flows in a new **follow** mode:
  - open streams *and sensed streams* take the direction of their real flow;
  - the zero rule (|f| ≤ ε → `zero_flow`) is unchanged.

  The iteration continues warm-started on the new orientation, as it does today for open streams.
- **Reversed streams.** A sensed stream oriented against its drawn sense is **reversed**. The directed builder swaps the `in` and `out` ports of each of its components and directs its links accordingly. Nothing else changes: a source still fixes the temperature leaving it, and a pass-through element still adds its heat to what passes through it. Reversal is a property of the roles, so no component needs reversal code (R19.4). A load's stream is never reversed, because a flow rule gives a positive flow by definition.
- **The verdict at convergence.**
  - With no sensed stream reversed, the result stands: `ok`, or the converged errors and warnings, as today.
  - With sensed streams reversed, the result is `reverse_flow` on each link of each reversed stream, with the 67.10.3 text on the converged real flows: {−f} is the converged flow through the stream, and {out} and {in} are the converged flows at J, the junction at its upstream end in the drawn sense. It is an error, so no numbers are returned.
- **Fallback: no steady state with a stream reversed.**
  - The stage-4 loop keeps the judged stage-3 run (`judge = true`) of the **first** pass that showed a sensed stream backwards. That run is exactly T15's verdict for the drawing.
  - If the iteration then fails (any error, `not_converged` or the re-orientation limit) while some sensed stream is reversed, the result is that kept run. RC-V17 is the case: with R3 reversed, R2 could never reach 85 F, so the result is RC-V17's two messages, byte for byte.
  - If it fails with no sensed stream reversed, its issues are returned as today.
- **One shared stage-4 loop (audit A10).** The loop lives once, in `orient.rs` or a new `stage4.rs`, and takes each medium's directed builder as a parameter. `lib.rs::calculate_traced` and `system.rs::solve_network` call it and hold no re-orientation or reversal decision of their own. `MAX_REORIENTATIONS` is defined once. It stays 2 unless the spike shows that a gate case needs more (at most 4, recorded in `SPIKE.md`). RC-V19 needs exactly 2: forward, then reversed, then forward again.
- **Stage 2 is unchanged** (67.10.2).

**How the cases run (to be confirmed by the spike):**
- **RC-V19.** Pass 1 at the seed shows R3 at −1664.73, so R3 is reversed. With R3 reversed, R2's supply is R1's 65 F return, so R2 needs 6658.9 > R1, and R3 flips forward again. Warm-started from there, the iteration converges forward at R3 +1248.55 → `ok`.
- **RC-V17.** Pass 2 shows R3 at −1248.55, so R3 is reversed. With R3 reversed, R2's supply warms towards 85 F. Steady state would need cp·m_R1·20 − 1000 = 30,000, which does not hold, so the iteration fails. The fallback gives T15's two messages.
- **The injection loop** (`a_source_stream_forced_backwards_is_reverse_flow`). B1 reversed is a steady state (B1 delivers 180 F at its `in` port; J1 is near 155 F and J2 near 165 F). The result is `reverse_flow` on P1 and P4 with the converged flows (need about 2,000 lb/hr).
- **The water analogue of RC-V19** (`near_balanced` with X replaced by a boiler B2 at 180 F). The seed flows put B2 backwards. With B2 reversed, C3's inlet is C2's 160 F outlet, so C3 needs more than C2, and B2 flips forward. It converges forward → `ok`.

**The spike, first (L58).** Before building anything to merge, the developer implements the follow mode, the reversed builders, the verdict and the fallback as a spike on the card's branch, then runs this gate:

| Gate | Case | Must give |
|---|---|---|
| G1 | RC-V19 | `ok` with the 67.6 values (1e-6) and no warning |
| G2 | RC-V16 | `ok`, the 67.6 values unchanged |
| G3 | RC-V17 | exactly the two 67.6 messages, byte for byte (the fallback) |
| G4 | the water analogue (`near_balanced` with B2 at 180 F) | `ok`, with B2's pipes `a_to_b` and a positive flow |
| G5 | the injection loop | `reverse_flow` on P1 and P4, related [B1], quoting the **converged reversed** state (out − in = need within 0.002) |
| G6 | `near_balanced`, and the corpus and fixtures of `ordinary_systems_need_no_re_orientation` | 1–2 re-orientations for `near_balanced`, 0 for the others |
| G7 | RC-V20 and every other `series_rooms.rs` and `proxy_rule.rs` case | unchanged |
| G8 | the golden test | byte-identical |

**Where the result goes.** The developer records, for each gate case:
- the orientation sequence (which open and sensed streams were reversed in each attempt);
- the passes in each attempt;
- the verdict and the key numbers.

Together with the chosen limit, this goes in `docs/tasks/<card>/SPIKE.md`, committed as the branch's first commit. A summary is posted as a card comment.

**If every gate holds,** the developer builds the card on the same branch (64, V2.1-T16). The reviewer and the architect check `SPIKE.md` against the final head when they assess the card.

**If the spike fails** (any gate fails):
- the developer pushes `SPIKE.md` only, with no engine change, and blocks the card with kind `needs_input`, naming the failing gates and what was seen;
- nothing of T16 merges;
- the architect takes the options to the owner, with a recommendation. The default is to drop T16 for Phase 1: RC-V19 stays a documented limitation (67.10.6), V2.1-T13's guide lists it, the RC-V19 item of T7's criterion 8 is skipped, and T7 depends on T17 only. The other option is a different mechanism, chosen with the spike's measurements in hand;
- the loop unification (A10) is not done on its own, because it is cheap only alongside the reversal work.

**Outcome (2026-12-08):** the spike failed G1. The architect took options A, B and C to the owner, and the owner chose C (Q-V2.1-16; 67.10.12).

**Existing tests.** None is expected to change. The reversed-source tests check codes, ids, `related_ids`, the word "backwards", the 67.10.3 sentence frame and a 1,000–3,000 lb/hr range with out − in = need, and the converged numbers of the injection loop satisfy all of these. RC-V17 keeps T15's numbers through the fallback. The golden fixtures need no re-orientation. Any existing test that fails is a defect, which the developer flags on the card without editing the test. The goldens are never re-recorded.

#### 67.10.12 Q-V2.1-16: V2.1-T16 dropped after its spike; follow-up V2.1-T18 after T7

**Owner, 2026-12-08 (Q-V2.1-16 → C, "I agree with C too").** The 67.10.11 design of V2.1-T16 is dropped, and nothing of it merges. The engine lane goes on to V2.1-T7 now, which needs only T15 and T17. RC-V19 stays a known limitation (67.10.6), and V2.1-T13's guide lists it. A redesign follows after T7 as **V2.1-T18**, which is a placeholder below and not yet a card. The decisions are L59–L63 (67.10.1).

**What the spike showed** (card t_cb2685ee, `docs/tasks/t_cb2685ee/SPIKE.md` on branch `feat/v2-1-t16-direction-at-convergence`, 7f05e98; assessment on card t_caef2464):
- **G1 (RC-V19) fails with the 67.10.11 mechanism. G2–G8 hold.** With R3 reversed, the iteration has no steady state and runs away (R1 19,976.78, R2 26,635.71 lb/hr). The forward attempt then starts outside the interval where R3 stays forward (R2 in (4,994, 8,740)), and its first step gives R2 3,738.34 < R1. Raising the limit to 8 only cycles.
- **Option B, the developer's damped warm start** (after a re-orientation, each load flow moves halfway: `next = m + 0.5 (v − m)`, in `solve.rs::iterate`). All eight gates hold at limit 2, 554 tests pass, and the goldens are byte-identical. The branch `spike/t16-option-b-damped-warm-start` (6dca6b1) keeps the working spike for reference and is not for merge. B is **not adopted**, for the reason below.
- **The sweep.** The architect ran 576 variations of the RC-V19 layout with B, the plan as written (A) and other damping factors (definition and classes below). B solves 37 of the 171 drawings that have a valid forward state and that the seed pass shows backwards, and A solves 5. In 133 of B's 134 misses, the reversed attempt fails on a room check (`setpoint_wrong_side` or `room_dt_too_small`) at a transient state. The 67.10.11 fallback reads that failure as "no steady state reversed" and returns the seed-pass verdict, which is the judgement on a guess that R19.5 forbids. In the last miss, the reversed attempt converges, so that drawing has two steady states. **The defect is the plan's fallback rule, not the damping.** B fixes the gate case, not the class. Every variant gives `reverse_flow` on all 217 drawings that really run backwards, so no variant gives a false `ok`.
- **B's damping factor** was chosen from one case, but the sweep is insensitive to it: 0.5 or 0.75 at limit 2 and 0.5 at limit 4 give identical classes, while 0.25 at limit 4 hits the 50-pass cap 34 times. B's slowest warm attempt takes 35 of 50 passes, so the margin to the cap is thin. A re-oriented system takes about 25–35 passes instead of a few. First attempts are untouched, so the goldens and `near_balanced` stay bit-identical. The water analogue (G4) differs by at most 6.05e-8 relative, within the convergence tolerance.

**The sweep (the gate for V2.1-T18).** The layout, the C1 coil, the 55 F coil setpoint and the duct names are RC-V19's (67.6, parallel-then-return). The grid is:
- R1 Calculated cooling, Q1 ∈ {6,000, 12,000, 20,000} BTU/hr at T1 ∈ {60, 65, 70} F;
- R2 Calculated cooling, Q2 ∈ {4,000, 8,000, 16,000, 30,000} at T2 ∈ {65, 70, 75, 80} F;
- R3 Transfer cooling, Q3 ∈ {200, 1,000, 2,000, 5,000} at 62 F.

That gives 3 × 3 × 4 × 4 × 4 = 576 drawings, and RC-V19 is one of them (12,000 @ 65, 16,000 @ 75, 2,000). The ground truth is closed form, with cp_a = 0.240278972 (RC-P):
- m_R1 = Q1 / (cp_a (T1 − 55));
- m_R2 = (Q1 + Q2 + Q3) / (cp_a (T2 − 55)), because R2 returns at its setpoint and takes every room's heat;
- m_R3 = m_R2 − m_R1;
- R2's supply is T2 − Q2 / (cp_a m_R2), and R3's return is 55 + Q3 / (cp_a m_R3).

A drawing has a **valid forward state** if m_R3 > 1 lb/hr, R2's supply is at least 0.2 F below T2, and R3's return is below 120 F. The margins keep every class off the engine's boundaries, such as the 0.1 F room rule. For RC-V19 this gives 4,994.194831, 6,242.743539 and 1,248.548708, the 67.6 values.

| Class | Closed form | Count | Main (T15 + T17) | Option B (measured) | V2.1-T18 must give |
|---|---|---|---|---|---|
| S1 backwards | m_R3 ≤ 0 | 217 | `reverse_flow` on D4, D5 | the same | `reverse_flow` on D4 and D5, related [R3], with the 67.10.3 text on settled flows. Never `ok` |
| S2a forward, seed shows R3 backwards | valid forward state | 171 | `reverse_flow` (A: 5 `ok`, 7 `not_converged`, 159 `reverse_flow`) | 37 `ok`, 134 `reverse_flow` | `ok` with the closed-form flows (1e-6). One of these has a second, reversed steady state (Q1 6,000 @ 60, Q2 16,000 @ 70, Q3 2,000), and its answer follows the two-steady-state rule below |
| S2b forward, first attempt oscillates | valid forward state, no re-orientation | 40 | `not_converged` | the same | see "The oscillation side finding" below |
| S2c forward, first attempt hits a room error | valid forward state, no re-orientation | 13 | `setpoint_wrong_side` 10, `room_dt_too_small` 3 | the same | `ok`, because these are transient room checks. If the spike shows that a check really fails at the forward state, it corrects this closed form and moves the case to S3, with the numbers in `SPIKE.md` |
| S2d forward, the proxies cancel | valid forward state | 28 | `zero_flow` | the same | `zero_flow`, unchanged (the owner's proxy-zero rule, L53) |
| S2e forward, solved today | valid forward state | 103 | `ok` | the same | unchanged, bit for bit |
| S3 forward, but a room check fails there | m_R3 > 0, but R2's supply within 0.2 F of T2 or R3's return ≥ 120 F | 4 | `reverse_flow` | the same | an error, never `ok`. The preferred answer is the room error of the forward state, and `SPIKE.md` records what is given |

The total is 576. The counts were measured on the spike branch 6dca6b1, whose first attempt equals main fd9e5c3. The probe, the instrumentation patch and the full output are in `docs/tasks/t_caef2464/sweep/`. The card t_caef2464 comment said 175 for S2a; that figure included the 4 S3 cases.

**The oscillation side finding (S2b).** On main, 40 of the 576 drawings oscillate on their undamped first attempt and give `not_converged`, although a valid forward state exists. Damping every pass by 0.5 solves all 40 (38 of them with R3's setpoint warning), and the other classes keep their outcome. But damping every pass changes the last digits of every result, and so the golden files (L3), which only the owner can allow. This is recorded for V2.1-T18 as a candidate for the same redesign. Its spike measures it, and the owner decides then, with a recommendation (L62). A relaxation that is triggered only by a detected oscillation, and that leaves every non-oscillating system bit-identical, is one candidate the spike can measure.

**V2.1-T18 (placeholder; not on the board). Superseded by 67.10.13 (owner, 2026-12-09: start), which writes it as V2.1-T18a and V2.1-T18b; the sketch below is kept for the record.** Directions and transient room checks judged on settled flows only.
- **Status.** A rough sketch, not a card. Maxwell starts it after V2.1-T7 merges. The architect then writes the full card as a plan amendment, with the files, the acceptance criteria and the measurements in hand. It is **owner approval before merge**, because it changes how both media handle reversed and transient states.
- **Goal (R19.5 for the whole class).** A sensed stream's direction, and every room check that depends on a pass's supply state (`setpoint_wrong_side`, `room_dt_too_small`, and a load's rule error at a transient supply), are decided only on a settled state. They are never decided on the seed, on the first pass, or on an attempt that failed on the way. The verdicts stay as in 67.10.3 and 67.10.11: a stream whose settled real flow runs against its sense is `reverse_flow`, and a real room error at the settled state is that room error.
- **What it must not repeat.** The 67.10.11 fallback treats "the reversed attempt failed" as proof, and so returns the seed verdict. Any fallback in T18 is checked against S2a, where a reversed attempt fails on a transient room check while a valid forward state exists.
- **Candidate mechanisms, which the spike measures and are not decisions:**
  - (a) Inside stage 4, a room check or rule error at a transient supply does not end the attempt. The load keeps its last valid flow, and the checks run once at convergence, like T15's follower check (67.2.3).
  - (b) After a failed or runaway reversed attempt, retry the forward orientation from a feasible start, such as the seed flows, before any verdict.
  - (c) The developer's bracketed unknown: solve each sensed stream's signed flow by bracketing the junction balance, with no re-orientation loop.

  Under-relaxation may be one ingredient, but its factor is not chosen from one case. B's 0.5 is recorded as measured, not adopted.
- **The two-steady-state rule.** When both a forward and a reversed steady state exist (the S2a case above), which one is the answer? The default proposal is that the drawn (forward) state wins, because reverse flow is an error only when the real flows force it. It goes to the owner with the T18 card.
- **Spike gate.** The whole sweep, with every class giving its "must give" column, plus G2–G8 of 67.10.11. G1 (RC-V19) is a sweep case. The gate runs on main after T7, with T7's tests and the goldens byte-identical. The full card also needs a coupled case (T7's loop with an Air side coil), because T18 runs after T7. The sweep becomes a permanent engine test that computes the closed form in the test, with no instrumentation. If any gate fails, the card blocks as in 67.10.11 and nothing merges.
- **Loop unification (audit A10)** goes with T18, because it is cheap only alongside the reversal work (67.10.11).
- **The source-text test (L63).** If T18 moves the stage-4 `orient` calls out of `lib.rs` and `system.rs`, its card lists one edit of T15's `series_rooms.rs` `the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium`. The `orient(&coil_flow, ` contains-assertion for `lib.rs`/`system.rs` moves to the shared-loop module. No other T15 assertion changes. A substring kept in a comment to satisfy the old assertion is not accepted, because a source-text test must pin code.
- **Files (expected):** `engine/src/orient.rs`, `solve.rs`, `lib.rs`, `system.rs`, a new `stage4.rs`, a new test file, the RC-V19 fixture, and the `docs/SCHEMA.md` fixture list. The full card decides the list.

**What changes now:** V2.1-T16 is dropped (64, 67.7). V2.1-T7 depends on T3, T6, T15 and T17, and the RC-V19 item of its criterion 8 is skipped. V2.1-T13 lists RC-V19 under Limitations and traces R19.5 to T15's tests. The audit rows A7 and A10 stay known limitations and move to V2.1-T18. No engine code, test or golden changes.

#### 67.10.13 V2.1-T18: directions and room checks judged on settled flows (design, gate, Q-V2.1-17, Q-V2.1-18)

> **Status: parked (owner, 2026-12-11).** The T18a spike failed its gate (63.5 item 12). This design is kept as input for the v2 Phase 2 engine design.

**Status.** Owner, 2026-12-09: start V2.1-T18 ("yes"). V2.1-T7 is merged (main fe17926), so the precondition of 67.10.12 holds. This section replaces the 67.10.12 placeholder. The work is two cards in 64: **V2.1-T18a** (the spike, a docs-only PR) and **V2.1-T18b** (the build, owner approval before merge). The decisions are L64–L71 (67.10.1). The questions Q-V2.1-17 and Q-V2.1-18 are below and in 67.8.

**Why two cards (L70).** The spike measures at least two direction mechanisms and an oscillation trigger on 576 drawings plus eleven gates. The build then adds one stage-4 loop for two media, five test groups, a fixture and guide edits. Together that is too much for one worker run. The split also puts the measurements in front of the owner before any build code is written. The T16 lesson applies: a gate of single cases passed a mechanism that failed its class.

**What the closed form adds** (re-derived by the architect for this card, cp_a = 0.240278972; the grid and formulas are those of 67.10.12):
- **The inputs alone split the grid:** 28 cancelling drawings (S2d), 217 backwards (S1), 4 S3 and 327 valid forward (S2a + S2b + S2c + S2e = 171 + 40 + 13 + 103). These match the counts measured in 67.10.12. So the permanent test needs no outcome list from a run, except S3's four issue lists.
- **The cancelling drawings** are exactly those with Q1 (T2 − 55) = Q2 (T1 − 55), an integer test. All 28 are valid forward.
- **All four S3 drawings fail on R3's return** (130, 155, 180 and 155 F), never on R2's 0.2 F supply margin.
- **A reversed steady state is degenerate in this layout.** With R3 reversed, DJ2 gets only R1's air, so R2's supply is T1 and m_C1 = m_R2 = Q2 / (cp_a (T2 − T1)). R1's own balance then reads Q1 + Q3 = cp_a m_C1 (T1 − 55), and R1's flow cancels out of it.
  - A reversed steady state therefore exists only when (Q1 + Q3)(T2 − 55) = (Q1 + Q2 + Q3)(T1 − 55). When it exists, every R1 flow above C1's is one, so its numbers are not unique.
  - Otherwise R1 runs away, as the T16 spike saw (R1 19,976.78 lb/hr).
  - Four valid forward drawings meet the identity, all with Q3 2,000: Q1 6,000 @ 60 with Q2 8,000 @ 65 or 16,000 @ 70, and Q1 6,000 @ 65 with Q2 4,000 @ 70 or 8,000 @ 75. The T16 spike converged reversed on one of them. Under L66 all four give the forward `ok`.
- **The crux of S2a.** In S2a the seeded first pass already needs R3 backwards. A forward attempt that restarts from the seed fails the same way. A mechanism passes S2a only if the drawn orientation can be carried through a pass whose balance shows a sensed stream backwards, or reached from a start that keeps every sensed stream forward. Candidate (b) of 67.10.12, with the seed as its start, cannot pass alone.

**The rules.** These are decided. The spike confirms they can be built, and the mechanism is its choice.
1. **Settled state (L64).** A pass is settled when no load's flow changes by more than `CONVERGENCE_TOLERANCE` (relative, as today) and no stream changed direction in it. Only a settled state gives an answer.
2. **Room checks on settled states (L64).**
   - Inside stage 4, a load whose own rule refuses the pass's supply keeps its last flow, and that flow counts as unchanged. This covers `setpoint_wrong_side`, `room_dt_too_small`, a supply out of range and every other error of the flow rule and the lead-in.
   - At a settled state these errors are reported, with the settled supply in their messages. They come before today's convergence checks: saturated coils (L16), then followers (67.2.3).
   - Reaching the pass limit without a settled state gives `not_converged`, as today.
   - Where today's first error already comes at a settled pass, it stays the same error with the same numbers. G8 and every existing test check this.
3. **The seed step is unchanged (L65).** Its rule errors are reported at stage 3 since T17 (L55), and they stay that way (audit A17, a known limitation with no task).
4. **The forward state wins (L66, Q-V2.1-17).** When a settled state is found with every sensed stream in its drawn sense, it is the answer, even if a reversed one exists.
5. **`reverse_flow` needs evidence (L67).** A sensed stream gets `reverse_flow` only in two cases:
   - (i) a settled state has it reversed, and no forward settled state was found;
   - (ii) the search ends with no settled state, and the last forward pass needed the stream backwards.

   A failed attempt alone is never the verdict: the search first tries the drawn orientation under rule 2 from every start it uses. The 67.10.3 text quotes the settled reversed flows in case (i), as G5 requires. In case (ii) it quotes the flows of the last forward pass that needed the reversal. For RC-V17 that is pass 2, so G3 keeps T15's numbers byte for byte.
6. **The oscillation (L68, Q-V2.1-18; stated here on the recommended answer).** A relaxation that only a detected oscillation turns on.
   - The trigger is a numeric symptom in the iteration's own history, for example a load's change that reverses sign in consecutive passes without shrinking enough. It is never a kind, a medium or a layout.
   - Until it triggers, every pass is bit-identical to today. No golden fixture and no system of an existing test triggers it, and the spike measures that.
   - The factor and the threshold are chosen on the whole sweep, not on one case. The class outcome must not change when the factor moves by ±0.25 (within (0, 1)).
7. **One loop (L69, audit A10).** A new `engine/src/stage4.rs` holds the stage-4 search: the attempts, the orientation changes, rules 4 and 5, and `MAX_REORIENTATIONS`.
   - `MAX_REORIENTATIONS` is defined there once. It is at most 4 unless `SPIKE.md` shows that a sweep case needs more.
   - The search takes each medium's directed builder as a parameter. `lib.rs::calculate_traced` and `system.rs::solve_network` call it, and they keep no re-orientation, reversal or verdict logic of their own.
   - The medium appears in `stage4.rs` only in the wording of the `not_converged` direction message (A12).
8. **Room for Phase 2 (67.10.8).** Rule 5 is the one place where a settled reversed state becomes `reverse_flow`. The planned "allow reverse flow" setting would turn it into a warning there and nowhere else. L66 holds with either setting.
9. **No tolerance changes.** `CONVERGENCE_TOLERANCE`, `MAX_ITERATIONS` (50) and the seed step stay as they are.

**Direction mechanisms (the spike's choice).** Candidate (a) of 67.10.12 is now rule 2. For the directions the spike measures at least two of these, and it may combine them:
- **(d) Per-pass follow.** A pass that needs a sensed stream backwards re-orients the stream for the next pass, using T16's follow mode and reversed builders (67.10.11). Under rule 2 a reversed transient no longer ends the attempt on a room check. The verdict comes only from rules 4 and 5.
- **(b) A feasible restart.** After a reversed attempt that runs away or does not settle, the drawn orientation is retried from a start whose first pass keeps every sensed stream forward, for example the reversed attempt's last load flows when they do. It never restarts from the seed alone.
- **(c) The bracketed unknown.** Allowed only if it also handles a drawing with two sensed streams. The spike then adds that drawing and records it, because a one-dimensional bracket per stream is not general (R19.4).

The spike picks the simplest mechanism that passes the whole gate and records why, with the tables of the rejected mechanisms. Under-relaxation inside a mechanism follows rule 6's rules for choosing a factor. B's 0.5 is not adopted (67.10.12).

**The gate (V2.1-T18a measures it; V2.1-T18b keeps it as tests).**

| Gate | Case | Must give |
|---|---|---|
| G-S | the 576-drawing sweep of 67.10.12, through `system::solve_air`, as the permanent test below | every row of the class table below |
| G2–G8 | as in 67.10.11 | as there; G3 through rule 5 (ii) and G5 through rule 5 (i) |
| G9 | RC-V19 end to end through `system::calculate`: the new fixture, whose C1 is an Air side coil in a chiller loop built like `rc-n.json`'s | `ok` with the 67.6 values (1e-6) and no warning. C1's load is 30,000 on both sides (1e-6), and the water mass and energy balances of `coupled.rs` hold |
| G10 | both media through the one loop: every test of `coupled.rs`, `direction.rs`, `orient.rs` and `acceptance.rs` | unchanged |
| G11 | margins | the most passes any sweep case uses in one attempt is at most 35 of 50 (Option B's worst); the sweep test runs in under 60 s in a debug build |

**The class table of the permanent sweep test** (L71). The test computes each row's condition from the drawing's inputs, in this order of precedence, and asserts the four counts so that the grid cannot drift:

| Row | Condition (computed in the test) | Count | Must give |
|---|---|---|---|
| 1 | proxies cancel: Q1 (T2 − 55) = Q2 (T1 − 55), in integers | 28 | the `zero_flow` issues that main gives today, unchanged (L53). The spike records them, and the test pins their objects, order and one message |
| 2 | backwards: (Q1 + Q2 + Q3)(T1 − 55) ≤ Q1 (T2 − 55), in integers (m_R3 ≤ 0) | 217 | `invalid` with exactly two `reverse_flow` errors, D4 then D5, no field, related [R3], in the 67.10.3 sentence frame. The quoted need is > 0, and out − in = need within 0.002. Never `ok` |
| 3 | S3: m_R3 > 0, but m_R3 ≤ 1 lb/hr, R2's supply above T2 − 0.2 F, or R3's return ≥ 120 F | 4 | `invalid`, never `ok`. The issues are pinned per case as recorded in `SPIKE.md`. The preferred answer is the room error of the settled forward state (rule 2); today's answer is `reverse_flow`. If the build still gives `reverse_flow`, `SPIKE.md` explains why with numbers |
| 4 | otherwise: valid forward (S2a, S2b, S2c, S2e) | 327 | `ok`. The R1, R2 (= C1) and R3 flows, R2's supply and R3's return match the closed form at 1e-6 relative. D4 and D5 are `a_to_b`. There is exactly one warning, `room_setpoint_missed` on R3, when the closed form gives \|R3's return − 62\| > 0.5 F + 1e-6 (312 drawings), and none when it is below 0.5 F − 1e-6 (12 drawings). Three drawings sit exactly on 0.5 F (R3's return 62.5 F), and their warning is not asserted: Q1 6,000 @ 65, Q2 4,000 @ 70, Q3 1,000; Q1 6,000 @ 65, Q2 8,000 @ 70, Q3 5,000; and Q1 12,000 @ 65, Q2 8,000 @ 70, Q3 2,000 |

- If the owner answers Q-V2.1-18 with (a), row 4 gets an exception list: the 40 S2b drawings, pinned to `not_converged` from `SPIKE.md`.
- With (c), the sweep is as above. V2.1-T18b then re-records the goldens once, with owner sign-off on the PR, and every re-recorded number stays within 1e-6 relative of the old golden.
- If the spike shows that one of the 13 S2c drawings really fails a room check at its forward state, the closed form above is wrong for it. `SPIKE.md` corrects it with numbers, and the test classifies it by the corrected condition (67.10.12).

**Questions for the owner (asked with this amendment):**
- **Q-V2.1-17: when a forward and a reversed steady state both exist, which is the answer?**
  - **(a) The drawn (forward) state wins. Recommended.** Reverse flow is an error only when the real flows force it. In the sweep, a reversed state exists only on a degenerate identity where R1's flow is undetermined, so the forward state is the only one with unique numbers.
  - (b) The reversed state wins. Not recommended: it refuses a valid drawing.
  - (c) The forward state wins, with a warning that a reversed state also exists. Not recommended: every calculation with a sensed stream would pay an extra reversed attempt to look for it, and the only reversed states seen are degenerate.
- **Q-V2.1-18: the 40 first-attempt oscillations (S2b).**
  - (a) Leave them as `not_converged`, a known limitation that the guide lists. The test pins the 40 drawings.
  - **(b) A relaxation that only a detected oscillation turns on. Recommended.** Every non-oscillating system stays bit-identical and no golden changes (L3 holds), and the spike can measure it on the whole class.
  - (c) Damp every pass. It solves them too, but it changes the last digits of every result, re-records every golden once, and slows every system: re-oriented systems took 25–35 passes under B instead of a few.
- **If the spike contradicts an answer,** V2.1-T18a blocks with the measurements, and the architect brings the options back. An example is a trigger that cannot leave every golden byte-identical.
- **Order of work.** V2.1-T18a may start on the recommended answers. V2.1-T18b starts only after the owner has answered both questions and T18a is accepted.

**The source-text test (L63).** V2.1-T18b moves the stage-4 `orient` calls out of `lib.rs` and `system.rs`. It makes the one edit of T15's `series_rooms.rs` test `the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium` that L63 allows: the `orient(&coil_flow, ` contains-assertion for `lib.rs` and `system.rs` moves to `stage4.rs`. No other T15 assertion changes, and a substring kept in a comment is not accepted.

**What changes with this amendment:** 62.1, 62.2, 62.4, 63.5 (amendment 10), the 64 legend and table, the new V2.1-T18a and V2.1-T18b cards, 65, 67.6 (RC-V19), 67.7, 67.8, 67.10.1 (L64–L71), the audit rows A7 and A10, the 67.10.12 placeholder (marked superseded) and this section. No engine code, test or golden changes.

---

# Part 7: v2 Phase 1.1, review amendments

Source: SPEC.md section "v2 Phase 1.1: review amendments" (R25–R31, acceptance criteria V2.1.1-1 to V2.1.1-12, constraints, out of scope, open questions), merged on main at f76e2a8. The SPEC notes on v2 Phase 2 (autosize, simulate and controls, PR #96) are context only. They get no task here (section 70.6).

The parts of this part:

| Section | Content |
|---|---|
| 68 | The picture and the build order |
| 69 | Decisions, each with a one-line reason |
| 70 | The design: placement and schema v4 (70.1), the one component base (70.2), geometric connections (70.3), signed loads in the engine (70.4), selection and copy (70.5), and what keeps v2 Phase 2 open (70.6) |
| 71 | Files, waves, the CI gate and the test strategy |
| 72 | Risks and open questions for the owner |
| 73 | Task cards V2.1.1-T1 to V2.1.1-T15 (T15 lands before T14) |
| 74 | Traceability |

Everything in Parts 1–6 still applies unless this part changes it. Units are IP.

**State of the engine lane.** V2.1-T18 is parked (owner, 2026-12-11, option A; see 63.5 item 12). The T18a spike failed its gate. T18a and T18b will not be built in v2 Phase 1 or 1.1. RC-V19 stays a known limitation and folds into the v2 Phase 2 engine design. The engine lane is therefore free, and R31 is not ordered around T18b.

## 68. The picture and the build order

Phase 1.1 is mostly UI and drawing-model work. One change reaches the engine and the saved file: R31 removes the heating/cooling mode and makes loads signed. R25's "unplaced" coil also needs the file to allow a coil without a position in one view. Both file changes go into **one new schema version, v4** (L72).

The owner can't test calculations until a coil connects on the air side, so the plan has two lanes that start together:

- **UI lane.** It starts with V2.1.1-T1:
  - new coils become Air side;
  - Direct load coils leave the Airside view;
  - the Airside palette gets a Coil button.

  This needs no format change, and it unblocks the owner's testing in the first wave. The UI lane then builds the one component base (R26), geometric connections (R30), the junction move (R27) and selection (R28). None of these needs v4.
- **Engine lane.** It runs R31 in the engine (T2, T3) and then the v4 format (T4). The engine accepts v4 before the UI saves v4.
- **After T4,** the UI moves to v4 (T6). The parts of R25/R26 that need an unplaced coil follow: the "Coils (n)" tab (T8) and the Type dropdown (T10). The derived duty display (T7) gains its own checkbox (T15). The guide and acceptance walk (T14) wait for both copy and paste (T13) and the checkbox.

```
UI lane:      T1 → T5 → T9 → T11 → T12
Engine lane:  T2 → T3 → T4
Later UI:     T6 → T7 → T8 → T10 → T13 → T14
                     └→ T15 ───────────↗
```

T6 waits for T4 and T5. See 71.2 for scheduling and file ownership.

At most two cards run at once, and the two cards of a wave share no file (71.2).

## 69. Decisions (one-line reasons)

| # | Decision | Reason |
|---|---|---|
| L72 | **One new system schema version, v4,** carries both file changes: R25's optional per-view placement and R31's modeless, signed loads. A matching `calculation-result.v4` is the v3 result schema with `version: 4` (70.1.1). | One migration step, one fixture set and one owner approval for the format. T1 removes the testing blocker without any format change, so the tab does not have to wait for a separate format. |
| L73 | **v4 placement.** A coil's water `position` is optional: absent means unplaced in the Water view. Its `airside` is optional for an Air side coil (absent means unplaced in the Airside view) and not allowed for a Direct load coil. Boilers, chillers and rooms keep a required `position`. | The absent field is the unplaced state, so the file needs no flag that could disagree with the data. |
| L74 | **A Direct load coil's saved Airside position is dropped** when a v3 drawing opens (R25.6). Switching it to Air side later puts it in the Airside "Coils (n)" tab. | R25.5 wants a Direct load → Air side coil unplaced. A kept position would bring it back placed, and the engine ignores positions, so results cannot change. |
| L75 | **"One component base" is UI code, not a file change.** A kind registry (`ui/src/model/kinds.ts`) gives each type: its label, id prefix, views, connectors per view, defaults, Inspector fields and engine role. The box, connectors, layouts, hit testing, selection, moving, nudging, colour and multi-edit are written once and read the registry. Rooms stay in the `rooms` array. | R26 is about the code having one copy. Moving rooms into `components` would be a format change that buys nothing for the engine. |
| L76 | **Connections are stored and derived.** The saved file keeps the pipe and duct end references (`a`, `b`), so the engine's input means the same as before. The UI derives them from geometry (70.3) after every edit and on load. | R30.5: the engine stays unchanged and older files keep their meaning. G3 already guarantees that every stored connected end lies on its connector. |
| L77 | **A type change always gives a new id** with the new type's prefix (next free number). Pipe and duct ends re-derive from geometry. | The id prefix names the type in results and issues (B, CH, C, R). Under that scheme a kept id would never be allowed (R26.4). |
| L78 | **"Matching connector" after a type change means a connector of the new type at the same grid point** (the R30 rule). The name, colour, position and connector layout are kept. | One connection rule everywhere (R30.1). There is no table of port renames to keep in step. |
| L79 | **An Air side coil's duty follows its setpoint and entering air:** setpoint below entering air cools, setpoint above heats. It is judged on the current entering air in every pass. | R31.1, with no stored state that could go stale between passes. |
| L80 | **Zero duty.** When the entering air equals the coil's leaving-air setpoint (within the engine's existing temperature tolerance), the coil is **off**. It demands zero water flow, the air leaves unchanged and the derived duty is "none". No new issue kind is added. Any water-side consequence of a zero-flow branch follows the existing rules. | This is the "coil off" state that v2 Phase 2 controls need (70.6). The spec asks the architect to define it. |
| L81 | **The nominal (rating) check no longer needs a direction.** An Air side coil's nominal entering water and entering air must differ. Which of the two is warmer no longer matters. | The rating gives the coil's UA, which is the same in both directions. The mode was the only reason the old check asked for a direction. |
| L82 | **Results keep today's numbers and signs.** The derived duty is shown by the UI (T7), computed from the inputs and the result temperatures. The result format gets no `duty` field. | Results for existing drawings must not change, and the result goldens stay byte-identical. |
| L83 | **Older requests keep their exact output.** For v1, v2 and v3 requests the engine converts the mode to a sign at parse (70.4.1). Every existing golden, fixture and contract test gives the same bytes. The only documented exceptions are drawings whose Air side coil mode contradicted its setpoint and entering air (70.4.4). T3 lists each one. | This is SPEC V2.1.1-9 and the R31.5 exception, and it is measured, not assumed. |
| L84 | **`mode_conflict` stays in the v1/v2/v3 result schemas** and is still emitted for those requests, derived from the duty instead of the mode, with the same field and text. **v4** emits it only for a Direct load coil, on `parameters.load_btu_hr`, worded without "mode". For an Air side coil the case is covered by `coil_water_temp_unusable`. The v4 result schema keeps the code in its enum. | The goldens hold, and R31.1 gives the Air side case its own error. Keeping the enum avoids churn for API users. |
| L85 | **A zero load** is an `invalid_parameter` error on `parameters.load_btu_hr` for a Direct load coil and for a room in Calculated mode. User airflow and Transfer rooms accept zero, and the air passes through unchanged. | R31.2 (a PM proposal, Q-V2.1.1-4). It uses an existing code, so the result enums don't change. |
| L86 | **Modeless defaults.** A new Air side coil gets today's cooling set (55 F leaving air; nominal 24000 BTU/hr, 4.8 GPM, 800 CFM, 44 F water, 78 F air; counter flow; r 2/3; n_w 0.85; n_a 0.8). A new room gets +12000 BTU/hr at 75 F. A new Direct load coil gets −10000 BTU/hr with a 20 F dT. | Each keeps today's behaviour for a new object. The owner's base system starts with a cooling coil. Confirm with Q-V2.1.1-2. |
| L87 | **Existing tests.** A Phase 1.1 card may edit an existing test only where it asserts a rule that Phase 1.1 replaces. The card lists the rule, and the PR lists each edited test with the requirement that replaced it. Any other existing test must pass unedited. | The old "unedited" rule can't hold when the spec replaces behaviour. The list keeps the edits reviewable. |
| L88 | **Box selection of a pipe or duct.** A window (left to right) selects a pipe or duct when every one of its segments is inside. A crossing (right to left) selects it when any segment touches the box. Selection is always of the whole pipe or duct. The window box is solid and the crossing box dashed, each with `data-box-kind="window"` or `"crossing"`. | The selectable object is the whole pipe (R28.1, R29.1). Confirm with Q-V2.1.1-1. |
| L89 | **The geometric pass runs over the whole document** (both media) after every committed edit, not only over the current view. | A type change or delete in one view can leave open ends in the other (R26.4). |
| L90 | **Stacked targets: the stored reference breaks the tie** (owner decision B, 2026-12-12). An end on a grid point with two or more matching targets keeps a stored reference that names one of them; otherwise it is open. The editor never writes a reference to resolve such a point, so a newly drawn end there is open. | R30.5: the old editor could stack two connectors on one point (G3 checks position, not uniqueness), and those drawings must keep their connections. A reference picked by the tool from list order would make the connection depend on component order, not on geometry. |
| L91 | **Cross-network references are re-targeted by geometry on load** (D1, confirmed by the owner 2026-12-12). G3 skips an end whose reference names an object of the other network, so such an end is derived from geometry like any other. | These references were never connections the engine could use. Only `duct-end-at-chiller` and `pipe-end-at-room` (engine-invalid fixtures) have one. |

## 70. Design

### 70.1 Placement in both views and schema v4

**70.1.1 The v4 request schema** (`schema/system-description.v4.schema.json`) is the v3 schema with these changes and no other:

- `version` is `const 4`.
- `$defs/mode` is removed. Every parameter object loses `mode`.
- Direct load `load_btu_hr` is a number with `not: {const: 0}`. Air side coil parameters keep every v3 field except `mode`.
- Room `load_btu_hr` is a number. Zero is schema-valid, and the engine refuses it in Calculated mode (L85). `dt_f` stays `exclusiveMinimum: 0`.
- Coil: `required: [id, type, parameters]`. `position` is optional. `airside` is optional and is allowed only when `parameters.coil_type` is `air_side` (`if/then`). `airside.required: [position]` is unchanged.
- Each description says what the absent field means, and states the sign convention: "positive = heat added to the fluid flowing through" (R31.3).

`calculation-result.v4.schema.json` is the v3 result schema with `version: const 4`. A v4 request's envelope says 4, following the existing pairing (`with_version`). The texts that mention mode change. The code enum is unchanged (L84).

**70.1.2 Migration v3 → v4.** It is done once in the engine (`drawing.rs`, on parse) and once in the UI (`migrate.ts`). Both follow one table:

| v3 | v4 |
|---|---|
| room `mode: cooling`, `load_btu_hr: Q` | `load_btu_hr: +Q` |
| room `mode: heating`, `load_btu_hr: Q` | `load_btu_hr: −Q` |
| Direct load coil, cooling, Q | `+Q` |
| Direct load coil, heating, Q | `−Q` |
| Air side coil `mode` | dropped |
| Direct load coil `airside` | dropped (L74) |
| everything else | unchanged |

v1 and v2 chain into it, through v1 → v2 → v3 → v4 in the UI and through the existing `from_v2` in the engine. `from_v2` no longer invents an Airside position. A v2 coil is Direct load, so it has none (L73).

**70.1.3 The lens** (`views.ts`) shows:

- in the Water view, every component with a `position`;
- in the Airside view, every room and every Air side coil with an `airside`.

Direct load coils never appear in the Airside view. They are not drawn dimmed, and no duct can end on them (R25.2). A v3 duct end saved on a Direct load coil loses that reference when the drawing loads, because the coil has no air connectors. The geometric pass (70.3) then derives the end like any other: connected when exactly one matching air connector or duct junction is on its point, open otherwise.

**70.1.4 The "Coils (n)" tab.** The side panel gets a fourth tab, after Inspector / JSON / Issues, with the label `Coils (n)` and the id `panel-coils`.

- **What it lists.** In the Water view: every coil without a `position`. In the Airside view: every Air side coil without an `airside`. The tab is always there. With n = 0 it shows "Every coil is placed in this view."
- **Selecting.** Selecting a row selects the coil, and the Inspector shows its fields, the same as in either view. Delete (the key or an Inspector button) deletes the coil everywhere.
- **Placing.** Dragging a row onto the canvas shows the placement ghost with R8 snapping (`placeTool`). The drop sets `position` or `airside.position`. That is one undo step, and n updates. Escape, or a drop outside the canvas, cancels.

**70.1.5 New coils.**

- A coil placed from the Water palette is Air side and gets a `position` but no `airside`.
- A coil placed from the Airside palette gets an `airside` but no `position`.

Until T8 lands, T1 keeps today's automatic copy so that the drawing stays v3-valid:

- a Water-placed coil gets `airside.position` = `position`;
- an Airside-placed coil gets `position` = `airside.position`.

T8 removes the copy.

**70.1.6 Coil type changes.**

- **Air side → Direct load** removes `airside`. Its ducts get open ends through the geometric pass.
- **Direct load → Air side** leaves `airside` absent, so the coil is in the Airside tab.

Each is one undo step.

### 70.2 One component base (R26)

`ui/src/model/kinds.ts` holds one entry per type: `boiler`, `chiller`, `coil`, `room`. Each entry has:

- `label` and `prefix`;
- `views` (which views it can be placed in: boiler and chiller Water; coil both; room Airside);
- `connectors(view)` (the connector set per view; a coil has a water set in Water and an air set in Airside, and only when Air side);
- `defaults()` (L86);
- `Fields` (its Inspector field group);
- `role` (the engine role, as a comment-level tag for the reviewer).

The shared code reads the registry and never tests a type literal. This covers `ComponentNode`, `ConnectorMarkers`, `ConnectorsGroup`, `connectors.ts`, `layout.ts`, `selection.ts`, the placement tool, `Inspector` (name, colour, Connectors, then `kind.Fields`) and `SameTypeView`.

**What the base gives rooms.** Rooms get the full R12 Connectors group (switch in/out, the arrangement, the sides) with the same pictures, defaults and undo. A coil's Water layout is `connectors`, and its Airside layout is `airside.connectors`. They are already independent in v3, and the base keeps them separate (R26.3).

**The test of "one copy"** is a source-text test (`ui/src/model/kinds.source.test.ts`). The files above contain none of the literals `'boiler'`, `'chiller'`, `'coil'` or `'room'` used as a type test, and only `kinds.ts` maps a type to connectors, layouts or fields. The reviewer confirms the same by reading the code (V2.1.1-5).

### 70.3 Geometric connections (R30)

**70.3.1 The rule.** `ui/src/model/connect.ts` exports `connectByGeometry(doc): doc`. It is pure and idempotent. For every pipe end it looks at the end's grid point:

- **One water connector of a component placed in the Water view, or one junction (`nodes`):** the end refers to it (`{id, port}` for a connector, `{id}` for a junction).
- **None:** the end has no reference, which makes it an open end. The existing open-end error shows.
- **More than one** (stacked connectors, or a connector and a junction, on one point): the end keeps its stored reference when that reference names one of them (L90). Otherwise it has no reference and is open.

The editor never writes a reference to settle such a point. An end that the pipe or duct tool draws onto a point with more than one matching target (as its first or its last point) is committed open, whatever the order of the components in the document. Like a click on a single connector, a click there finishes the draft. Clicking a single connector or a junction, and landing on a pipe (which makes a junction), are unchanged.

Ducts follow the same rule with air connectors (rooms and placed Air side coils) and duct junctions (`duct_nodes`). Only route **ends** count: a connector touching the middle of a route is not a connection (R30.4).

**70.3.2 Where it runs.** It runs:

- in the store's single commit path, after every edit op, over the whole document (L89);
- in `parseDrawing`, after the existing checks.

Undo and redo restore snapshots that were committed through the pass, so they need no extra call. The saved file keeps the derived `a`/`b`, and the engine reads them as before (L76).

**70.3.3 Moving.**

- **A component** moves alone, by drag or nudge. Its pipes and ducts stay where they are. An end left behind becomes open. A connector that lands on an end connects. This replaces the component end-follow re-routing of Phase 2 R4/R5 in `moveObjects`.
- **A junction** still carries its pipes and ducts, through the existing end-follow (R30.3).
- **A mixed selection** translates every selected object, including the whole route of each selected pipe or duct. An unselected pipe attached to a moved junction follows it, and one attached to a moved component stays.

One drag or one arrow press is one undo step.

**70.3.4 A layout or type change** never deletes a section. Pipes and ducts stay, and an end that is no longer on a connector becomes open. `layoutNotice` and the section-removal branch of `setConnectorLayout` go away, for every type (R26.2).

**70.3.5 Compatibility.** Every stored connected end of a loadable v1, v2 or v3 file already lies on its connector, because check G3 refuses anything else. G3 checks position, not uniqueness, so an older drawing can have two matching connectors on one point; the stored reference then breaks the tie (L90). Derivation therefore keeps every stored connection of a network. It can only add one where a stored open end lies exactly on a single matching connector or junction. The pre-T9 editor can produce that (draw to empty grid, finish with Esc, then place a component whose connector lands on that end). Such an end showed an open-end error before; it now loads connected, as R30.1 says. No saved connection is lost or changed. The owner confirms this reading of R30.5 at merge approval. G3 skips an end whose reference names an object of the other network (a duct on a chiller, a pipe on a room). Such an end is derived from geometry on load (L91). The same holds for a v3 duct end saved on a Direct load coil: the coil has no air connectors, so the reference is dropped on load and the end is derived from geometry. T9 asserts that derivation changes no reference in any fixture under `schema/examples/**` or `engine/tests/golden/**`, except the two cross-network ends of L91: `duct-end-at-chiller` (D1.a, `{CH1, out}` → `{C1, out}`) and `pipe-end-at-room` (P1.b, `{R1, in}` → `{J1}`).

### 70.4 Signed loads in the engine (R31)

**70.4.1 Internal model.** Rooms and Direct load coils carry a signed `load_btu_hr` (R31.3). `CoilMode` leaves the engine's working types (`graph.rs`, `net.rs`, `solve.rs`, `system.rs`, `thermal.rs`, `drycoil.rs`). A small helper, `Duty::of(load) -> Heating | Cooling | None`, and the Air side rule of L79 replace every mode test.

The legacy request types (the v1/v2 types in `model.rs` and the v3 types in `drawing.rs`) keep a private `LegacyMode` that exists only for serde, and convert to a sign at parse with the 70.1.2 table.

**70.4.2 The mode sites and what replaces them.** Today's sites (main at f266724):

| Site | Today | After |
|---|---|---|
| `solve.rs` water dT sign (≈238) | from mode | from the load's sign (Direct load) or from the duty (Air side) |
| `solve.rs` `heat` closure (≈613) | Cooling → q, Heating → −q | the signed load |
| `solve.rs` room wrong-side check (≈640–665) | names the mode | positive load needs supply below the setpoint, negative above. The text has no "mode". The code (`setpoint_wrong_side`) and the field are unchanged. |
| `solve.rs` `mode_conflict_warning` (≈1257) | mode against the source | duty against the source (L84) |
| `thermal.rs` (≈119–128) | Heating → −dh | the signed value |
| `system.rs` `heating:` flag (≈261) | Air side `mode` | the duty from L79 |
| `system.rs` `RoomSetpointMissed` fix texts (≈720–750) | keyed by (mode, above) | keyed by (duty, above) |
| `system.rs` coil check (≈774–781) | mode | duty |
| `drawing.rs` nominal check (≈850–870) | "set to {mode}, so its nominal entering water must be…" | "its nominal entering water and entering air must differ" (L81) |
| `drycoil.rs` (≈340, 362) `CoilWaterTempUnusable` | mode | duty. The text becomes "the entering water (T F) cannot move the air towards the setpoint (S F)" (R31.1). |

**70.4.3 Zero.** The zero load (L85) and the zero duty (L80) follow the decisions above.

**70.4.4 What may change for older requests** (L83). The only allowed change is a v3 drawing whose Air side coil mode contradicted its setpoint and entering air. Such a drawing gave `setpoint_wrong_side` (coil) or `mode_conflict` (Air side) before. Now the coil runs in the direction that the temperatures give, or it reports `coil_water_temp_unusable`. T3 runs every v3 fixture and test, and lists each changed one in its PR with before and after. Every other byte is identical, for all versions.

### 70.5 Selection and copy (R27, R28, R29)

**70.5.1 Junction moves with a segment (R27).** When a dragged or nudged segment is the first or last segment of its route, and that end is on a junction, `dragSegment` moves the junction by the same delta. The junction's other pipes or ducts then follow through the junction end-follow of 70.3.3, with the R5/R10 jogs. Zero-length segments are removed, and nothing connects to what it passes over. A segment end on a component connector keeps the existing jog rule. A move that would make the drawing invalid is refused as a whole, with the existing notice. It is one undo step.

**70.5.2 Selection (R28).**

- A click on a pipe or duct selects the whole pipe or duct. The clicked segment is remembered as the one a following drag moves (R10). Ctrl/Cmd+click adds, and Shift+click removes.
- Box selection covers components, rooms, junctions, duct junctions, pipes and ducts in the current view only. The box kind follows the drag direction, with the L88 rule and styles. Ctrl/Cmd+drag adds.
- Selected pipes and ducts take part in Delete, copy, cut and colour.

**70.5.3 Copy, cut and paste (R29).**

- **Copy** takes every selected object: components, rooms, junctions, duct junctions, and whole pipes and ducts.
- **Paste** gives new ids as today. Ends on copied objects are remapped to the copies. Ends on objects outside the copy lose their reference and keep their geometry. The group lands at the pointer (R2) and becomes the selection. The geometric pass then runs, so a pasted end that lands on an existing connector connects (R30.1).
- **Paste into a view** keeps only what belongs there:
  - Water: boilers, chillers, coils, junctions and pipes;
  - Airside: rooms, Air side coils, duct junctions and ducts.

  The rest is skipped with the notice "N copied objects don't belong in the {Water|Airside} view and were not pasted." This replaces `NOTICE_PASTE_OTHER_VIEW`.
- **A pasted coil** is placed in the current view and unplaced in the other, because its other-view placement is dropped.
- **Cut** is copy plus Delete.

One paste is one undo step, and so is one cut.

### 70.6 What keeps v2 Phase 2 open (no tasks)

v2 Phase 2 will bring **Autosize and Simulate** and **controls**. Under Autosize, the room's design supply air temperatures set the nearest coil's leaving air, each coil has a checkbox to turn autosizing off, and the water side is set from the equipment. Under controls, a coil is on or off depending on what the room calls for. Phase 1.1 makes no choice that blocks these:

- **Duty is derived on every pass** from temperatures and signed loads (L79), never stored. A control layer can decide on/off from the room's call, with nothing in the file to keep in step.
- **"Off" already exists** as the zero-duty state (L80). A coil that is off demands no water and passes the air unchanged.
- **The signed room load** is exactly the "room calls for heating or cooling" signal of the owner's example.
- **The kind registry** (L75) is where a per-coil "autosize" checkbox and room design SATs will attach. Rooms and coils keep their own fields, and nothing in the base assumes that the leaving-air setpoint lives on the coil.
- **v4 changes the format only where Phase 1.1 needs it.** Moving the SAT into the room is a later format version, not a v4 decision.
- **The T18 settled-flow work is parked, not abandoned.** RC-V19 and the spike's findings go into the Phase 2 engine design (63.5 item 12).

## 71. Files, waves, CI gate and tests

### 71.1 File ownership

| Card | Files (create or edit only these; a card that needs another file flags it on its card) |
|---|---|
| T1 | `ui/src/model/defaults.ts`, `ui/src/model/ops.ts` (`makeComponent`), `ui/src/model/views.ts`, `ui/src/canvas/Palette.tsx`, `ui/src/canvas/place/placeTool.ts`, new tests |
| T2 | `engine/src/{model,drawing,graph,net,solve,system,thermal}.rs`, `engine/tests/signed_loads.rs` (new), existing engine tests under L87 |
| T3 | `engine/src/{drawing,solve,system,drycoil}.rs`, `engine/tests/airside_duty.rs` (new), existing engine tests under L87 |
| T4 | `schema/system-description.v4.schema.json` (new), `schema/calculation-result.v4.schema.json` (new), `schema/examples/v4/**` (new), `engine/src/{lib,drawing,validate}.rs`, `api/src/lib.rs` (only if it names versions), `engine/tests/contract_v4.rs` (new), `api/tests/contract_v4_http.rs` (new), `docs/SCHEMA.md` |
| T5 | `ui/src/model/kinds.ts` (new), `ui/src/canvas/nodes/{ComponentNode,ConnectorMarkers}.tsx`, `ui/src/inspector/{Inspector,SameTypeView,ConnectorsGroup}.tsx`, `ui/src/model/{connectors,selection,ops}.ts`, `ui/src/canvas/Palette.tsx`, `ui/src/canvas/place/{placeTool.ts,GhostLayer.tsx}`, new tests |
| T6 | `ui/src/model/{schema,migrate,checkDrawing,defaults,ops}.ts`, `ui/src/storage/{persistence,fileio}.ts`, `ui/src/inspector/{AirSideFields,Inspector,SameTypeView}.tsx`, `ui/src/inspector/validation.ts`, `ui/src/model/kinds.ts` (field groups), new tests |
| T7 | `ui/src/results/{format.ts,ObjectResults.tsx}`, `ui/src/results/duty.ts` (new), `ui/src/canvas/nodes/ComponentNode.tsx`, `ui/src/canvas/canvas.css` (canvas files approved for T7 on PR #107), new tests |
| T8 | `ui/src/model/{views,lens,ops,selection}.ts`, `ui/src/store.ts`, `ui/src/App.tsx`, `ui/src/coils/CoilsTab.tsx` (new), `ui/src/canvas/place/{placeTool.ts,GhostLayer.tsx}`, `ui/src/inspector/Inspector.tsx`, new tests |
| T9 | `ui/src/model/connect.ts` (new), `ui/src/model/{routing,layout,checkDrawing}.ts`, `ui/src/store.ts` (commit path), `ui/src/canvas/gestures.ts`, new tests |
| T10 | `ui/src/inspector/TypeField.tsx` (new), `ui/src/inspector/{Inspector,SameTypeView}.tsx`, `ui/src/model/{ops,kinds,ids}.ts`, `ui/src/store.ts`, new tests |
| T11 | `ui/src/model/routing.ts` (`dragSegment`), `ui/src/canvas/select/segmentGestures.ts`, `ui/src/canvas/keyboard.ts`, new tests |
| T12 | `ui/src/model/selection.ts`, `ui/src/canvas/select/{selectGestures.ts,BoxOverlay.tsx}`, `ui/src/canvas/PipeLayer.tsx` (hit testing), `ui/src/store.ts` (selection state), new tests |
| T13 | `ui/src/model/clipboard.ts`, `ui/src/store.ts` (copy, cut, paste, notice), new tests |
| T15 | `ui/src/prefs/{prefs.ts,PreferencesDialog.tsx,prefs.test.ts,prefs.tester.test.ts,dialog.test.tsx}`, `ui/src/canvas/{nodes/ComponentNode.tsx,canvas.css,nodes/dutyCard.test.tsx}`, `ui/src/results/dutyDisplay.test.tsx` (add regression only), `docs/tasks/<card>/**` (tester evidence) |
| T14 | `docs/OWNER_GUIDE.md`, `docs/tasks/<card>/**` |

"New tests" means new test files beside the module. Tester `*.tester.test.ts(x)` files follow 39.3. Real-browser evidence goes under `docs/tasks/<card>/`.

### 71.2 Waves (at most two cards at once; the two cards of a wave share no file)

| Wave | Cards | Why this order |
|---|---|---|
| 1 | V2.1.1-T1 ‖ V2.1.1-T2 | T1 lets the owner connect coils on the air side and test calculations at once, with no format change. T2 opens the engine lane, which T18 no longer holds. |
| 2 | V2.1.1-T5 ‖ V2.1.1-T3 | The component base needs T1 (`Palette.tsx`, `placeTool.ts`, `ops.ts`). The Air side duty needs T2 (`solve.rs`, `system.rs`, `drawing.rs`). |
| 3 | V2.1.1-T9 ‖ V2.1.1-T4 | Geometric connections need T5 (the layout and connector code in the base). v4 needs T2 and T3, because it parses straight into the signed model. |
| 4 | V2.1.1-T11 ‖ V2.1.1-T6 | The junction move needs T9 (`routing.ts`). The UI format move needs T4 (the engine accepts v4) and T5 (Inspector, `kinds.ts`). |
| 5 | V2.1.1-T12 ‖ V2.1.1-T7 | Selection needs T11 (segment gestures) and T9 (`store.ts`). The duty display needs T6 (modeless types). |
| 6 | V2.1.1-T8 | The tab needs T6 (optional positions), T9 (placing connects by geometry) and T12 (`store.ts`, `selection.ts`). Already merged in PR #108. |
| 7 | V2.1.1-T10 ‖ V2.1.1-T15 | The Type dropdown needs T8 (unplaced coils) and T9 (open ends). The Duty checkbox needs T7 only and shares no files with T10. |
| 8 | V2.1.1-T13 | Copy and paste need T12 (pipes in the selection), T8 (a pasted coil unplaced in the other view) and T10 (`store.ts`). If T15 is still open, it can run alongside T13. |
| 9 | V2.1.1-T14 | The guide and the acceptance walk describe the finished behaviour, including T15. |

T15 is also file-disjoint from T8; T8's merge is not a dependency. T15 does not edit `store.ts`, `Inspector.tsx`, other Inspector files, or model files. T10 and T13 remain serial.

**Hotspot chains** (sequential owners; never two at once):

| File | Owners, in order |
|---|---|
| `ui/src/store.ts` | T9 → T12 → T8 → T10 → T13 |
| `ui/src/model/ops.ts` | T1 → T5 → T6 → T8 → T10 |
| `ui/src/inspector/Inspector.tsx` | T5 → T6 → T8 → T10 |
| `ui/src/canvas/nodes/ComponentNode.tsx` | T5 → T7 → T15 |
| `ui/src/canvas/canvas.css`, `ui/src/canvas/nodes/dutyCard.test.tsx` | T7 → T15 |
| `ui/src/model/kinds.ts` | T5 → T6 → T10 |
| `ui/src/model/routing.ts` | T9 → T11 |
| `ui/src/model/selection.ts` | T5 → T12 → T8 |
| `ui/src/canvas/place/placeTool.ts` | T1 → T5 → T8 |
| `ui/src/model/checkDrawing.ts` | T9 → T6 |
| `engine/src/drawing.rs`, `solve.rs`, `system.rs` | T2 → T3 → T4 |

If `store.ts` keeps colliding, the card flags `hotspot: ui/src/store.ts` and the architect splits its actions out before the next card.

### 71.3 CI gate

Every code card needs a green `ci` and a green `portability (windows)` on the exact head of its PR. macOS is ignored (owner decision). Docs-only PRs (this plan, T14's guide part) skip CI by `paths-ignore`. No card adds a workflow or a matrix.

### 71.4 Test strategy

- **Goldens and fixtures first.** T2, T3 and T4 run every file under `engine/tests/golden/**` and `schema/examples/**` before and after, and compare bytes (L83). T4 adds `schema/examples/v4/**` as the converted copy of every v3 valid, invalid, engine-invalid and result fixture. Each v4 result equals its v3 result byte for byte, except `"version": 4`.
- **Pure functions get property tests.** `connectByGeometry`, migration, the lens, the box kinds and paste remapping each get a property test: idempotence, round trip and "derivation keeps fixture references".
- **Real browser.** The tester checks V2.1.1-1 to V2.1.1-9 in a real browser (Firefox headed under `xvfb-run`, per earlier cards), with evidence under `docs/tasks/<card>/`.
- **Existing tests** follow L87.

## 72. Risks and open questions (v2 Phase 1.1)

### 72.1 Risks

1. **Duty flipping between passes (L79).** An Air side coil whose entering air sits near its setpoint could switch direction from pass to pass, and fail to converge.
   - Mitigation: existing drawings keep their direction, because their mode already agreed with the temperatures, or they errored.
   - T3 adds a test with a coil whose entering air crosses its setpoint during the passes, and requires `not_converged` or a settled answer, never a panic.
   - If the test shows oscillation on a valid drawing, T3 blocks with the measurements.
2. **Zero-duty coil in a water loop (L80).** A coil that demands no flow may trigger `zero_flow` on its branch. This is acceptable under "no new error kinds", but it may surprise the owner. T3 records what happens on RC-S with one coil set to zero duty.
3. **The geometric pass on large drawings.** It runs on every commit. It is linear, with a grid-point map, and T9 times it on a 500-object drawing (< 5 ms in the jsdom test).
4. **Behaviour tests that must change.** Today's tests for end-follow, section removal, components-only copy and the Direct load default assert rules that Phase 1.1 replaces. L87 keeps these edits listed and limited.
5. **The `store.ts` hotspot**, with five owners. The chain is serial, and 71.2 has the escape hatch.
6. **The engine lane's size.** The 194 mode lines are split across T2 (rooms and Direct load) and T3 (Air side), so that each session stays finishable.

### 72.2 Questions for the owner

- **Q-V2.1.1-1: box selection and pipes (L88).** R28.2 says both that a window selects "objects completely inside" and that "a segment is selected when it lies completely inside". Selection, however, is always of the whole pipe (R28.1, R29.1).
  - **(a) A window selects a pipe or duct only when all its segments are inside, and a crossing selects it when any segment touches. Recommended.** It is the standard CAD reading, and the whole pipe is the object.
  - (b) A window selects a pipe when any one segment is fully inside. Not recommended: a small box near one end selects a long pipe.

  T12 is built on (a) unless the owner answers otherwise before it starts.
- **Q-V2.1.1-2: defaults for a new Air side coil (L86).** Without a mode there is one default set.
  - **(a) Today's cooling set (55 F leaving air). Recommended.** The owner's base test system starts with a cooling coil.
  - (b) Today's heating set (95 F).
  - (c) Neutral values that the user must edit. Not recommended: a new coil would not calculate.
- **Q-V2.1.1-3: the V2.1.1-3 reference case.** No existing engine test has AC5's water side plus two rooms on one Air side coil.
  - **Recommended:** T4 adds `schema/examples/v4/valid/ac5-two-rooms.json`. It is AC5's water side with C1 as an Air side coil serving RC-N's two rooms (R1, R2). C2 and C3 stay Direct load. Its result is pinned in `schema/examples/v4/results/`, and T14's tester builds the same drawing in the UI and compares Calculate to it.
  - The alternative is that the owner names an existing case.
- **Q-V2.1.1-4: the three PM proposals in SPEC (open in its PR review).** The plan builds on all three as proposed:
  - the R31.3 sign (positive = heat added to the fluid);
  - junction drags carry their pipes (R30.3);
  - a zero room load is an error in Calculated mode only (R31.2).

  The owner's approval of T2 confirms the sign and the zero rule. The approval of T9 confirms R30.3.

**Owner approval before merge:** T2, T3 and T4 (engine semantics and the v4 format), T6 (the saved-file format and migration in the UI), and T9 (how a loaded drawing's connections are found, R30.5).

## 73. v2 Phase 1.1 task list

| Card | Name | Lane | Depends on | Owner approval |
|---|---|---|---|---|
| V2.1.1-T1 | Coils default to Air side; Airside Coil button | UI | — | no |
| V2.1.1-T2 | Signed loads for rooms and Direct load coils (engine) | engine | — | **yes** |
| V2.1.1-T3 | Air side coil duty from temperatures (engine) | engine | T2 | **yes** |
| V2.1.1-T4 | Schema v4 and the engine accepts it | engine | T3 | **yes** |
| V2.1.1-T5 | One component base; rooms get Connectors | UI | T1 | no |
| V2.1.1-T6 | UI on v4: migration, no Mode field, signed loads | UI | T4, T5 | **yes** |
| V2.1.1-T7 | Results show the derived duty | UI | T6 | no |
| V2.1.1-T8 | Unplaced coils and the "Coils (n)" tab | UI | T6, T9, T12 | no |
| V2.1.1-T9 | Geometric connections; components move alone | UI | T5 | **yes** |
| V2.1.1-T10 | Type dropdown | UI | T8 | no |
| V2.1.1-T11 | Junctions move with a moved segment | UI | T9 | no |
| V2.1.1-T12 | Click and box selection of pipes and ducts | UI | T11 | no |
| V2.1.1-T13 | Copy, cut and paste with pipes, ducts and junctions | UI | T8, T10, T12 | no |
| V2.1.1-T14 | Owner guide and the Phase 1.1 acceptance walk | docs/test | all | no |

Every code card ends with `cargo fmt --check`, `cargo clippy -- -D warnings` and `cargo test` (engine cards), or with lint, typecheck and `npm test` (UI cards). It also needs green `ci` + `portability (windows)` on the exact head (71.3), and lists its L87 test edits.

### V2.1.1-T1: Coils default to Air side; Airside Coil button

- **Depends on:** nothing. Wave 1, UI lane.
- **Build:**
  - `makeComponent` gives a new coil `coil_type: air_side` with today's cooling Air side defaults. The mode is `cooling` while the format is v3, and T6 removes it (L86).
  - The lens hides Direct load coils in the Airside view (70.1.3).
  - The Airside palette gets a **Coil** button. The interim copy of 70.1.5 keeps both positions until T8.
- **Files:** 71.1 T1.
- **Acceptance criteria:**
  1. A coil placed from the Water palette is Air side, shows its air connectors in the Airside view, and a duct drawn to an air connector connects (R25.1, R25.3).
  2. A coil placed from the Airside palette is Air side, is on the Airside canvas under the pointer with R8 snapping, and appears in the Water view at the same grid point (the interim rule).
  3. A Direct load coil is not on the Airside canvas: there is no node, no dimmed box, and no duct end can snap to it. Switching it to Air side brings it back at its saved Airside position (interim). Switching back hides it, and its ducts show open ends.
  4. v1 and v2 drawings still open with Direct load coils (R25.1), and every v3 fixture opens and saves unchanged.
  5. Each placement and each switch is one undo step.
- **Tests required:** `ui/src/model/coilDefault.test.ts` (criteria 1, 4) and `ui/src/canvas/place/airsideCoil.test.tsx` (2, 3, 5). Under L87, the tests asserting R22.1's Direct load default and R20.2's dimmed coil may be edited.

### V2.1.1-T2: Signed loads for rooms and Direct load coils (engine) (owner approval before merge)

- **Depends on:** nothing. Wave 1, engine lane. T18 is parked (63.5 item 12).
- **Build:** 70.4.1 and the room and Direct load rows of 70.4.2:
  - rooms and Direct load coils carry a signed load internally;
  - v1/v2/v3 convert mode to a sign at parse (`LegacyMode`);
  - the room wrong-side check and the `RoomSetpointMissed` texts follow the sign;
  - `mode_conflict` follows the duty (L84);
  - a zero load gives `invalid_parameter` (L85). It is reachable only through the internal API until v4.

  The Air side coil still reads its v3 mode in this card (T3 removes it).
- **Files:** 71.1 T2.
- **Acceptance criteria:**
  1. **Byte-identical:** every file under `engine/tests/golden/**` and every `schema/examples/{results,v2,v3}/**` result is unchanged. Every existing contract test passes (L83).
  2. **The sign rule:** a room with internal load +Q warms its air (supply below the setpoint is needed), and one with −Q cools it. A Direct load coil with +Q warms the water, and one with −Q cools it. The leaving temperatures match the hand formula `Q = m·cp·ΔT` within 1e-9 relative error.
  3. **Legacy conversion:** for each v1, v2 and v3 fixture with a room or a Direct load coil, the parsed internal load equals +Q for cooling and −Q for heating.
  4. `grep -n "CoilMode" engine/src/{graph,net,solve,thermal}.rs` is empty, and `system.rs` keeps it only on the Air side path (T3).
  5. The room wrong-side text contains neither "mode" nor "heating mode" nor "cooling mode". Its code and field are unchanged.
  6. A zero load on a Calculated room and on a Direct load coil gives one `invalid_parameter` on `parameters.load_btu_hr` (internal-API test). A User airflow or Transfer room with zero load passes the air unchanged.
- **Tests required:** `engine/tests/signed_loads.rs` (criteria 2, 3, 5, 6) and the golden byte comparison (1). Under L87, only assertions on mode-worded texts and on Rust-built internal structs with `CoilMode` may be edited, and each is listed.

### V2.1.1-T3: Air side coil duty from temperatures (engine) (owner approval before merge)

- **Depends on:** V2.1.1-T2. Wave 2, engine lane.
- **Build:** the Air side rows of 70.4.2:
  - the duty comes from the setpoint against the entering air on every pass (L79);
  - zero duty means off (L80);
  - the nominal check has no direction (L81);
  - `coil_water_temp_unusable` gets the R31.1 text;
  - the v3 Air side `mode` is parsed and ignored.
- **Files:** 71.1 T3.
- **Acceptance criteria:**
  1. Byte-identical as in T2.1, except the drawings listed under 70.4.4. The PR lists each one with its before and after, and says why its mode contradicted its temperatures.
  2. With 44 F entering water, an Air side coil with a 55 F setpoint and 75 F entering air cools, and with 95 F entering air and a 180 F water supply it heats. Swapping the v3 `mode` field on either gives byte-identical results.
  3. With cooling needed and the entering water warmer than the setpoint (for example 60 F water, a 55 F setpoint, 75 F air), the result is one `coil_water_temp_unusable` on the coil. Its text says that the entering water cannot move the air towards the setpoint, and does not contain "mode".
  4. Zero duty (entering air equal to the setpoint) gives 0 water flow, leaving air equal to entering air, and no coil issue. RC-S with C1 at zero duty is recorded in the PR (risk 72.1-2).
  5. The nominal check refuses equal nominal water and air temperatures, and accepts a cooling rating on a heating coil.
  6. The crossing test of risk 72.1-1 ends in a settled result or `not_converged`, never a panic.
  7. `grep -rn "CoilMode" engine/src` matches only `LegacyMode` serde types.
- **Tests required:** `engine/tests/airside_duty.rs` (criteria 2–6) and the byte comparison (1).

### V2.1.1-T4: Schema v4 and the engine accepts it (owner approval before merge)

- **Depends on:** V2.1.1-T3. Wave 3, engine lane.
- **Build:**
  - the two v4 schemas (70.1.1);
  - the engine dispatches `version: 4` to a v4 drawing parse (optional positions, signed loads), with the v3 → v4 conversion of 70.1.2 inside `drawing.rs`;
  - `unsupported_version` names "versions 1, 2, 3 and 4 … Set `version` to 4";
  - `schema/examples/v4/**` (71.4), plus `ac5-two-rooms.json` and its result (Q-V2.1.1-3);
  - `docs/SCHEMA.md` gets a v4 section: the field table, the sign convention, placement absence and the migration table.
- **Files:** 71.1 T4.
- **Acceptance criteria:**
  1. Every v4 example validates against the v4 schema. Every v4 result validates against `calculation-result.v4`.
  2. For every v3 fixture, converting it to v4 (with a test helper that follows 70.1.2) and calculating gives the v3 result bytes, with only `"version": 3` → `4` changed.
  3. A v4 coil without `position`, or an Air side coil without `airside`, parses and calculates. Unplaced in Airside gives `coil_no_air_flow`. Unplaced in Water gives the existing water-side errors for a coil with no pipes. A Direct load coil with `airside` is a `schema_violation`.
  4. A v4 document with any `mode` field is a `schema_violation` naming it.
  5. A v4 Direct load coil with load 0 is refused by the schema, and the engine agrees (`invalid_parameter`). A v4 Calculated room with load 0 gives `invalid_parameter` on `parameters.load_btu_hr`.
  6. `version: 5` gives `unsupported_version` with the new text. The v1/v2/v3 unsupported-version goldens follow 70.4.4's listing rule.
  7. The HTTP contract test posts one v4 drawing and gets an envelope with version 4.
  8. The id-pattern test of V2.1-T14 (criterion 1) also reads the two v4 schemas.
- **Tests required:** `engine/tests/contract_v4.rs` (criteria 1–6, 8) and `api/tests/contract_v4_http.rs` (7).

### V2.1.1-T5: One component base; rooms get Connectors

- **Depends on:** V2.1.1-T1. Wave 2, UI lane.
- **Build:** 70.2:
  - the kind registry;
  - the node, markers, connectors, selection, placement, Inspector and SameTypeView read it;
  - rooms get the full Connectors group.

  The layout-change rule is unchanged here (T9 changes it for all types at once).
- **Files:** 71.1 T5.
- **Acceptance criteria:**
  1. A room's Inspector shows the R12 Connectors group with the same pictures and defaults as a boiler. All eight layouts work on a room with ducts and pass the P3-3 to P3-6 checks. Each change is one undo step (V2.1.1-4).
  2. A coil's Water and Airside layouts change independently and survive save and reload.
  3. `kinds.source.test.ts` passes (70.2).
  4. Every existing UI test passes unedited, except an assertion that a room has no Connectors group (R26.2 replaces that rule; L87).
- **Tests required:** `ui/src/model/kinds.source.test.ts` (criterion 3), `ui/src/inspector/roomConnectors.test.tsx` (1) and `ui/src/storage/coilLayouts.test.tsx` (2).

### V2.1.1-T6: UI on v4: migration, no Mode field, signed loads (owner approval before merge)

- **Depends on:** V2.1.1-T4 (the engine accepts v4) and V2.1.1-T5. Wave 4, UI lane.
- **Build:**
  - the UI types move to v4;
  - `migrateV3toV4` (70.1.2), chained after v1 → v2 → v3;
  - `parseDrawing` accepts 1–4 and validates v4 against the v4 schema ("Expected 1, 2, 3 or 4.");
  - saves are v4, and autosave moves to `fluid.drawing.v4`, reading and migrating the v3 key as the v2 key is read today;
  - the modeless defaults (L86);
  - no Mode field anywhere;
  - the load fields accept negatives, with help texts. Room: "Positive: heat gained by the room, which warms the air (a cooling load). Negative: heat lost, a heating load." Direct load: "Positive: heat added to the water (the coil cools the air). Negative: heat taken from the water (the coil heats the air)."
  - validation: Direct load non-zero, room any number;
  - multi-edit (R13) follows.

  The interim mode on new Air side coils from T1 goes away.
- **Files:** 71.1 T6.
- **Acceptance criteria:**
  1. Every v1, v2 and v3 fixture opens, migrates to the 70.1.2 table and calculates with numbers identical to before the migration (V2.1.1-9, V2.1.1-12).
  2. A migrated Direct load coil has no `airside`. Air side coils keep their Airside positions and connectors.
  3. No component's Inspector, single or multi-select, shows a Mode field. Typing −5000 into a room load commits −5000. A Direct load coil refuses 0 with the field's error.
  4. A saved file has `"version": 4`, validates against the v4 schema and reopens identically. An autosaved v3 drawing reopens as v4.
  5. A new Air side coil, room and Direct load coil get the L86 defaults.
- **Tests required:** `ui/src/model/migrate.v4.test.ts` (criteria 1, 2), `ui/src/inspector/signedLoads.test.tsx` (3, 5) and `ui/src/storage/persistence.v4.test.tsx` (4). Under L87, assertions on Mode fields, mode defaults and "Expected 1, 2 or 3" may be edited.

### V2.1.1-T7: Results show the derived duty

- **Depends on:** V2.1.1-T6. Wave 5, UI lane.
- **Build:** `duty.ts` derives the duty for every coil and room (L82):
  - a room and a Direct load coil by the sign of their load;
  - an Air side coil from its result entering and leaving air temperatures (leaving below entering = cooling, above = heating, equal = none).

  Result cards show "Duty: Cooling / Heating / None".
- **Files:** 71.1 T7.
- **Acceptance criteria:**
  1. RC-S shows Cooling on C1, C2, R1, R2 and R3, and AC5 shows its Direct load coils' duty by sign.
  2. A zero-duty Air side coil shows None.
  3. Nothing else on the cards changes. The existing results tests pass unedited.
- **Tests required:** `ui/src/results/duty.test.ts` (criteria 1, 2) and the existing tests (3).

### V2.1.1-T8: Unplaced coils and the "Coils (n)" tab

- **Depends on:** V2.1.1-T6, V2.1.1-T9 and V2.1.1-T12. Wave 6, UI lane.
- **Build:**
  - 70.1.3 to 70.1.6: the lens by placement, the "Coils (n)" tab, placing from the tab and new coils placed in one view only (T1's interim copy is removed);
  - type switches between Air side and Direct load;
  - an unplaced coil selected from the tab shows in the Inspector and can be deleted.
- **Files:** 71.1 T8.
- **Acceptance criteria:**
  1. V2.1.1-1: a coil placed in Water appears in the Airside "Coils (1)" tab, not on the Airside canvas. Dragging it out places it with R8 snapping, the tab shows "Coils (0)" and ducts connect to its air connectors. The same works from Airside to the Water tab.
  2. V2.1.1-2: Air side → Direct load removes the coil from the Airside canvas and tab, and its ducts show open ends. Direct load → Air side puts it in the Airside tab, unplaced. Each step undoes in one step.
  3. The tab is always present. With n = 0 it shows the empty message, and n counts only Air side coils in Airside.
  4. Selecting a tab row shows the coil's fields. Deleting it there removes it from the document, the tab and the other view in one undo step.
  5. An unplaced coil is calculated. Unplaced in Airside gives `coil_no_air_flow` on it, and unplaced in Water gives the existing water-side errors (R25.4).
- **Tests required:** `ui/src/coils/coilsTab.test.tsx` (criteria 1, 3, 4), `ui/src/model/placement.test.ts` (2, the lens) and `ui/src/coils/unplacedCalc.test.tsx` (5, with a mocked API response checked against the v4 example). Under L87, assertions on R20.3's automatic Airside position may be edited.

### V2.1.1-T9: Geometric connections; components move alone (owner approval before merge)

- **Depends on:** V2.1.1-T5. Wave 3, UI lane.
- **Build:** 70.3:
  - `connectByGeometry`;
  - the pass in the commit path and in `parseDrawing`;
  - components move alone, junctions still carry, mixed selections as specified;
  - a layout change never removes sections (for every type, R26.2), and `layoutNotice` is removed.
- **Files:** 71.1 T9, plus `ui/src/model/pipeTool.ts` (`classify`/`attach` only, for the stacked-point rule of 70.3.1; architect grant in fix round 3, no other Phase 1.1 card owns the file).
- **Acceptance criteria:**
  1. V2.1.1-11:
     - dragging or nudging a component leaves its pipes and ducts in place, with open ends where it left them;
     - moving it so that a connector lands on an end connects it, and the next Calculate request carries that end's `a`/`b` reference;
     - a junction drag carries its pipes;
     - each move is one undo step.
  2. A connector layout change on a boiler, a coil (in both views) and a room leaves every pipe or duct in place, with open ends where a connector moved away. No notice is shown.
  3. A route that passes over a connector without ending there does not connect. A pipe end landing mid-pipe still makes a junction.
  4. On a grid point with two or more matching targets (L90):
     - an end with no reference, or with a reference to none of them, stays open;
     - an end with a stored reference to one of them keeps it on load and after any edit;
     - an end drawn there with the pipe or duct tool, as its first or last point, is committed open in either component order.
  5. Derivation changes no `a`/`b` in any fixture under `schema/examples/**` or `engine/tests/golden/**`, except the two cross-network ends of L91 (70.3.5).
  6. `connectByGeometry` is idempotent (property test) and takes < 5 ms on a 500-object drawing in jsdom.
- **Tests required:** `ui/src/model/connect.test.ts` and `ui/src/model/connect.property.test.ts` (criteria 3–6), and `ui/src/canvas/componentMove.test.tsx` (1, 2). Under L87, the end-follow assertions for components in the `routing*.test.ts` files and the section-removal assertions in the `layout*.test.ts` files may be edited.

### V2.1.1-T10: Type dropdown

- **Depends on:** V2.1.1-T8. Wave 7, UI lane.
- **Build:** R26.4:
  - a **Type** dropdown on a placed component, listing the types of the current view (Water: boiler, chiller, coil; Airside: room, coil);
  - a change gives a new id (L77), keeps the name, colour, position and layout, and applies the new type's defaults;
  - connections re-derive (L78);
  - the other-view effects of R26.4;
  - multi-edit when all selected components are of one type;
  - one undo step.
- **Files:** 71.1 T10.
- **Acceptance criteria:**
  1. V2.1.1-5: in Water, boiler → coil gives a new `C<n>` id. The coil is Air side and unplaced in the Airside tab, and each pipe on a connector of the same grid point stays connected while the rest open. Coil → chiller removes the coil from the Airside view, and its ducts there open.
  2. In Airside, room → coil gives a coil that is unplaced in the Water tab. Coil → room removes it from the Water view, and its pipes there open.
  3. A multi-select of three boilers changes to chillers in one undo step. A mixed selection offers no Type dropdown.
  4. Undo restores the previous ids, fields and connections exactly (deep equality of the document).
  5. The dropdown never offers a type from the other view.
- **Tests required:** `ui/src/inspector/typeField.test.tsx` (criteria 1, 2, 3, 5) and `ui/src/model/changeType.test.ts` (1, 2, 4).

### V2.1.1-T11: Junctions move with a moved segment

- **Depends on:** V2.1.1-T9. Wave 4, UI lane.
- **Build:** 70.5.1 in `dragSegment`, the segment drag gesture and the arrow-key nudge.
- **Files:** 71.1 T11.
- **Acceptance criteria:**
  1. V2.1.1-6: dragging or nudging an end segment whose end is on a junction moves the junction by the same amount. The junction's other pipes or ducts follow, with jogs. Every route stays horizontal and vertical with no zero-length segment, and each move is one undo step.
  2. A segment end on a component connector keeps today's jog behaviour (the existing segment tests pass unedited).
  3. A move that would make the drawing invalid is refused as a whole, with the existing notice, and the document is unchanged.
  4. This works the same in both views (pipes and ducts).
- **Tests required:** `ui/src/model/segmentJunction.test.ts` (criteria 1, 3, 4) and the existing `segmentGestures*.test.ts(x)` (2). Under L87, only assertions that a junction stays put may be edited.

### V2.1.1-T12: Click and box selection of pipes and ducts

- **Depends on:** V2.1.1-T11. Wave 5, UI lane.
- **Build:** 70.5.2, with the L88 box kinds and styles.
- **Files:** 71.1 T12.
- **Acceptance criteria:**
  1. V2.1.1-7: a single click on a pipe or duct selects it, and a following drag moves the clicked segment. Ctrl/Cmd+click adds and Shift+click removes.
  2. A left-to-right box selects only components, junctions and whole pipes or ducts that are fully inside. A right-to-left box selects everything it touches, including every pipe or duct crossing it. The overlay shows `data-box-kind` with the solid or dashed style.
  3. Ctrl/Cmd+drag adds to the selection. The box acts on the current view only.
  4. Delete removes selected pipes and ducts. A colour change applies to them.
- **Tests required:** `ui/src/canvas/select/boxKinds.test.tsx` (criteria 2, 3) and `ui/src/canvas/select/pipeClick.test.tsx` (1, 4). Under L87, the Phase 3 "box selects components only" assertions may be edited.

### V2.1.1-T13: Copy, cut and paste with pipes, ducts and junctions

- **Depends on:** V2.1.1-T8, V2.1.1-T10 and V2.1.1-T12. Wave 8, UI lane.
- **Build:** 70.5.3.
- **Files:** 71.1 T13.
- **Acceptance criteria:**
  1. V2.1.1-8: copying two components, a junction and the pipes between them, plus one pipe that runs to an outside component, and pasting, gives copies with new ids. The internal pipes connect to the copies, and the outside pipe has an open end in the paste. The group lands at the pointer and is selected, as one undo step.
  2. Cut followed by paste gives the same result, and the cut itself is one undo step.
  3. Pasting a Water selection into the Airside view keeps only coils, as Air side coils. Pipes, boilers and chillers are skipped with "N copied objects don't belong in the Airside view and were not pasted." The reverse also works.
  4. A pasted coil is placed in the current view and appears in the other view's "Coils (n)" tab.
  5. A pasted open end that lands on an existing connector connects (R30.1).
- **Tests required:** `ui/src/model/clipboard.pipes.test.ts` (criteria 1, 2, 5) and `ui/src/model/clipboard.views.test.ts` (3, 4). Under L87, the components-only assertions and the `NOTICE_PASTE_OTHER_VIEW` assertions in `clipboard.test.ts` may be edited.

### V2.1.1-T15: Duty checkbox on result cards

- **Depends on:** V2.1.1-T7. Wave 7, UI lane (71.2).
- **Build:** add a **Duty** checkbox to Preferences → Display → **Values on result cards** (owner chose option A on 2026-12-21; R16.3 applies to the duty from R31.4). Store it as a boolean `showDuty` in the existing `fluid.preferences.v1` object, default `true`. Keep it separate from the numeric `cardValues` so the existing number formatters and pipe labels need no changes. Read it only in the canvas duty renderer; leave duty derivation and the Inspector alone.
  - In `canvas.css`, define the result card's line height and block padding once as shared CSS custom properties. Use them for both the box styles and the Duty offset, based on the number of numeric lines actually rendered. With zero numeric lines, use no extra offset or padding from a missing numeric box.
- **Files:** 71.1 T15.
- **Owner approval before merge:** not required for T15. This is a reversible browser display preference with a default on read, not a storage migration, drawing/API change, or new access to credentials or the network.
- **Acceptance criteria:**
  1. The checkbox is checked by default, applies immediately, persists across reloads when unchecked or checked, and resets to checked. An existing saved object without `showDuty` (or with an invalid value) loads Duty on and keeps its other valid preferences. No preference change writes to the drawing or adds an undo entry (R15).
  2. For a coil or room with a result in a view where its result card is eligible, **Duty** checked shows its derived Cooling, Heating or None even with no numeric values checked. Duty unchecked removes the line without affecting any checked numeric values. With all four unchecked there is no card. No duty appears on other objects, on pipe labels, on a dimmed Direct load coil in Airside, or without a current result.
  3. **Show results** off hides all canvas results, including a Duty-only card, without clearing the result or changing the Duty preference. Turning Show results back on restores the selected values. The Inspector's Results still show the derived duty for coils and rooms regardless of either checkbox (R14, R16.3, R31.4).
  4. Duty is centered with the numeric lines, follows the last visible line without a gap from hidden rows or overlap with the numeric box, and moves up when numeric values are unticked. With Duty alone it uses the normal first-line position, with no empty numeric box above it. It keeps the normal result text size and zoom behavior (R14).
- **Tests required:** `prefs.test.ts` and `dialog.test.tsx` (criterion 1, including reload of an old saved object and the named checkbox in its group); `dutyCard.test.tsx` (2–4: Duty off, Duty-only, all off, Show results off/on, and positioning based on visible lines); add an Inspector regression to `dutyDisplay.test.tsx` (3). At zoom 1, record a real-browser check with three, one and zero numeric lines, including a Duty-only card at the normal first-line position (4). T14 covers the three-zoom walk.
  - Under L87, update only the affected existing expectations: the complete preference shape in `prefs.test.ts` and `prefs.tester.test.ts`; the checkbox and reset coverage in `dialog.test.tsx`; and the “every card value unticked: no card, no duty” and visible-line layout cases in `dutyCard.test.tsx`. The all-off case must explicitly untick Duty. In the same file, replace the CSS-text test (line 143 on the plan base) with behavior checks and the browser geometry evidence above, not a new CSS string match. Keep unrelated tests and goldens unedited and list the changes in the PR.

### V2.1.1-T14: Owner guide and the Phase 1.1 acceptance walk

- **Depends on:** V2.1.1-T1–T13 and V2.1.1-T15. Wave 9.
- **Build:**
  - `docs/OWNER_GUIDE.md` gets a Phase 1.1 section covering:
    - placing coils in both views and the tab;
    - the Type dropdown;
    - geometric connections;
    - segment and junction moves;
    - selection kinds;
    - copy and paste;
    - signed loads and duty, including the default-on Duty checkbox, its effect on canvas cards only, and the step “switch to Water and click CH1” to see a chiller's Results without Duty;
    - the v4 file and migration;
    - the known limitations, with RC-V19 unchanged and T18 parked.
  - The guide also gets traceability rows V2.1.1-1 to V2.1.1-12 and pointers for the Duty checks (R14, R16.3 and R31.4).
  - The tester walks V2.1.1-1 to V2.1.1-9 in a real browser, including V2.1.1-3 against `ac5-two-rooms` (Q-V2.1.1-3), and checks the same result card with its Duty line visible at zoom 0.5, 1 and 2.
- **Files:** 71.1 T14.
- **Acceptance criteria:**
  1. Every guide step is reproducible on main, including selecting CH1 in Water and seeing Results without Duty.
  2. The walk report under `docs/tasks/<card>/` has one screenshot per criterion and the Calculate comparison for V2.1.1-3: the same numbers as the pinned result, to the displayed digits.
  3. The guide has no Mode field and no "Direct load by default".
  4. The walk report records the card and Duty together at zoom 0.5, 1 and 2: the Duty line stays centered directly below the last value without overlap, and the on-screen text size stays constant.
- **Tests required:** the walk report. It is a docs-only PR, so no CI runs.

## 74. Traceability (v2 Phase 1.1)

| Criterion | Cards |
|---|---|
| V2.1.1-1 | T1 (Air side default, Airside button), T8 (tab and placement) |
| V2.1.1-2 | T1 (hidden in Airside), T8 (type switches, unplaced) |
| V2.1.1-3 | T1, T8 (coils connect in the UI), T4 (`ac5-two-rooms` fixture), T14 (the walk) |
| V2.1.1-4 | T5 (room Connectors, independent coil layouts), T9 (layout leaves pipes in place) |
| V2.1.1-5 | T10 (Type dropdown), T5 (one base, source-text test and reviewer check) |
| V2.1.1-6 | T11 |
| V2.1.1-7 | T12 |
| V2.1.1-8 | T13 |
| V2.1.1-9 | T2, T3, T4 (byte-identical results), T6 (UI migration), T9 (connections kept) |
| V2.1.1-10 | Every card's tests; T14 (real-browser walk, guide); 71.3 (CI) |
| V2.1.1-11 | T9 |
| V2.1.1-12 | T2 (rooms and Direct load), T3 (Air side), T6 (no Mode field, conversion), T7 (duty derived and shown), T15 (Duty preference and Inspector regression), T14 (guide and three-zoom walk) |

| Requirement | Cards |
|---|---|
| R14 | T15 (Show results and card layout), T14 (constant size and Duty position at zoom 0.5, 1 and 2) |
| R15 | T15 (default, reload, reset, no drawing or undo changes) |
| R16.3 | T15 (independent Duty checkbox, Duty-only card and complete Inspector Results) |
| R25.1–R25.3 | T1, T8 |
| R25.4–R25.6 | T8, T6 (L74 drop), T4 (optional positions) |
| R26.1 | T5 |
| R26.2 | T5 (group), T9 (no section removal) |
| R26.3 | T5 |
| R26.4 | T10 |
| R27 | T11 |
| R28 | T12 |
| R29 | T13 |
| R30 | T9 (rule, moves, layouts, load), T11 (segments), T13 (paste) |
| R31.1–R31.3 | T2, T3 |
| R31.4 | T7 (derivation), T15 (canvas visibility and unchanged Inspector Results), T14 (guide and walk) |
| R31.5 | T4 (v4), T6 (UI migration), T2/T3 (legacy conversion) |
| R31.6 | T6 |
| Constraints (results unchanged; T18b ordering) | L83, 71.4; T18 parked (63.5 item 12) |
