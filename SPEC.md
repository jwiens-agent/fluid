# SPEC: fluid, a web-based hydronic system design tool

## Problem
Sizing flows in a hydronic system is done by hand or in spreadsheets, and the drawing is separate from the calculation. Users need to draw a system and see flow rates and temperatures computed from it.

## Users
HVAC and mechanical designers and engineers doing early-stage hydronic design.

## Goals (v1 MVP)
1. A browser app with a grid canvas. The user places components and connects them with pipes. Placement and pipe vertices snap to the grid.
2. Components: chiller, boiler, coil.
3. The drawing is the primary interface. It is serialized to a JSON "system description" that is the only input to the calculation engine.
4. A separate calculation engine (Rust, exposed as an HTTP API) takes the system description and returns flow and temperature results. The UI displays results on the drawing.
5. Save and load the drawing in browser localStorage.
6. Runs locally (no hosted deployment).

## Components and inputs
- **Coil**: inputs are load (BTU/hr), design dT (F) and mode (heating or cooling). The coil is the starting point of the calculation. Its mass flow is derived from load and dT. Output: mass flow, volumetric flow (GPM at its inlet temperature), inlet and outlet temperature.
  - Outlet temperature = inlet temperature - dT (heating) or + dT (cooling).
- **Boiler**: input is supply water temperature (F). Outputs: total mass flow, GPM at supply temperature, return (inlet) temperature, total load.
- **Chiller**: same as the boiler, with a chilled-water supply temperature.
- **Pipe node / junction**: where pipes converge or diverge. Not a user-sized object in v1. Flows are summed and converging streams are mixed.
- Fluid: water only. Units: US customary (BTU/hr, F, GPM, lb/hr).

## Calculation rules
The engine must not assume a topology. It works on a generic directed graph of components, pipe nodes and pipes, with these rules:
1. Sources (boiler, chiller) fix the temperature of the stream leaving them.
2. Coils fix their own mass flow: m = Q / (cp(T) * dT), with cp evaluated from water properties at the coil's inlet temperature (mean temperature across the coil is an acceptable refinement, to be decided by the architect and documented).
3. Mass flow is conserved at every node. Flow is calculated in mass terms (lb/hr) everywhere. The simplified GPM = Q / (500 * dT) formula is NOT used.
4. At converging junctions the mixed temperature comes from an energy balance: T_mix is from the mass-flow-weighted enthalpy of the inlet streams. At diverging junctions the temperature is unchanged.
5. Volumetric flow (GPM) at any point = mass flow / density(T at that point). Water density and specific heat are temperature-dependent (a documented correlation, valid over at least 32-250 F).
6. Pipe direction defines flow direction. The engine supports any connection arrangement that is well-posed. The cycle through a source is broken at the source, since the source fixes its outlet temperature.
7. Invalid or unsupported systems (unconnected ports, a coil with no source, dT <= 0, a stream with no path to a source, ambiguous or unsupported arrangements) return clear, per-object errors, not wrong numbers.
8. v1 reports flow and temperature only. No pipe sizing, no pressure drop, no pump or control logic.

v1 acceptance scenario: one source, supply and return piping, several coils in parallel. The engine's rules must also hold for other arrangements (for example two sources, series coils) where they are well-posed, and these are covered by engine tests.

## System description (JSON)
- Versioned schema (`version` field). Contains `components` (id, type, parameters, canvas position), `nodes` (junctions), and `pipes` (from port to port).
- The schema is documented, with a JSON Schema or equivalent, and is the contract between UI and engine.
- Results are returned as JSON keyed by object id, plus a list of errors.
- One-way in v1: canvas to JSON to engine. Editing the JSON to change the canvas is out of scope. A read-only JSON view in the UI is in scope.

## Technology (decided with owner, details are for the architect)
- Frontend: TypeScript, React, an established node-graph/canvas library (React Flow / xyflow is the proposed default, with grid snapping), bundled with Vite.
- Engine: Rust, exposed through a local HTTP API (for example axum). It is a library crate with an API binary on top, so it can be tested without HTTP.
- Everything runs locally. Document how to start both.

## Acceptance criteria
1. The user can place a chiller, boiler and coil on a snapping grid, move them, delete them, and connect ports with pipes.
2. Component inputs can be edited in the UI and are validated (numeric, positive where required).
3. The UI shows the JSON system description for the current drawing.
4. A "Calculate" action sends the description to the engine API and shows mass flow, GPM, and temperatures on the components and pipes.
5. For a boiler with supply 180 F and three coils in parallel with different loads and dTs, results match an independent hand or spreadsheet calculation (mass-flow based, temperature-dependent properties) within 0.5%.
6. Mixing at a converging junction is verified by test against a hand-computed energy balance.
7. Invalid systems produce readable errors attached to the offending objects.
8. The drawing saves to and loads from localStorage and survives a reload.
9. Engine has unit tests for property functions, mixing, conservation, topology-agnostic cases and error cases. UI has tests for serialization. CI runs both. Owner guide explains how to run the app.

## Constraints
- 16 GB machine. Local run only. Water only. US units.
- Engine must have no dependency on the UI. UI must have no calculation logic beyond display formatting.

## Out of scope for v1
Pipe sizing, pressure drop, pumps, valves, controls, glycol, SI units, other component types, JSON-to-canvas editing, user accounts, cloud storage, hosting, export to PDF/CAD.

## Open questions
1. Water property correlation: architect to choose and document (candidate: IAPWS-based fit) and state accuracy.
2. Should a coil's mode (heating/cooling) be set by the user, or checked against its source type? Spec assumes user-set, with a warning if it conflicts with the source type feeding it.
3. Should a loop containing both a boiler and a chiller be allowed in v1? Spec assumes the engine allows it if well-posed, and the UI does not block it.
