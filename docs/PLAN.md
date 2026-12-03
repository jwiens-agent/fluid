# PLAN: fluid v1, a hydronic system design tool

Status: proposed by the architect, for owner approval.
Source of truth for requirements: [SPEC.md](../SPEC.md). This plan says how it gets built.
Where this plan and SPEC.md disagree, SPEC.md wins and the conflict is a defect in this plan.

> **Two parts.** Part 1 (sections 1–11 and Appendix A) is the v1 plan. All of it was built (T1–T13) and it is kept unchanged as history. **Part 2 (sections 12–21) is the Phase 2 plan** ("editing and pipe drawing", SPEC Phase 2). Where the two parts disagree, Part 2 wins.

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
| E17 | Inspector field edits are coalesced into **one undo step per field edit session**: consecutive commits with the same key, ended by blur, another commit, undo or redo. | Keeps v1's live commit-per-keystroke (JSON view and invalid-field logic unchanged) while meeting "one committed field change = one undo step". |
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
   - **One-way junctions.** A branching junction whose attached streams all have a fixed sense, all pointing in (or all out), gets `node_no_outlet` (or `node_no_inlet`).
3. **Orientation solve.** Use the v1 junction mass balance (section 4.2 steps 3–4, same elimination, pivot and provenance) with these inputs:
   - coil streams at a **proxy flow** `m = Q / dT`, taken from the governing coil (the first coil in the stream's flow sense);
   - source and free streams as unknowns, signed along a reference sense. A free stream's reference sense runs from its end junction with the smaller id (string order) to the other end. A free stream whose two ends are the same junction has zero coefficients, so it comes out undetermined.

   Then report:
   - rank deficiency → `flow_undetermined`;
   - inconsistency → `flow_conflict`;
   - a source stream with flow below −ε → `reverse_flow`;
   - a coil or source stream with |flow| ≤ ε → `zero_flow`;
   - a **free** stream with |flow| ≤ ε is **provisional** (owner-approved amendment, 2026-12-03; P2-T18). It is not rejected here. A proxy flow of zero means the proxies cancel exactly (for example Q/dT = 40000/20 = 80000/40), and the real flows can still be zero or a small flow either way. The stream takes a provisional sense (below), and stage 4's real flows decide;
   - otherwise the sign of each free stream gives its direction.

   **ε** = `ZERO_FLOW_FACTOR` × max(1, largest coil flow of this run), with `ZERO_FLOW_FACTOR` = 1e-9 (`flow.rs`). On the first run the coil flows are the proxies; on a re-orientation run they are the real coil flows of the failing pass. The factor is v1's zero-flow threshold (section 4.7), chosen for these reasons:
   - Stage 3 and stage 4's v1 check then judge "zero" on the same relative scale.
   - It is far above the round-off of the elimination and far below any flow a designer means, so |flow| ≤ ε only catches exact cancellation.
   - It is deliberately not widened to catch "small" proxy flows. A small non-zero proxy flow whose real flow runs the other way is a sign change, and the stage-4 re-orientation already handles that.

   **Provisional sense: outward search** (owner-approved 2026-12-03 as "option A" on PR #37; it replaces the earlier reachability-only repair, which could leave a junction with no outlet). Stage 4's v1 validation needs every object reachable from a source by following pipe directions (section 4.1 step 3), and every junction with at least one inlet and one outlet. Reachability already gives every junction an inlet. The search below gives both properties at once:
   - Orient every coil, source and non-provisional free stream as stage 3 decided. A junction's *fixed outlet* is a non-provisional stream that leaves it.
   - **Reach rule.** Sources start reached. When a junction is first reached, if it was reached through a provisional stream, **or** it has no fixed outlet, it immediately orients every one of its still-unoriented provisional streams away from itself, in order of each stream's smallest pipe id (byte order). Orienting a provisional stream away from a reached junction reaches the whole stream and its far junction at once, and that far junction applies the reach rule before anything else happens (depth-first). So no provisional stream is ever oriented into a junction that is not reached by it at that moment.
   - **Search loop.** Repeat:
     1. If an oriented pipe has a reached upstream end and an unreached downstream object, follow the one with the smallest pipe id (byte order); its downstream object becomes reached (reach rule).
     2. Otherwise, among the still-unoriented provisional streams with at least one reached end, take the one whose smallest pipe id is smallest (byte order). If only one end is reached, orient the stream away from it (its far junction is then reached through a provisional stream). If both ends are reached, give it its reference sense (from its end junction with the smaller id).
     3. Otherwise stop.
   - **Why every object is reached.** When the loop stops, no unoriented provisional stream touches a reached junction, and every oriented provisional stream has both ends reached. Suppose an unreached part U remained. No stream crosses between U and the reached part except non-provisional ones, and those all run out of U (a stream into U would have been followed). Each carries more than ε, but by the mass balance over U their flows sum to zero. So nothing crosses, U is a separate connected part, and stage 2 would already have reported `no_source`.
   - **Why every junction has an outlet.** A junction with a fixed outlet has one. A junction J without one applies the reach rule when it is reached. At that moment, at most one of its provisional streams is oriented: the one J was reached through. If any other provisional stream is left, it is oriented out of J. Otherwise J has exactly one provisional stream, carrying at most ε, and at least two fixed streams, all pointing in and each carrying more than ε. That breaks the mass balance at J, so this case cannot occur.
   - Each provisional stream is oriented exactly once, and every choice uses ids (15.4).
   - Example 1 (hung loop): a coil loop `J1 → CA → CB → J1` attached to the main loop only by one pipe X (J1–J2). The main loop reaches J2, which has a fixed outlet, so X stays unoriented. Step 2 then orients X away from J2 (J2 → J1), whatever the ids. Stage 4 reports `zero_flow` on X. v1 reported the same when X was drawn J2 → J1; drawn J1 → J2, v1 reported `no_source` on the coil loop.
   - Example 2 (hub): three separate loops `Bi → Ji → Ci → Bi` (i = 1, 2, 3), each joined to a hub junction JZ by one free pipe Xi. All three X flows are exactly zero. Step 2 orients X1 away from J1, so JZ is reached through a provisional stream and sends X2 and X3 out. JZ has an inlet and an outlet whatever its id, and stage 4 reports `zero_flow` on X1, X2 and X3, as v1 did. (The earlier repair pointed all three into JZ when JZ had the largest id, and returned `internal_error`.)
   - Example 3 (R in 15.2): both ends of X are reached through component streams before X is considered, and both have fixed outlets, so X takes its reference sense. If that sense runs against the real flow, stage 4's re-orientation fixes it (one re-orientation).

   The pipe directions follow from the stream senses.
4. **Directed solve.** Build the directed description: each pipe's `from` is its upstream end. Run the unchanged v1 `validate → solve` on it.
   - Any validation issue at this point is an `internal_error`, because stages 1–3 guarantee a valid directed system (with the outward search above).
   - The iteration uses real coil flows. If it reports `reverse_flow` on a pipe that belongs to a free stream, its sign changed between proxy and real flows. Re-run stage 3 with the coil flows of the failing iteration, then stage 4. Allow at most 2 re-orientations; after that, report `not_converged`.
   - **Provisional streams are decided here**, by v1's own checks on the real flows:
     - a positive flow keeps the provisional sense, and the drawing solves;
     - v1's `zero_flow` (|real flow| ≤ v1's ε) is returned as it is, because it is a true zero, as in v1 (unless the same pass also has a free-stream `reverse_flow`, whose re-orientation re-decides it);
     - a `reverse_flow` on it is a free-stream reversal and re-orients as above.
   - **Retry budget: unchanged** (at most 2 re-orientations). Provisional streams get no budget of their own. A wrong provisional sense costs one re-orientation, exactly like a proxy/real sign change. The re-run of stage 3 uses real coil flows, so the stream's sign there is its real sign. A stream that is provisional again on that run is a real zero, and stage 4 reports it as `zero_flow`.
   - Initial coil inlet temperature: v1 rule (the first upstream source), now evaluated on the directed graph.
5. **Results.** v1 results, plus `direction` on every pipe result, mapped back to the request's `a`/`b`. Warnings come from v1 (`mode_conflict` etc.), on the final directed graph.

### 15.2 Well-posedness

The system is well-posed, and the engine returns numbers, exactly when stages 1–4 produce no error. In words:
- every pipe end is connected;
- every connected part has a source;
- component ports never point against each other along a stream;
- the junction balance fixes every free and source stream uniquely (same rank rule as v1), with every source stream positive, and every free stream non-zero in the real flows (a free stream whose proxy flow is zero is decided by the real flows, stage 4);
- the outer iteration converges.

For a v1 document, stage 3 sets up v1's junction balance with some variables' signs flipped. The coil flows differ, though: stage 3 uses the proxies `Q / dT`, and v1's first pass uses `Q / |h(T_in) − h(T_in ∓ dT)|` at the seeded inlet temperature. The two differ by each coil's mean heat capacity, which varies by about 1.5% over the range. So each free stream's proxy flow either has the same sign as its v1 flow, has the opposite sign, or is exactly zero because the proxies cancel. Stage 4 settles the last two cases:
- **Opposite sign:** re-orientation (stage 4) re-runs stage 3 with real coil flows, which gives the v1 signs.
- **Proxy zero:** the stream is provisional (stage 3). The outward search (15.1) gives it a sense that keeps the directed system valid, and v1's checks on the real flows decide it. A wrong sense costs one re-orientation. Several provisional streams meeting at one junction (the hub in 15.1) still give per-pipe `zero_flow`, never `internal_error`.

So, apart from the source-stream exception below, **a v1 document that solved in v1 still solves**, through the v1 directed graph. Flows, temperatures and warnings are identical (relative 1e-12); after a re-orientation they agree to the outer iteration's convergence tolerance. A genuine zero still gives `zero_flow`, as in v1. A pipe that v1 rejected with `reverse_flow` because it was drawn backwards now solves, with `direction: "b_to_a"`.

Example (P2-T18):
- Boiler 180 °F, `B1.out → Ja`, `Ja → C1 → Jr`, `Ja → C2 → Jb → C3 → Jr`, `Jr → B1.in`, and a free cross pipe X between Ja and Jb.
- C1 is 60000 BTU/hr at 20 °F, C2 is 40000 at 20 °F and C3 is 80000 at 40 °F. Both proxies are 2000, so X's proxy flow is exactly zero.
- v1 solves this drawing with X = 4.6408 lb/hr from Ja to Jb, and so does stage 4.
- Genuine zero: with C3 = 40000 at 20 °F instead, v1's first-pass real flows cancel as well, because both coils are seeded at the 180 °F supply. v1 and stage 4 both report `zero_flow` on X.

**Remaining exception (documented, Q-P2-7):** source streams are still judged on proxy flows at stage 3. A source stream whose proxy flow is zero or negative while its real flow is positive is rejected (`zero_flow` or `reverse_flow`), although v1 solved it. This needs a boiler or chiller whose flow is a near-exact cancellation of coil flows, for example a second boiler used as the cross pipe X in the example above. v1 solves that drawing with 4.6408 lb/hr through the second boiler; stage 3 reports `zero_flow` on its pipes.

### 15.3 Why connectivity is enough for `no_source`

Suppose every pipe flow is non-zero. Stage 3 checks this for coil and source streams, and stage 4's v1 sign check covers every stream, provisional ones included, before any temperatures are computed. Let R be everything reachable downstream from the sources (with the sources included), and U the rest. By definition, no pipe carries flow from R into U. Mass conservation over U then means no pipe carries flow from U into R either. Every pipe has non-zero flow, so there are no pipes between R and U, and U is a separate connected part. So, once zero flows are excluded, "every object is downstream of a source" (v1 section 4.1) is the same as "every connected part has a source". The thermal matrix stays non-singular for the same reason as in v1 (section 4.3).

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
engine/src/orient.rs           NEW: stages 1–3 (section 15)                                      (P2-T3; proxy zeros P2-T18)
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
| Q-P2-7 | Proxy zeros on **source** streams (section 15.2, remaining exception). P2-T18 lets real flows decide only free streams with a zero proxy flow, as approved. Should the same deferral cover source streams, which are still judged on proxies at stage 3 (zero → `zero_flow`, negative → `reverse_flow`)? | No for now: it stays a documented exception. It needs a boiler or chiller whose flow is a near-exact cancellation of coil flows. Covering it would also need a second rule, because a source stream's sense is fixed by its components and cannot be chosen by the outward search. A later card can add it if the owner wants it. |

Risks:
- **Main is not owner-usable mid-phase.** After P2-T9 merges, main has the new editor core but no drag, nudge or pipe drawing until wave 5 lands (P2-T10–T13). The owner should keep using `release/v1` until P2-T17 is merged. The PR descriptions of P2-T9…T13 say so.
- **P2-T9 is the largest card** (store, canvas shell, consumers, removals). Mitigation: all logic is already written and tested in P2-T5–T8; T9 is wiring, and its acceptance criteria are deliberately "nothing regressed except the listed interim gaps". Flag `hotspot: ui/src/store.ts` if any later card needs to touch it.
- **React Flow interactions with our pointer handlers** (d3-zoom capturing events, `ViewportPortal` above nodes). Mitigation: React Flow's interactive features are all off (16.1). P2-T9's tester verifies in a real browser that left-drag, click and wheel reach our handlers and that middle-drag pans.
- **Proxy-flow orientation versus real flows** (section 15.1, stages 3–4). A free stream's sign could differ between `Q/dT` proxies and real flows only when that stream carries a tiny fraction of the flow. Mitigation: the re-orientation loop, plus a test that builds such a near-balanced cross-connection. Where the proxies cancel exactly (proxy zero), P2-T18 makes the free stream provisional and lets the real flows decide. Source streams remain an exception (Q-P2-7).
- **Inspector drafts after undo** show stale strings unless re-keyed. Mitigation: the `revision` counter (16.2); P2-T15 keys `Details` on `id + revision`.
- **v1 engine tests whose expectations change** (drawn-backwards `reverse_flow`, `invalid_port` for `from` on an `in` port): P2-T3 updates them and must list every changed expectation, with the reason, in the PR.
- **Performance**: whole-document snapshots and O(segments²) crossing detection are fine for hundreds of objects. P2-T14 adds a 500-pipe crossing test with a time budget (< 50 ms in jsdom).

---

## 20. Phase 2 task list

Legend:
- **[OWNER APPROVAL BEFORE MERGE]** marks a task with a real reason to wait for the owner. Only P2-T1 has one: it fixes the v2 file format that every saved drawing and downloaded file will use, so changing it after merge means another migration.
- P2-T3 changes solver semantics, but those semantics are fully specified here, and the owner approves them by approving this plan. The same holds for P2-T18 (the section 15.1 proxy-zero amendment, approved by the owner on 2026-12-03).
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
| 8 | P2-T18 | engine follow-up (section 15.1 amendment). Engine files only, and every other task is merged, so nothing can conflict. |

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

### P2-T18: Engine: proxy-zero streams decided by real flows
- **Depends on:** P2-T3
- **Build:** the section 15.1 amendment (owner-approved 2026-12-03, "option B" from PR #26):
  - **Stage 3** (`Topology::orient` in `orient.rs`): a free stream with |flow| ≤ ε is provisional, not `zero_flow`. Coil and source streams keep the old rule (`zero_flow` / `reverse_flow`). ε stays `ZERO_FLOW_FACTOR` × max(1, largest coil flow of this run).
  - **Provisional sense:** the outward search of 15.1 (owner-approved 2026-12-03 as "option A" on PR #37; it replaces the reachability-only repair of the first round). The reach rule, the search loop and the both-ends-reached reference sense are specified there. Every tie-break uses ids (15.4). Stage 4's directed system must pass v1 validation for every drawing that passes stages 1–3, including several provisional streams meeting at one junction.
  - **Stage 4** (`lib.rs`): no new control flow is expected. A v1 `zero_flow` on a provisional stream is returned. A `reverse_flow` on it goes through the existing free-stream re-orientation. `MAX_REORIENTATIONS` stays 2.
  - Update the doc comments in `orient.rs` and `lib.rs` (the module comment still says stage 3 reports `zero_flow`).
  - No change to the v1 core (`flow.rs`, `solve.rs`, `validate.rs`, `graph.rs`, `thermal.rs`), result types, schemas, SCHEMA.md, API or UI.
- **Files:** `engine/src/orient.rs`, `engine/src/lib.rs`, `engine/tests/direction.rs`, `engine/tests/orient.rs`. Tester evidence goes under `docs/tasks/<card>/`. No existing test expectation may change. If one has to, stop and flag it on the card, because that means the amendment broke something it was meant to keep.
- **Drawings used below** (v2, built with the `reviewer_parts` helpers already in `direction.rs`):
  - **R (reviewer example):** boiler B1 at 180 °F. Pipes `B1.out → Ja`, `Ja → C1.in`, `C1.out → Jr`, `Ja → C2.in`, `C2.out → Jb`, `Jr → B1.in`, `Jb → C3.in`, `C3.out → Jr`, and the free pipe X between Ja and Jb. C1 is 60000 BTU/hr at 20 °F, C2 is 40000 BTU/hr at 20 °F and C3 is 80000 BTU/hr at 40 °F, all heating. Both proxies are 2000 lb/hr, so X's proxy flow is exactly 0.
  - **R0 (genuine zero):** R with C3 = 40000 BTU/hr at 20 °F.
  - **H (hung loop):** boiler B1 at 180 °F; `B1.out → J2`, `J2 → C1.in` (60000 at 20 °F), `C1.out → B1.in`; a coil loop `J1 → CA.in`, `CA.out → CB.in`, `CB.out → J1` (both 10000 at 20 °F); and X between J1 and J2. Variant H′ swaps the two junction ids, so the loop junction has the larger id.
  - **Z (hub):** for i = 1, 2, 3, a separate loop with boiler Bi at 180 °F: `Bi.out → Ji`, `Ji → Ci.in`, `Ci.out → Bi.in` (each Ci 60000 BTU/hr at 20 °F, heating); plus a hub junction `JZ` and free pipes X1, X2, X3, where Xi joins Ji and JZ. All three X flows are exactly zero. In Z the hub id `JZ` sorts after every other junction id. Variants: Z′ renames the hub `J0` (sorts first) and Z″ renames it `J2b` (sorts between J2 and J3).
- **Acceptance criteria:**
  1. **v1 compatibility (the owner's example).** R, as a v2 document and as a v1 document, with X drawn Ja → Jb and drawn Jb → Ja:
     - gives `status: ok`;
     - X's `mass_flow_lb_hr` is 4.640771319312989 within relative 1e-7 (the value the v1 pipeline gave for R drawn Ja → Jb, measured on the P2-T2 engine);
     - X's water runs from Ja to Jb (`direction` is `a_to_b` when drawn Ja → Jb, and `b_to_a` when drawn Jb → Ja);
     - `calculate_traced` reports 0 re-orientations;
     - conservation (T6 criterion 4) holds;
     - both drawings give identical numbers (relative 1e-12).

     Before this task, every one of these returns `zero_flow` on X.
  2. **Wrong provisional sense.** R with junction Ja renamed `Jc`, so the reference sense (Jb → Jc) runs against the flow:
     - gives `status: ok`;
     - X is 4.640771319312989 lb/hr within relative 1e-7, running from Jc to Jb;
     - `calculate_traced` reports exactly 1 re-orientation.
  3. **Genuine zero.** R0, with X drawn either way and as v1 and v2:
     - gives `status: invalid` with exactly one error, `zero_flow` on X, and empty `results`, as v1 did;
     - 0 re-orientations.

     The existing zero-flow tests pass unchanged: `zero_flow_on_a_balanced_free_pipe` (`orient.rs`), `a_cross_connection_with_equal_coil_flows_carries_no_flow` and `a_free_reversal_does_not_leak_next_to_an_unrelated_zero_flow` (`direction.rs`), and `balanced_cross_connection_reports_zero_flow_on_x_only` (`api/tests`).
  4. **Outward search.** H and H′, with X drawn either way:
     - each gives exactly one error, `zero_flow` on X;
     - never `no_source` and never `internal_error`;
     - 0 re-orientations.

     **Hub regression.** Z, Z′ and Z″, as v2 documents, each with every Xi drawn Ji → hub and drawn hub → Ji, and Z also as a v1 document:
     - each gives `status: invalid` with exactly three errors, `zero_flow` on X1, X2 and X3, and empty `results` (main before this task gives the same);
     - never `internal_error`, `node_no_outlet`, `node_no_inlet` or `no_source`;
     - 0 re-orientations.
  5. **Source streams unchanged (Q-P2-7).** R with X replaced by a second boiler B2 at 180 °F (`Ja → B2.in`, `B2.out → Jb`) still gives `zero_flow` on B2's two pipes at stage 3. A source stream forced backwards still gives `reverse_flow` with its sources in `related_ids`.
  6. **Determinism (15.4).** R, R0, H and Z are added to the existing record-order harness (`random_record_orders_and_end_swaps_give_bit_identical_results`, or a sibling over the same 60 seeded shuffles and end swaps):
     - R's serialized results are bit-identical across all shuffles;
     - R0's, H's and Z's error lists are identical across all shuffles.
  7. Every existing engine and API test passes with no expectation edits. `cargo fmt --check` and `cargo clippy -D warnings` are clean. `ci` and `portability (windows)` are green on the PR's exact head.
- **Tests required:**
  - in `direction.rs`: criteria 1–6, through the public API (`calculate`, `calculate_json`, `calculate_traced`);
  - in `orient.rs`: one test per new stage-3 outcome, through the public API: R is not rejected at stage 3; a proxy-zero free stream next to a genuine stage-3 error (for example `flow_conflict` elsewhere) still returns only the stage-3 error; H′ is oriented by the outward search, so no `no_source` appears; Z is oriented by the outward search, so stage 4 sees a valid directed system and no `internal_error` appears.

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
| P2-9 engine direction | P2-T2, P2-T3, P2-T14, P2-T18 (proxy zeros, v1 compatibility) | P2-T14, P2-T18 (live API) |
| P2-10 v1 drawing conversion | P2-T5, P2-T2, P2-T16 | P2-T16 |
| P2-11 themes and colours | P2-T4, P2-T15 | P2-T4, P2-T15 |
| P2-12 tests, CI, guide | all; section 18 | P2-T17 |
