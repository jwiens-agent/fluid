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
6. Pipe direction defines flow direction (v1; superseded in Phase 2, see below). The engine supports any connection arrangement that is well-posed. The cycle through a source is broken at the source, since the source fixes its outlet temperature.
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

---

# Phase 2: editing and pipe drawing

v1 is complete (T1-T13). Phase 2 comes from the owner's hands-on test of v1. It is mostly UI work, plus one engine and schema change: pipes stop carrying a direction. Everything in v1 above still applies unless this section changes it.

## Problem
Drawing a system in v1 is slow and error-prone. The window layout does not follow the browser size. There is no copy, paste or undo. Only one object can be selected at a time. Arrow-key nudging sometimes moves the wrong way. Pipes are drawn by dragging between connectors, have no bends, and must be drawn in the flow direction. Pipes are hard to see on a dark canvas.

## Goals
1. **Responsive layout.** The app fills the browser window. The canvas, grid and side panels resize live as the window changes.
2. **Keyboard shortcuts.** Copy, cut, paste, undo and redo with the usual shortcuts.
3. **Multi-select.** Ctrl+click and box selection pick several objects; Shift+click removes from the selection.
4. **Reliable nudging.** Arrow keys always move the selection one grid step in the arrow's direction.
5. **New pipe tool.** Pipes are drawn click by click with a persistent Pipe tool, with horizontal and vertical segments, automatic junctions where a pipe lands on another pipe, and visible breaks where pipes cross without connecting.
6. **Direction-free pipes.** Pipes have no drawn direction. Flow direction comes only from component connectors (`in`/`out`) and flow balance at junctions, and the engine works it out.
7. **Themes and colours.** Light and dark modes that follow the browser, with a manual switch. Pipes and components can be recoloured; pipes default to white in dark mode.
8. **Place by pointer.** A new component follows the mouse until a click places it.
9. **Complete drawing data.** Grid positions for components, junctions and every pipe route are saved, so a drawing saves and loads exactly, including to and from a file.

## Requirements

### R1. Responsive layout
- The app fills the browser window with no page scrollbars. Resizing the window resizes the canvas and panels live; the visible drawing does not jump.
- The layout stays usable down to a 1024 x 640 window.

### R2. Shortcuts (Ctrl on Windows/Linux; Cmd also works on macOS)
- **Copy** (Ctrl/Cmd+C), **cut** (Ctrl/Cmd+X), **paste** (Ctrl/Cmd+V).
  - Copy and cut take the **selected components only**. Junctions and pipes in the selection are not copied. Cut removes the copied components the same way Delete does (their attached pipes go too).
  - Paste creates new components exactly as if they were placed from the palette: each gets the next free ID for its type (`B<n>`, `CH<n>`, `C<n>`), and copies the original's parameters, name and colour.
  - Pasted components keep their positions relative to each other. The group is centred on the **grid point nearest the mouse pointer** (or the centre of the visible canvas if the pointer is not over it). Pasted components are not connected to anything, and become the new selection.
  - The clipboard is internal to the app. Pasting repeatedly creates more copies.
- **Undo** (Ctrl/Cmd+Z) and **redo** (Ctrl/Cmd+Y, and Ctrl/Cmd+Shift+Z).
  - Every change to the drawing is one undo step: add, delete, move (a whole drag or one nudge), pipe drawing (one finished pipe, including any junctions and pipe splits it caused), paste, cut, Inspector edits (one committed field change) and colour changes.
  - Selection changes, theme changes, zoom and pan are not undo steps.
  - At least 100 steps. History is not kept across page reloads. A new change after an undo clears the redo history.
- While a text field has focus, these keys keep their normal text-editing behaviour and do not act on the drawing.

### R3. Selection
- Click selects one object and clears the rest. Click on empty canvas clears the selection.
- **Ctrl/Cmd+click** adds an object to the selection. **Shift+click** removes an object from the selection.
- **Box selection:** left-drag on empty canvas draws a selection box. Objects inside the box are selected (the architect decides fully vs partly inside and documents it). Ctrl/Cmd+drag adds to the current selection.
- **Panning moves to the middle mouse button** (middle-drag). Scroll-wheel zoom is unchanged.
- Delete, drag-move, nudge, copy and cut act on the whole selection. The Inspector edits one object; with several selected it shows how many are selected (the colour control works on all of them, see R7).

### R4. Nudging (bug fix)
- With a selection and focus on the canvas, each arrow key press moves every selected component and junction exactly one grid step (20 px) in that arrow's direction, at any zoom level, every time. Attached pipes follow. Arrow keys do not scroll the page.
- The cause of the current unreliable behaviour is found and covered by a regression test.

### R5. Pipe tool
- **Pipe button** in the palette, used like adding a component. It stays active, and visibly highlighted, until the user turns it off. Choosing a component from the palette also turns it off.
- **Drawing a pipe** (all points snap to the grid; every segment is horizontal or vertical):
  - The first click starts a pipe. It can be on a free component connector, on an existing pipe, on a junction, or on empty grid.
  - Each following click on **empty grid** adds a bend point. While drawing, a preview follows the pointer. If the pointer is not in line with the last point, the preview shows an L-shaped route, and the click adds both segments.
  - A click on a **component connector**, **junction** or **existing pipe** ends the pipe there. The tool stays on for the next pipe.
  - **Esc** while drawing ends the pipe at the last placed point, leaving an **open end**. If no segment has been placed yet, Esc draws nothing.
  - **Esc** with no pipe in progress turns the Pipe tool off.
- **Landing on an existing pipe** (starting or ending a pipe on it) creates a new junction at that grid point. The existing pipe is split into two pipes at the junction, both keeping its colour. New junction and pipe IDs follow the normal sequence.
- **Crossing is not connecting.** A pipe segment that passes over another pipe without a click there does **not** connect to it. Where two pipes cross without a junction, one of them is drawn with a short line break (a gap or hop), so it is clear they are not connected.
- **Connectors take one pipe each** (unchanged). Clicking a connector that already has a pipe is refused with a visible message.
- **Open ends** are allowed in the drawing, are saved, and show as an error on that pipe (in the canvas and the Issues panel) until connected. The engine reports them like other invalid-system errors.
- The v1 way of making pipes (dragging from one connector to another without the tool) is removed, so there is one way to draw pipes.
- **Moving components** keeps their pipes attached and still horizontal and vertical. The architect decides the re-routing rule.
- **Pipe segments are selectable and draggable.** Each straight section of a pipe can be clicked to select it (it is highlighted; the Inspector shows its pipe, and Delete removes the whole pipe).
  - Dragging a segment moves it sideways (a horizontal segment moves up or down, a vertical one left or right), snapped to the grid.
  - The neighbouring segments stretch or shrink automatically so the pipe stays connected and every segment stays horizontal or vertical.
  - Pipe ends on a connector or junction stay where they are; if the dragged segment touches one, a short new segment (jog) is added so the end stays attached. Open ends move with the segment.
  - Segments that end up with zero length are removed. Dragging a segment never connects it to anything it passes over.
  - One segment drag is one undo step.
- Pipe bend points are saved in the drawing (UI-only, like positions; the engine ignores them).

### R6. Direction-free pipes (engine and schema)
- A pipe connects two ends with no from/to meaning. Each end is a component port, a junction, or open.
- The engine determines flow direction in every pipe from the component connectors (flow leaves an `out` port and enters an `in` port) and mass balance at junctions. Results report each pipe's mass flow, GPM and temperature, and the direction found. After calculation the canvas shows the flow direction on each pipe (for example an arrow). Before calculation, pipes show no direction arrows.
- Arrangements whose direction cannot be determined, or that are contradictory (for example a pipe joining two `out` ports, or a junction that only receives flow), return clear per-object errors, not wrong numbers. All v1 engine rules (mass flow based, enthalpy mixing, sources fix supply temperature, coils fix flow) are unchanged.
- The system description gets a new schema version. Drawings saved by v1 (in localStorage or as JSON) load automatically and convert to the new format with no user action.
- The v1 acceptance results (AC5, AC6) must still hold for the same systems drawn with direction-free pipes.

### R7. Themes and colours
- **Light and dark mode.** The app follows the browser or OS setting by default. A switch at the top of the app offers System, Light and Dark; the choice is remembered across reloads.
- Every part of the UI is readable in both modes: canvas, grid, components, pipes, connectors, labels, result and error overlays, panels and dialogs.
- **Colours.** Each pipe and each component can be given a colour from the Inspector. With several objects selected, one colour can be applied to all of them. A "default" option returns an object to the theme default.
- **Pipe default colour** is white in dark mode and near-black in light mode (owner confirmed).
- Colours are saved in the drawing (UI-only; the engine ignores them) and survive reload.
- Selection highlights and error outlines stay clearly visible whatever colour is chosen.

### R8. Placing components
- Choosing a component in the palette attaches a preview of it to the mouse pointer. It follows the pointer, snapped to the grid, until a single click on the canvas places it there.
- One palette choice places one component. Esc (or choosing another palette item) cancels without placing anything. Placing is one undo step.
- Choosing a component turns the Pipe tool off, and choosing the Pipe tool cancels a pending placement.

### R9. Complete drawing data (grid positions)
- The system description stores **grid coordinates** (integer grid steps, not pixels) for every component and junction, and for every point of every pipe's route (both ends and all bend points). Together with ids, parameters, names and colours, this is the complete drawing: nothing about the drawing is kept only in the browser's view state.
- Saving and loading (browser storage, as in v1) restores the drawing **exactly**: same objects, same positions, same pipe routes, same colours.
- **Save to file and Open file.** The drawing menu can download the current drawing as a `.json` file (the system description) and open such a file, replacing the current drawing after a confirmation. An invalid file is refused with a readable message and leaves the current drawing untouched.
- Drawings saved by v1 (pixel positions, no pipe routes) convert automatically: positions are converted to grid coordinates, and each pipe gets a simple horizontal/vertical route.
- The engine ignores all geometry, as in v1.

## Acceptance criteria (Phase 2)
P2-1. Resizing the browser window between 1024 x 640 and full screen resizes the canvas and panels live, with no page scrollbars and no jump of the drawing.
P2-2. Copy, cut and paste work as in R2: pasted components get the next IDs for their type, keep their parameters, name and colour, keep their relative layout, and are centred on the grid point nearest the pointer. Cmd works on macOS.
P2-3. Undo and redo step back and forward through each kind of change listed in R2, and return the drawing (including the JSON view) to exactly its earlier state.
P2-4. Ctrl/Cmd+click adds, Shift+click removes, and box selection selects objects in the box. Middle-drag pans. Delete, move, nudge, copy and cut act on the whole selection.
P2-5. Arrow keys move the selection exactly one grid step in the pressed direction, in 100 consecutive mixed presses at several zoom levels, with no wrong-direction moves.
P2-6. With the Pipe tool, the user can draw the v1 AC5 system (a boiler and three parallel coils) using only clicks: bends on empty grid, pipes ending on connectors, and junctions created automatically by landing on pipes. Calculate gives the same results as v1 AC5, within 0.5%.
P2-7. Two pipes drawn across each other without a click at the crossing are not connected (no junction, separate in the JSON), and the crossing shows a line break. A pipe ended on another pipe creates exactly one junction and splits that pipe in two.
P2-8. Esc during drawing leaves a pipe with an open end, shown as an error until connected. Esc with no pipe in progress turns the Pipe tool off.
P2-8a. Any straight pipe segment can be selected and dragged sideways on the grid. Adjacent segments update so the pipe stays connected and horizontal/vertical, connector and junction ends stay attached, and undo restores the previous route.
P2-9. The engine finds flow direction with no drawn direction: the v1 engine acceptance and topology tests pass with direction-free pipes, including pipes drawn "backwards". Indeterminate or contradictory arrangements produce per-object errors. The canvas shows each pipe's computed direction after Calculate.
P2-10. A drawing saved by v1 loads, converts automatically and calculates the same results.
P2-8b. Choosing a component from the palette makes it follow the pointer on the grid; one click places it there; Esc cancels with nothing placed.
P2-8c. A drawing with components, junctions, bent pipes, open ends and custom colours, saved to a file and opened again (and separately saved to browser storage and reloaded), is identical: the JSON is equal and every object and pipe route is in the same grid position. Every position in the JSON is an integer grid coordinate.
P2-11. The theme follows the browser setting by default, the manual switch overrides it and is remembered, and all UI elements are readable in both modes. Pipes default to white in dark mode. Colours set on pipes and components are saved and survive reload.
P2-12. Unit tests cover the new store operations (selection, clipboard, undo/redo, pipe tool geometry, segment dragging, junction splitting, placement, file save/open, migration) and the engine direction solve. Real-browser checks by the tester cover P2-1 to P2-8c and P2-11. CI (Linux `ci` and macOS/Windows `portability`) is green. The owner guide is updated.

## Constraints
- All v1 constraints apply. The UI still has no calculation logic beyond display formatting: flow direction comes from the engine.
- No new heavy dependencies without the architect's justification in the plan.

## Out of scope for Phase 2
Dragging individual bend points (segments are dragged instead, see R5), pipe labels, diagonal pipes, copying pipes and junctions, a system clipboard shared with other apps, editing the drawing by typing in the JSON view, undo history across reloads, and everything listed as out of scope for v1.

## Open questions (Phase 2)
None. Resolved with the owner: pipes default to near-black in light mode; pipe routes are edited by dragging individual straight segments.

## Release note
The complete v1 is preserved on branch `release/v1` (commit 5c64a26) before any Phase 2 change lands on main.

# Phase 3: connector layout and multi-object editing

Phase 2 is complete (P2-T1 to P2-T17). Phase 3 comes from the owner's hands-on test of Phase 2. It is UI work only: the engine and its calculation rules do not change. Everything in v1 and Phase 2 above still applies unless this section changes it.

## Problem
- Selected pipe segments do not behave like the rest of a selection. They cannot be nudged with the arrow keys. With several segments selected, pressing one to drag it drops the others from the selection.
- Every component has its connectors in the same place (`in` on the left, `out` on the right), and nothing on the canvas shows which connector is which. Real layouts need connectors on other sides.
- With several components of the same type selected, the Inspector offers only colour and Delete. Each component's parameters must be edited one at a time.

## Goals
1. **Segments are part of the selection.** Nudging and dragging move selected pipe segments together with everything else that is selected.
2. **Connector markers.** Each connector shows whether it is the inlet or the outlet.
3. **Connector layout options.** For each boiler, chiller and coil the user can swap the inlet and outlet, put the connectors on opposite sides or the same side, and choose which side or sides.
4. **Multi-edit.** With several components of the same type selected, Inspector edits apply to all of them.

## Requirements

### R10. Pipe segments in the selection (bug fix)
- Selected pipe segments are part of the selection like components and junctions. **Ctrl/Cmd+click** on a segment adds it to the selection and **Shift+click** removes it (R3).
- **Dragging:** pressing on any selected object (component, junction or segment) and dragging moves the **whole selection**. It does not reduce the selection to the pressed object. A press and release without movement still selects only that object (R3). This applies to several selected segments, on the same pipe or on different pipes.
- **Nudging:** the arrow keys move selected segments as well as selected components and junctions, one grid step per press (R4).
- A segment can only move sideways (R5): a horizontal segment moves up or down, a vertical one left or right. A drag or arrow press moves each selected segment by the part of the movement across it. The part along its length is ignored for that segment. For example, Right moves a selected vertical segment one step right and leaves a selected horizontal segment where it is.
- Segment moves follow the Phase 2 rules (R5): neighbouring segments stretch or shrink, ends on connectors and junctions stay attached (with jogs added where needed), zero-length segments are removed, and a move never connects a pipe to anything it passes over.
- When a pipe moves because objects at its ends move, and one of its segments is also selected, the result is a single consistent route. Nothing is moved twice and the route does not break. The architect defines the rule.
- One whole drag, or one arrow press, is one undo step, whatever the selection contains. A move that would make the drawing invalid is refused as a whole (as in Phase 2), with the existing notice.
- Moving two selected junctions still carries the pipe section between them along (unchanged).

### R11. Connector markers
- Every component connector shows a small **triangle**. On the `in` connector it points **into** the component, and on the `out` connector it points **out** of it.
- The markers follow the connector layout (R12). They show on the canvas and on the placement preview (R8), in both themes and with any component colour, at every zoom level where the connectors are shown.

### R12. Connector layout options (boilers, chillers and coils)
- The Inspector has a **Connectors** group for each boiler, chiller and coil, with three controls:
  1. **"Switch in/out"**, one checkbox.
  2. **Arrangement:** two selectable pictures. One shows a box with both connector dots on **opposite sides**, the other shows a box with both dots on the **same side**. Exactly one is selected.
  3. **Sides:** a set of selectable pictures that depends on the arrangement. Exactly one is selected.
     - **Opposite sides:** two pictures, **horizontal** (connectors on the left and right ends) and **vertical** (connectors on the top and bottom).
     - **Same side:** four pictures, one for each side: **top, right, bottom, left**.
- The pictures show the actual result, including which dot is `in` and which is `out` (using the R11 triangles), and update when "Switch in/out" changes.
- **The component box stays 4 x 2 grid cells** in every layout. Vertical connectors sit on the long top and bottom sides. On the same side, the two connectors sit on two distinct grid points on that side. The architect fixes the exact grid points, and every one is a grid point.
- **Default** (new components, and every existing drawing): opposite sides, horizontal, not switched. This is the Phase 2 layout: `in` on the left, `out` on the right.
- Without the switch, `in` is the left or upper connector of the pair. "Switch in/out" swaps the two.
- **Pipes when the layout changes:**
  - **Switch in/out** does not move any connector spot. Pipes stay attached where they are and now belong to the other role (a pipe on the left connector stays on the left connector, which is now `out`).
  - **Arrangement or side changes** move connector spots. For each connector whose spot moves, the pipe section touching that connector (the end segment of the attached pipe) is **deleted**. The rest of that pipe stays, with an open end where the section was removed, and shows as an error until it is reconnected (R5). If the attached pipe has only one segment, the whole pipe is removed. Pipes on connectors whose spot does not move are untouched.
  - A notice says how many pipe sections were removed. The layout change and the removals together are **one undo step**.
- The layout options are drawing data, like positions and colours. They are saved and loaded with the drawing (browser storage and file), copied by copy and paste, and **ignored by the engine**. Drawings saved before Phase 3 (v2, and v1 through the existing conversion) open unchanged, with the default layout. The architect decides whether this needs a new schema version or an optional field.
- Everything that uses connector positions follows the layout: pipe drawing and ending on connectors, moving components with attached pipes, crossing breaks and open-end markers, the placement preview, and hit testing.
- Junctions have no connector options.

### R13. Editing several components at once
- When the selection contains **only components, all of the same type** (for example three coils), the Inspector shows that type's parameter fields and the R12 Connectors group, plus colour and Delete as now.
  - A field shows its value when all selected components have the same value, and shows **"mixed"** (empty) when they differ.
  - Committing a field sets that value on **every** selected component, as **one undo step**. Fields that were not edited keep each component's own value.
  - Validation is the same as for one component. An invalid value is never committed (the v1 draft rule), and Calculate stays disabled while one is pending.
  - The name and id are not edited in this view.
- When the selection mixes types, or includes junctions or pipes, the Inspector stays as in Phase 2: the count, colour and Delete only.

## Acceptance criteria (Phase 3)
P3-1. With two or more pipe segments selected (on one pipe and on different pipes, with and without components and junctions), pressing any selected object and dragging moves the whole selection. The selection is unchanged afterwards. A click without movement selects only the clicked object.
P3-2. Arrow keys move selected segments one grid step across their length, together with any selected components and junctions. Presses along a segment's length leave that segment in place. Routes stay connected, horizontal and vertical. Each press and each drag is one undo step, and undo restores the previous drawing exactly.
P3-3. Every connector shows a triangle pointing in (for `in`) or out (for `out`). This holds for all eight layouts (two opposite, four same-side, each switched or not), in both themes and on the placement preview.
P3-4. The Connectors group offers "Switch in/out", the two arrangement pictures and the matching side pictures (two or four). The pictures show the current choice and update with the switch. Every combination places both connectors on distinct grid points on the 4 x 2 box as documented.
P3-5. Switching in/out keeps every pipe attached at the same spot. Changing arrangement or side removes only the end sections at moved connectors, leaves open ends that show as errors, shows a notice with the count, and is undone in one step.
P3-6. A drawing using all layouts, saved to a file and to browser storage and reopened, is identical (JSON equal). Copy and paste keep the layout. A Phase 2 drawing opens unchanged with the default layout. Calculate results do not depend on the layout: the AC5 system drawn with non-default layouts gives the same results as the default.
P3-7. With several components of one type selected, every field and the Connectors group show shared values or "mixed". One committed edit changes all of them in one undo step, and invalid values are refused as for one component. With mixed types, or with junctions or pipes in the selection, only the count, colour and Delete are shown.
P3-8. Unit tests cover the new selection and move rules, the connector geometry for every layout, the pipe-section removal, persistence and multi-edit. Real-browser checks by the tester cover P3-1 to P3-7. CI (`ci` and `portability (windows)`) is green. The owner guide is updated.

## Constraints
- All v1 and Phase 2 constraints apply. No change to engine calculation or results.
- No new heavy dependencies without the architect's justification in the plan.

## Out of scope for Phase 3
- Turning bends into junctions, or "grip" handles on bend points. The owner chose to fix segment selection instead; handles on bends may come later.
- Rotating or resizing the component box. Connector sides other than those in R12.
- Box selection picking up pipe segments (box selection is unchanged).
- A neighbouring pipe's label over a crossing gap, which stays a known limitation (owner decision).
- Everything already out of scope for v1 and Phase 2.

## Open questions (Phase 3)
None. Decided with the owner (2026-12-03):
- Segment selection, nudging and dragging are fixed (R10); bends do not become junctions.
- Vertical connectors sit on the long sides of an unchanged 4 x 2 box.
- Mixed-type selections edit colour and Delete only.
- Moving a connector deletes only the attached end section, leaving an open end, rather than refusing the change or re-routing the pipe.


# Phase 3.1: result text size and visibility

Owner request (2026-12-07): after Calculate the result text is usually too large. UI only; no engine change.

## Requirements
### R14. Result text
- "Result text" means everything Calculate adds as text on the canvas: the result card under each component and junction, and the flow label on each pipe.
- **Constant on-screen size.** Result text always appears as **10 pt (about 13.3 CSS px)** on screen at every zoom level. It does not grow when zooming in or shrink when zooming out. Its position still follows the drawing (it stays beside its component, junction or pipe).
- **Show/hide.** A single **"Show results"** toggle in the toolbar hides or shows all result text at once. It is on by default.
  - Hiding text does not clear results and does not change the drawing. Showing it again shows the current results.
  - Flow-direction arrows, issue markers and the Issues panel are not affected.
  - The toggle is a view preference: it is remembered in the browser across reloads, is not saved in the drawing file and is not an undo step.

## Acceptance criteria
P3.1-1. After Calculate, the rendered font size of every result card and pipe label equals 10 pt on screen at zoom 0.5, 1 and 2 (within 0.5 px), in both themes.
P3.1-2. The toggle hides and shows all result text; arrows and issue markers stay; results are unchanged; the drawing JSON and undo history are unchanged; the setting survives a reload.
P3.1-3. Unit tests cover the size rule and the toggle; the tester checks P3.1-1 and P3.1-2 in a real browser; `ci` and `portability (windows)` are green; the owner guide is updated.

## Out of scope
- Changing what the result cards contain, or moving cards so pipes do not cross them (owner: fine as is).
- Per-item hide/show.

# Phase 3.2: user preferences

Owner request (2026-12-07): add a Preferences dialog so the user controls the result text size and other display and editing settings. The owner asked for all eleven suggested items. UI only: the engine, the API and the drawing file format do not change.

Phase 3.1 R14 still applies. Its fixed 10 pt becomes the **default** of the result text size preference. The "Show results" toggle (P3.1-T2 in PLAN Part 4) is delivered by this phase instead, on the preferences store.

## Requirements

### R15. Preferences dialog
- Opened from a **gear button** in the toolbar and with **Ctrl/Cmd+,**. Closed with Esc, a Close button or a click outside. Keyboard accessible: focus moves into the dialog and returns to the gear button when it closes.
- Changes apply **immediately** (no Save button). A **Reset to defaults** button restores every preference.
- Preferences are stored in the **browser** (localStorage) and survive reloads. They are **not** saved in drawing files, are not copied with drawings, and changing them is **not an undo step**. Invalid or missing stored values fall back to the defaults.
- Grouped into Display, Editing and Units.

### R16. Display preferences
1. **Result text size**: 8–16 pt, step 1, default **10 pt**. Applies to result cards and pipe labels, constant on screen at every zoom (R14).
2. **Show results**: on/off, default on. The same setting as the toolbar "Show results" button (R14); both always agree.
3. **Values on result cards**: one checkbox per value the cards can show (for example mass flow, flow, temperatures, load), default all on. Unticked values are left off the canvas cards and pipe labels only. The Inspector's Results section always shows everything.
4. **Decimal places**: 0–3, default = today's formatting. Applies to result values on the canvas and in the Inspector Results section. Inputs keep the precision the user typed.
5. **Component label size**: 8–16 pt, constant on screen like result text. Default: the size labels have at zoom 1 today.
6. **Theme**: Light, Dark or System, the same setting as the toolbar theme switch (which stays). Both always agree.
7. **Grid dots**: show or hide, default show. Snapping and placement do not change.

### R17. Editing preferences
8. **Default connector layout for new components**: the R12 controls (Switch in/out, arrangement, sides), default = Phase 2 layout. New boilers, chillers and coils, including the placement preview, use it. Existing components and pasted components keep their own layout.
9. **Shift+arrow nudge step**: 2–10 grid steps, default 5. Plain arrows still move 1 step. Shift+arrow follows all R4/R10 move rules and is one undo step.
10. **Confirm large deletes**: off by default. When on, deleting more than N objects (N = 2–50, default 5) asks for confirmation first; cancelling changes nothing.

### R18. Units (display and input)
11. **Unit system**: **IP** (default, today's units) or **SI**.
- SI shows and accepts temperature in °C, temperature difference in K, load in kW, volumetric flow in L/s and mass flow in kg/s, everywhere values appear (Inspector fields, result cards, pipe labels, Inspector Results, issue messages that quote values).
- The drawing file, the engine request and every stored value stay in the existing IP fields (`supply_temp_f`, `load_btu_hr`, `dt_f`, …). Conversion happens only in the UI. A value typed in SI is converted to IP when committed. Switching units never changes the drawing.
- Validation limits are the same physical limits, shown in the active units.

## Acceptance criteria
P3.2-1. The dialog opens with the gear and Ctrl/Cmd+,, closes with Esc, Close and an outside click, traps and returns focus, and works in both themes.
P3.2-2. Each of items 1–11 takes effect immediately, persists across a reload, never changes the drawing JSON or the undo history, and Reset to defaults restores all of them. Corrupt stored preferences load as defaults.
P3.2-3. Result text and component labels render at the chosen pt size on screen at zoom 0.5, 1 and 2 (within 0.5 px).
P3.2-4. The toolbar Show results and theme controls and the dialog always agree.
P3.2-5. Card value checkboxes and decimal places change the canvas output as specified; the Inspector Results section keeps all values.
P3.2-6. New components use the default connector layout; Shift+arrow moves by the chosen step as one undo step; large-delete confirmation works and cancelling changes nothing.
P3.2-7. With SI selected, every displayed and entered value uses SI units; a value typed in SI round-trips to the expected IP value in the saved file; Calculate results are identical to IP (same request body). Switching back to IP shows the original values.
P3.2-8. Unit tests cover the preference store (defaults, persistence, invalid values), conversions and each preference's effect. Real-browser checks by the tester cover P3.2-1 to P3.2-7. CI (`ci` and `portability (windows)`) is green. The owner guide is updated.

## Out of scope
- Preferences synced across browsers or stored in drawing files.
- Storing drawings in SI, or engine-side unit changes.
- Other languages, keyboard shortcut remapping.

## Open questions
None. Decided by Maxwell where the owner said "attempt all of these": both gear button and Ctrl/Cmd+,; the toolbar theme switch and Show results button stay; unit conversion is display/input only.

---

# v2 Phase 1: air side (sensible only)

v1 (the original MVP plus Phases 2, 3, 3.1 and 3.2) built the drawing and UI foundation. v2 makes the simulation more realistic. Phase 1 adds an air side: rooms create the load, air carries it to the coils, and the coils become physical heat exchangers instead of typed-in loads. Everything above still applies unless this section changes it.

## Problem
In v1 the coil load is typed in directly and the water dT is a fixed input. A real coil's load comes from the air passing through it, and its water flow depends on the coil itself, the air flow and the water temperature that reaches it. Designers need to start from the rooms and see what the coils and the water side must do.

## Goals
1. Model air the same way as water. Use the same network, flow and mixing logic, with air properties instead of water properties.
2. Add a **room** component. It is the source of the load and sets the air flow.
3. Turn the coil into a rated heat exchanger based on the LBNL Modelica Buildings library dry coil. The engine finds the water flow that delivers the coil's supply air temperature.
4. Phase 1 is sensible heat only and steady state.

## Decisions (owner, 2026-12-07)
- **D1. Modelica:** port the steady-state equations of the Buildings library models into the Rust engine, with attribution. Modelica is not run by the app.
- **D2. Coil:** rating model. The user enters nominal coil data. The engine solves the water flow, and the water dT becomes a result.
- **D3. Supply air temperature:** set on the coil, as its leaving-air setpoint.
- **D4. Drawing:** a separate **Airside view**. Coils appear in both the water view and the Airside view.
- **D5. Existing coils:** today's direct-load coils stay valid, and old drawings calculate unchanged.
- **D6. Assumptions approved by the owner:**
  - The room uses the MixingVolume model in steady state. In code these objects are called `room`.
  - Phase 1 is 100% return air.
  - Air properties follow `Buildings.Media.Air`, as dry air at sea-level pressure.
  - Air flow is shown in CFM (IP) or L/s (SI), using the existing units preference.

## Requirements

### R19. One network engine, two media
1. The engine keeps one implementation of the graph, stream, mass-balance, mixing and energy-balance logic (v1 calculation rules 1–7, Phase 2 R6). Each network has a **medium**, either water or air, and the medium supplies only its property functions (cp, density, valid range). No second copy of the flow or heat-transfer logic is allowed.
2. **Air properties** follow `Buildings.Media.Air` used as dry air: constant cp, ideal-gas density at 101,325 Pa, sensible only (humidity ignored). The architect documents the exact constants, the valid temperature range and the source.
3. In the air network, the v1 roles map directly:
   - a coil's air outlet fixes the leaving temperature, as a source does on the water side;
   - a room in **Calculated** airflow mode fixes its own mass flow from its load, as a v1 coil does. A room in **User airflow** mode has its flow set by the user, and a room in **Transfer** mode fixes no flow and takes the flow of the stream it sits in. User airflow and Transfer rooms apply their load to the air flowing through them (R21.3);
   - duct junctions mix and split exactly as pipe junctions do.
4. **General network logic (owner principle, 2026-12-08; of principal importance).** The flow and heat logic works on the diagram in general and never builds in one-off cases for a particular component, medium or layout. Each component only declares how it acts on the stream through it (it fixes a flow, fixes a temperature, adds or removes heat, or takes whatever flows). The solver must not care where a heat source or sink sits in a loop: it applies the gain or loss to the fluid flowing through it. The long-term goal is that new components that manipulate flow in new ways can be added without changing how the loop simulation runs; a new case is handled by extending the general logic so it accepts that case, not by a special branch. A physically impossible scenario is rejected, and the error identifies clearly what is impossible and where.
5. **Reverse flow (owner decision, 2026-12-08).** The engine finds each component's real flow direction from the real flows, not from a guess, so it is able to represent flow against a component's in → out sense. In v2 Phase 1 every such condition is an error, by design: in a closed loop it is not physically possible. Example: a room in series that asks for more air than all the air coming through the rooms upstream of it would be pulling air backwards through the return stream. The error names the component and explains the condition in plain words, quoting the real flow.

### R20. Airside view
1. The app has two views of the same drawing: **Water** (today's canvas) and **Airside**, with a clear switch between them. Each view has its own pan and zoom. Undo and redo cover both views in one history.
2. The Airside view contains rooms, ducts, duct junctions and every coil from the drawing. Boilers and chillers appear only in the Water view, and rooms appear only in the Airside view.
3. A coil is one object with one id and one set of parameters. It has a position in each view. Coils are placed in the Water view and appear in the Airside view automatically, with a default position the user can move. Deleting a coil in either view deletes it everywhere, together with its pipes and ducts. The Inspector shows the same coil fields in both views.
4. In the Airside view a coil shows two air ports (air in, air out). Its water ports are not shown there.
5. Ducts are drawn, edited and selected exactly like pipes (direction-free, segments, junctions, the multi-select and move rules of Phases 2 and 3). Ducts have a distinct style so they are never confused with pipes. Pipes connect only water ports, and ducts connect only air ports.
6. Preferences (Phase 3.2) apply to both views.

### R21. Room
1. A new component, `room` in code and "Room" in the UI. It has a supply-air inlet port and a return-air outlet port, and it appears in the Airside palette.
2. **Inputs:**
   - name;
   - mode, heating or cooling;
   - sensible load (BTU/hr in IP, kW in SI, > 0);
   - room temperature setpoint (F in IP, °C in SI);
   - **airflow mode**, Calculated (the default), User airflow or Transfer;
   - **airflow** (CFM in IP, L/s in SI, > 0, at the room's supply-air temperature), used only in User airflow mode. When a room is switched to User airflow the field starts empty (it is not pre-filled from a previous result), and the room reports that it has no airflow until the user enters one (owner decision, 2026-12-08).
3. **Calculation** (steady-state MixingVolume, well mixed). T_supply is the temperature of the air arriving at the room, after any duct mixing and after any room upstream of it (R21.6).
   - **Calculated mode:** air mass flow m = Q / (cp · |T_setpoint − T_supply|). Return air leaves at the setpoint.
   - **User airflow mode:** m is the user's airflow converted to mass flow at T_supply. The room applies its load to that air, whatever its position in the duct stream: T_return = T_supply + Q / (m · cp) in cooling mode (the room's load heats the air) and T_supply − Q / (m · cp) in heating mode (corrected 2026-12-08; the engine always used this physical balance). T_return is the resulting room temperature. The setpoint is still the target: if T_return misses it by more than **0.5 °F (0.28 K)**, the room gets a **warning** and its numbers are still shown (owner decision, 2026-12-08).
   - **Transfer mode** (owner decision, 2026-12-08): the room fixes no flow. Its mass flow is whatever the duct stream carries, set by the other rooms in that stream. It applies its load to that air exactly as in User airflow mode, reports the resulting room temperature as T_return, and gets the same setpoint warning (0.5 °F). It needs no airflow input and can never cause a flow mismatch.
4. **Errors (per object):**
   - cooling mode with supply air not below the setpoint, or heating mode with supply air not above it (Calculated mode);
   - |T_setpoint − T_supply| too small to give a finite flow (Calculated mode);
   - a duct stream whose rooms are all in Transfer mode, so nothing sets its flow (each such room gets the error);
   - a room with no path to a coil;
   - an airflow mismatch in a duct stream (R21.6).
5. **Results:**
   - mass flow (lb/hr, kg/s);
   - volumetric flow (CFM, L/s), at the supply temperature;
   - supply and return temperatures (in User airflow and Transfer modes the return temperature is the resulting room temperature);
   - load;
   - the airflow mode, and the setpoint warning when there is one.
6. **Rooms in series (transfer air)** are fully supported (owner decision, 2026-12-08). The return air of one room may be ducted straight to the supply of another, with no coil between them. The engine treats a room like any other heat gain or loss on the stream: it applies its load to the air flowing through it, wherever it appears in the loop.
   - Every room in one duct stream carries the same air mass flow. Rooms in Calculated or User airflow mode each fix a flow, and those flows must match within **0.5 CFM**, measured at the downstream room's supply-air temperature (owner decision, 2026-12-08). The error message quotes the airflow that would match. Transfer rooms take the stream's flow and never conflict. A flow that does not match must be handled by another path in the drawing, for example a bypass duct (or relief air, in v2 Phase 2).
   - If two or more rooms in one stream are in Calculated mode and need different flows, each of them gets an error that names the others and tells the user to set the downstream ones to Transfer (or to User airflow with a matching value).
   - If a room in User airflow mode sits in a stream whose flow is fixed differently (by a Calculated room or by another User airflow room), each room involved gets a per-room error naming the conflict.
   - Rooms in parallel keep working as before. A User airflow room in a branch fixes that branch's flow.
   - A Calculated room that follows another flow-setting room in its stream (and so carries a flow matched only within 0.5 CFM) gets the same setpoint-miss warning when its return misses its setpoint by more than 0.5 °F (owner decision, 2026-12-08).
   - A Transfer room may sit on a branch whose flow is set by the junction balance (for example a corridor taking the rest of a split). Its direction is decided from the real flows (R19.5): it is valid when the real flow runs forward through it and an error when it would run backwards.

### R22. Coil: rated dry coil (Modelica port)
1. A coil has a **type**, either **Direct load** or **Air side**.
   - **Direct load** is today's coil (load, dT, mode), and its behaviour is unchanged.
   - **Air side** is the new rated coil. New coils default to Direct load until the owner decides otherwise in the plan review, so that every existing drawing and test stays valid (D5). **Changed by v2 Phase 1.1 (R25.1):** new coils default to Air side.
2. An Air side coil is a steady-state port of `Buildings.Fluid.HeatExchangers.DryCoilEffectivenessNTU`. Inputs:
   - **mode**: heating or cooling;
   - **leaving-air setpoint** (supply air temperature, D3);
   - **nominal condition**, with which the Modelica model derives UA:
     - nominal capacity (BTU/hr);
     - nominal water flow;
     - nominal air flow;
     - nominal entering water temperature;
     - nominal entering air temperature;
   - **heat exchanger configuration**, as in `Buildings.Fluid.Types.HeatExchangerConfiguration`. Default is counter flow;
   - **advanced inputs**, with the Modelica defaults:
     - r_nominal = 2/3 (air-to-water convective coefficient ratio);
     - n_w = 0.85;
     - n_a = 0.8.

     These are the exponents of convective coefficient against mass flow. UA changes with the actual flows exactly as in the Modelica `HADryCoil` model, with no temperature dependence, matching the dry-coil model's settings.
3. **Calculation:**
   - The coil's air flow and entering air temperature come from the air network.
   - Its load is Q = m_air · cp_air · (T_air,in − T_air,out,setpoint).
   - The engine finds the **water flow** at which the effectiveness-NTU model delivers that load, given the entering water temperature from the water network.
   - Water leaving temperature, water dT, effectiveness and the actual UA are results.
4. **Errors (per object):**
   - The setpoint is on the wrong side of the entering air temperature for the mode.
   - The coil cannot reach the setpoint even at the maximum allowed water flow. The architect proposes the limit and documents it.
   - The coil has no air flow.
   - The entering water temperature cannot deliver the load: for example, chilled water warmer than the setpoint.
5. **Results:**
   - air side:
     - air flow (mass and CFM/L/s);
     - entering and leaving air temperature;
     - load;
   - water side:
     - water flow (lb/hr, GPM);
     - entering and leaving water temperature;
     - water dT;
   - effectiveness and UA.
6. **Attribution:** the ported equations name their Modelica source in code comments. The repo carries the Modelica Buildings Library BSD-style licence notice in a third-party notices file.

### R23. Calculation order and coupling
1. **Steady state only.**
2. **Air side first:**
   - room air flows;
   - duct flows and mixing, using the shared network solver;
   - each coil's air flow and entering (mixed return) air temperature.
   
   Because coils fix their leaving air temperature, the air side does not depend on the water side.
3. **Water side:**
   - Air side coil water flows depend on their entering water temperature, which depends on the water network (mixing, other coils). The engine therefore solves the water side iteratively.
   - The architect chooses and documents the method and its convergence tolerance.
   - If it does not converge, the engine reports a clear error and returns no numbers.
   - Direct load coils still fix their flow as in v1.
4. **Series coils:** two or more Air side coils in series on the water side are reported as unsupported in Phase 1, with a clear per-object error. A Direct load coil in series keeps the v1 rule.

### R24. Schema and compatibility
1. A new system-description schema version holds rooms, ducts, duct junctions, the coil type, the Air side coil inputs and each coil's Airside position. A matching result schema version holds the new results. The schemas stay documented, with JSON Schema and examples.
2. Drawings saved before v2 (schema v2) open and calculate with identical results. Their coils become Direct load coils, and their Airside view is empty apart from the coils.
3. Units: the existing IP fields stay. New fields follow the same rule: stored in IP, with SI conversion in the UI only. Air volumetric flow is CFM (IP) or L/s (SI).

## Acceptance criteria (v2 Phase 1)
- **V2.1-1.** In the Airside view the user can:
  - place rooms;
  - see every coil;
  - connect coil air ports and rooms with ducts and duct junctions;
  - edit ducts like pipes.

  Switching views keeps both views' state. Deleting a coil in either view removes it from both. One undo history covers both views.
- **V2.1-2.** A drawing saved before v2 loads unchanged and gives results identical to main before v2, as an engine contract test on the existing examples.
- **V2.1-3.** Room: for a room with a given load and setpoint fed by one coil, the air flow matches a hand calculation, using the documented air properties, within 0.5%.
- **V2.1-4.** Air network: two rooms on one coil, with mixed return air in a duct junction, match a hand-computed mass and energy balance. The air side uses the same solver code as the water side, which the reviewer checks.
- **V2.1-5.** Coil:
  - The effectiveness-NTU results match hand calculations from the Modelica equations within 0.5%, for counter flow and for one cross-flow configuration, at nominal and at part flow.
  - At the nominal condition, the coil reproduces its nominal capacity.
- **V2.1-6.** Coupled system: one boiler or chiller and two Air side coils in parallel, each serving rooms, converge to a solution that satisfies, within tolerance:
  - every room's setpoint;
  - every coil's leaving-air setpoint;
  - the water-side mass and energy balance.

  The results match an independent spreadsheet calculation within 0.5%.
- **V2.1-7.** Each new error case gives a readable, per-object message:
  - setpoint on the wrong side;
  - coil cannot reach its setpoint;
  - no air flow;
  - room with no coil;
  - Air side coils in series;
  - non-convergence.
- **V2.1-8.** The Inspector, result cards, Show results, decimal places and SI units work for rooms, ducts and Air side coils as they do for today's objects.
- **V2.1-10.** Rooms in series and User airflow, each matching a hand calculation within 0.5%:
  - **Matching pair:** a Calculated room feeding a User airflow room whose airflow matches gives both rooms' numbers. The downstream room's resulting temperature is T_in ± Q/(m·cp), with a warning if it misses its setpoint.
  - **Two Calculated rooms needing different flows:** an error on each room.
  - **Mismatched User airflow:** an error naming the conflict.
  - **Parallel User airflow room:** fixes its branch flow.
- **V2.1-9.** Engine unit tests cover air properties, rooms, the coil port and the coupled solve. UI tests cover the Airside view, schema migration and serialization. The tester does real-browser checks. CI (`ci` and `portability (windows)`) is green. The owner guide and the Modelica attribution are updated.

## Constraints
- The engine stays independent of the UI, and the UI has no calculation logic beyond display formatting and unit conversion.
- Steady state only. Do not install Modelica tools on the host. Rust stays in the sandbox or CI, never on the host.
- The 16 GB local machine, local run only.

## Out of scope for v2 Phase 1
- Latent heat, humidity, condensation and wet coils (v2 Phase 2).
- Outside air, relief air and economizers (v2 Phase 2).
- Fans, duct pressure drop, duct sizing, dampers and controls beyond the fixed setpoints.
- Modelica-based water-side source equipment (boilers, chillers).
- Transient or dynamic simulation.
- Detailed rooms or zones (envelope, internal gains, multiple setpoints).
- Running Modelica or OpenModelica from the app.

## Planned next: v2 Phase 2 (not part of this spec)
- A latent load input on the room.
- Outside air into the system, with relief of the excess.
- A user setting to **allow or disallow reverse flow** (owner, 2026-12-08), relevant once relief openings exist: air may physically flow backwards through an opening. Disallowed, reverse flow stays an error as in R19.5. Allowed, the engine solves it, but still flags it as an abnormal condition with a clear warning and explanation. The v2 Phase 1 engine must not be built in a way that prevents this.

- **Autosize and Simulate (owner, 2026-12-11).** The calculation splits into two buttons.
  - **Autosize** is what today's Calculate effectively tries to do. It uses the inputs of the rooms and the equipment to set the inputs of the coils.
    - Each coil has a checkbox to turn autosizing off, so its inputs stay user-editable.
    - The **design supply air temperature** is set in the room, one value for heating and one for cooling. It sets the leaving-air temperature (SAT) of the coil closest to that room. Every other temperature in the system is found node by node.
    - On the water side, a coil's entering water temperature comes from the equipment's supply water temperature (SWT), its leaving water temperature from the equipment's design dT, and its GPM from the coil model.
  - **Simulate** is the more complex process for given, sized equipment. It comes later; we are not ready for it yet.
- **Controls (owner, 2026-12-11).** The engine must understand that a coil may be **on or off**, depending on what the room (or another component) is calling for.
  - The owner's base test system always starts with an air side of one cooling coil (CC), one heating coil (HC) and one room, connected in that order.
  - Example: when the room's load is negative (heating), the room calls for its airflow at the design heating SAT, for example 95 F. The CC knows its EWT is 44 F, which would move the entering air further from 95 F, not closer, so the CC stays off and the HC delivers the heat.

## Open questions (v2 Phase 1)
1. **Default coil type for new coils:** Direct load (the spec default) or Air side. The owner confirms this at plan review. **Answered 2026-12-11: Air side (v2 Phase 1.1, R25.1).**
2. **Maximum water flow:** the limit used to decide that a coil "cannot reach its setpoint" (R22.4). The architect proposes a multiple of nominal, or another basis.
3. **Reference data:** the effectiveness-NTU check uses hand calculations from the Modelica equations. A reference value generated by the Modelica Buildings library itself would be stronger, but it needs a Modelica tool. If the owner can generate one outside the app, it can be added to the tests later.
4. **Duct junctions:** a separate object type, or the existing junction restricted to one medium per network. The architect decides; this is not visible to the user beyond style.


# v2 Phase 1.1: review amendments (coil placement, shared component base, selection and copy)

Owner's hands-on review of v2 Phase 1 (2026-12-11). Coils could not be connected on the air side in practice, which blocks testing the calculation, so this phase comes first in the build order. It is mostly UI and drawing-model work. One part changes the engine and the schema: heating and cooling modes are removed, and loads become signed (R31). Results for existing drawings must not change. Other schema changes are allowed only where the architect finds them necessary, for example so a coil can exist without a position in one view. Everything above still applies unless this section changes it.

## Problem
- New coils are Direct load by default. A Direct load coil has no air connectors, but it still appears dimmed in the Airside view, so a newly placed coil looks broken there and ducts cannot be connected to it.
- Coils can only be placed in the Water view. In the Airside view they appear automatically at a copied position, often on top of rooms.
- Rooms do not have the connector layout controls that boilers, chillers and coils have.
- Component types are built separately, so features such as connector controls do not reach every type. A component's type cannot be changed after it is placed.
- Nudging or dragging a pipe or duct segment leaves an attached junction where it is.
- Copy and paste take components only. Selected pipes and ducts are not copied. This was the Phase 2 rule (R2), and the owner now wants it changed.
- Box selection does not pick up pipes and ducts, and it has no window or crossing choice.
- Moving a component drags and re-routes its pipes and ducts. This is complex and often not what the user wants.
- Coils and rooms carry a heating/cooling **mode**, although the physics already follows from the temperatures and the sign of the load.

## Goals
1. A coil can be created in either view, and connecting it on the air side works without first changing its type.
2. Every component type is built on one shared component base with connector controls built in.
3. Selection, moving and copy/paste treat pipes, ducts and junctions as normal parts of the drawing.
4. A connection is purely geometric: a pipe or duct end and a connector on the same grid point are connected.
5. No component has a heating/cooling mode. The direction of heat transfer follows from signed loads and temperatures.

## Requirements

### R25. Coil type default and placement in both views
1. **Default type.** New coils are **Air side** coils. This replaces R22.1's default. Drawings saved before v2 still open with Direct load coils (R24.2, D5 unchanged).
2. **Direct load coils do not appear in the Airside view at all.** This covers the canvas and the unplaced-coils tab (R25.4). They are not drawn dimmed, and no ducts can end on them. This replaces the Direct load part of R20.2 and R20.3.
3. **A coil can be placed from either view.** The Airside palette gets a **Coil** button, as the Water palette already has. A coil placed in the Airside view is an Air side coil. A coil placed in the Water view is also Air side by default (R25.1).
4. **No automatic placement in the other view.** A coil placed in one view is **unplaced** in the other view until the user places it there. This replaces R20.3's automatic default position.
   - The side panel of each view gets a tab **"Coils (n)"**, where n is the number of coils unplaced in that view. The tab is always present, and with n = 0 it shows a short empty message.
     - Water view: every unplaced coil.
     - Airside view: every unplaced Air side coil.
   - In the tab the user selects an unplaced coil and drags it onto the canvas to place it. The placement preview and snapping follow R8. Placing it is one undo step, and the tab count updates.
   - Selecting an unplaced coil in the tab shows it in the Inspector, with the same fields as in either view, and it can be deleted from there. Deleting it deletes the coil everywhere (R20.3 unchanged).
   - An unplaced coil is still part of the drawing and is still calculated. An Air side coil unplaced in the Airside view has no ducts and gets the existing "no air flow" error. A coil unplaced in the Water view has no pipes and gets the existing water-side errors. No new error kinds are needed.
5. **Type changes and placement.**
   - Air side to Direct load: the coil leaves the Airside view, and its ducts get open ends (the R22 rule, as today).
   - Direct load to Air side: the coil appears in the Airside "Coils (n)" tab as unplaced.
   - Undo restores the previous state in one step.
6. **Existing v3 drawings.**
   - Air side coils keep their saved Airside positions and stay placed.
   - Direct load coils are hidden in the Airside view.
   - The architect decides whether a Direct load coil's saved Airside position is kept or dropped. Either way, the drawing must open and calculate unchanged.

### R26. One component base with connector controls
1. **One shared base.** Every component type (boiler, chiller, coil, room, and future types) is built on one shared component base. The base provides:
   - the box and its placement;
   - the connectors, with the R11 markers and the R12 layout options;
   - hit testing, selection, moving and nudging;
   - colour and multi-edit (R13).

   A type adds only its own fields and its engine role. The reviewer checks that there is no second copy of the connector, layout or selection code for any type. This is the UI counterpart of the general network principle in R19.4.
2. **Rooms get the R12 Connectors group.** This covers Switch in/out, the arrangement and the sides, with the same pictures, defaults and undo behaviour. Under R30, a layout change no longer deletes pipe or duct sections. Pipes and ducts stay where they are, and an end that is no longer on a connector becomes an open end. This replaces R12's section-removal rule and its notice, for every component type.
3. **Coils have a separate connector layout in each view.** The Water layout positions the water connectors, and the Airside layout positions the air connectors. The two are independent, as the coil's positions in the two views are.
4. **Type dropdown.** The Inspector has a **Type** dropdown for a placed component. It offers the types that belong in the current view:
   - Water view: boiler, chiller, coil;
   - Airside view: room, coil.

   Changing the type:
   - keeps the id where the id scheme allows it, or gives a new id of the new type (the architect decides and documents which);
   - keeps the position and the connector layout;
   - replaces the type-specific fields with the new type's defaults;
   - keeps each attached pipe or duct on its connector where the new type has the matching connector in this view, and turns it into an open end otherwise.

   The change is one undo step.

   Effects on the other view:
   - A room or boiler/chiller that becomes a coil is unplaced in the other view (R25.4).
   - A coil that stops being a coil is removed from the other view, and its pipes or ducts there get open ends.
   - Multi-select editing of the type follows R13: it is offered when all selected components are of one type, and it applies to all of them in one undo step.

### R30. Connections are geometric; moving a component leaves its pipes and ducts in place
1. **Connection rule.** A pipe or duct end is connected to a connector exactly when the end and the connector are on the same canvas grid point, and the connector belongs to the right medium (water connectors for pipes, air connectors for ducts). No other link is needed. This holds however the two came together: drawing, moving a component, moving a segment, pasting, undo, or a connector layout or type change.
2. **Moving a component** by drag or nudge moves only the component. Its pipes and ducts stay where they are. An end left behind becomes an open end and shows as an error by the existing rule. A component moved so that a connector lands on a pipe or duct end connects to it. One drag or arrow press is one undo step. This replaces Phase 2 R5's re-routing of attached pipes and the "attached pipes follow" rule of R4 for components.
3. **Junctions are part of the pipe or duct network.** Dragging or nudging a junction still carries its pipes or ducts with it, as today. Segment moves keep the R5 and R10 rules, including the jog that keeps an end on a connector, and R27.
4. A connector touching a pipe or duct anywhere other than at its end is not a connection. Landing a pipe end on the middle of another pipe still creates a junction (Phase 2, unchanged).
5. Drawings saved before this phase open with the same connections they had. The architect decides whether connections are stored or derived from geometry on load, and keeps the engine's input unchanged in meaning.

### R31. No heating/cooling mode; signed loads
1. **Coils have no mode.** A coil receives water at some temperature and air at some temperature, and the direction of heat transfer follows from them.
   - **Air side coil:**
     - The leaving-air setpoint compared with the entering air temperature decides whether the coil cools (setpoint below) or heats (setpoint above).
     - The R22.4 error "setpoint on the wrong side for the mode" is replaced by "the entering water cannot move the air towards the setpoint". For example, the water is warmer than the setpoint when the air must be cooled.
     - The architect defines the zero-duty case, where the entering air equals the setpoint.
   - **Direct load coil:** its load is a **signed** number (R31.3) instead of a magnitude plus a mode. Design dT stays a positive magnitude.
2. **Rooms have no mode.** A room's sensible load is a **signed** number (R31.3).
   - **Calculated:** the sign must agree with the supply air. A load that heats the room needs supply air below the setpoint, and a load that cools it needs supply air above. If it doesn't agree, the room gets the existing wrong-side error, reworded without "mode". A zero load is an error in Calculated mode, because no flow can be derived.
   - **User airflow and Transfer:** a zero load is allowed, and the air passes through unchanged.
3. **Sign convention:** a positive load is heat **added to the fluid flowing through** the component, and a negative load is heat removed from it. This follows the owner's principle in R19.4.
   - **Room:** positive = heat gain to the room, a cooling load, which warms the air. Negative = heat loss, a heating load.
   - **Direct load coil:** positive = heat added to the water (a cooling coil). Negative = heat taken from the water (a heating coil).
4. **Results** show the derived duty (heating, cooling or none) for each coil and room, so the user still sees what the component is doing.
5. **Compatibility.** Older drawings open with the mode converted to a sign:
   - room: cooling → +Q, heating → −Q;
   - Direct load coil: cooling → +Q, heating → −Q;
   - Air side coil: the mode is dropped.

   Their calculation results are unchanged, and the golden files and contract tests hold, apart from the removed mode field where the architect documents it. This needs a new system schema version.
6. **UI.** The Inspector has no Mode field on any component. The load field accepts negative values and explains the sign in its help text. Multi-edit (R13) follows the same rules.

### R27. Junctions move with a moved segment
1. When a pipe or duct segment is moved sideways by a **drag or an arrow-key nudge**, a junction at either end of that segment moves with it by the same amount.
2. The junction's other pipes or ducts stay attached and stretch or shrink to follow, under the R5 and R10 rules. Jogs are added where needed, zero-length segments are removed, and nothing connects to what it passes over.
3. One drag or one arrow press is one undo step. A move that would make the drawing invalid is refused as a whole, with the existing notice.

### R28. Selecting pipes and ducts, and box selection
1. **Click.** A single click on a pipe or duct selects it. The clicked segment is the one a drag moves (R10). The pipe or duct counts as selected for Delete, copy, cut and colour. Ctrl/Cmd+click adds and Shift+click removes, as for other objects.
2. **Box selection picks up pipes, ducts and junctions** as well as components. This replaces the Phase 3 out-of-scope item.
   - **Dragging left to right (window):** selects only objects completely inside the box. A pipe or duct segment is selected when it lies completely inside.
   - **Dragging right to left (crossing):** selects every object the box touches. This includes every pipe or duct segment it crosses or touches.
   - The two box kinds look different while dragging (for example, solid for window and dashed for crossing; the architect decides the exact style). Ctrl/Cmd+drag adds to the selection, as today.
3. Box selection acts on the current view only.

### R29. Copy, cut and paste include pipes, ducts and junctions
1. Copy and cut take every selected object: components, junctions, and every pipe or duct that is selected (R28.1, whole pipe or duct). This replaces Phase 2 R2's "selected components only" rule.
2. **On paste:**
   - A copied pipe or duct whose ends were on copied objects stays connected to the pasted copies of those objects.
   - An end that was on an object outside the copy becomes an **open end** in the paste. It shows as an error until it is reconnected, by the existing open-end rule.
   - Relative positions, the R2 placement at the mouse pointer and the selection of the pasted objects stay as in Phase 2. New ids are given as today.
3. Cut removes the selected objects as Delete does.
4. **Views.**
   - Paste puts objects into the current view. Objects that do not belong in that view, such as pipes, boilers or chillers in the Airside view, or ducts or rooms in the Water view, are skipped with a notice giving the count.
   - A pasted coil is a new coil that is placed in the current view and unplaced in the other (R25.4).
5. One paste, and one cut, is one undo step.

## Acceptance criteria (v2 Phase 1.1)
- **V2.1.1-1.** A new coil placed in the Water view is Air side and appears in the Airside "Coils (1)" tab, not on the Airside canvas. Dragging it from the tab places it, and the tab shows "Coils (0)". Its air connectors appear, and ducts connect to them. The same works the other way, from the Airside palette to the Water tab.
- **V2.1.1-2.** Direct load coils appear nowhere in the Airside view. Switching a coil between Air side and Direct load moves it out of, and back into (unplaced), the Airside view, with open duct ends and one-step undo as specified.
- **V2.1.1-3.** End to end, the user builds AC5's water side plus two rooms on one Air side coil entirely in the UI, without editing JSON or changing any coil type. Calculate gives the same numbers as the equivalent existing engine test case.
- **V2.1.1-4.** Rooms have the full Connectors group. All eight layouts work for rooms with ducts, under the P3-3 to P3-6 checks. A coil's Water and Airside layouts are independent and survive save and reload.
- **V2.1.1-5.** The Type dropdown changes a component's type in each view as specified, including connector keep/open-end behaviour, the effects on the other view and one-step undo. The reviewer confirms that one component base holds the connector, layout and selection code.
- **V2.1.1-6.** Dragging or nudging a segment that ends on a junction moves the junction with it. Its other pipes or ducts follow, and routes stay connected, horizontal and vertical. Each move is one undo step.
- **V2.1.1-7.** A single click selects a pipe or duct. Left-to-right box selection selects only fully enclosed objects and segments, and right-to-left selects everything touched, in both views.
- **V2.1.1-8.** Copying a selection of components, junctions and pipes or ducts and pasting it reproduces the group with internal connections intact and open ends where the originals connected outside the group. Cut and paste behave the same way. Cross-view pastes skip what doesn't belong, with a notice.
- **V2.1.1-11.** Dragging or nudging a component leaves its pipes and ducts in place, with open ends where it left them. Moving it so that a connector lands on a pipe or duct end connects it, and Calculate uses that connection. Junction drags still carry their pipes and ducts. A connector layout change leaves pipes in place, with open ends where the connector moved away. Each move is one undo step.
- **V2.1.1-12.** No component shows a Mode field.
  - A room with a negative load heats, and one with a positive load cools.
  - A Direct load coil with a negative load heats the air and cools the water, and one with a positive load does the opposite.
  - An Air side coil cools or heats depending on its setpoint and entering air.
  - The wrong-sign and wrong-water cases give per-object errors.
  - Older drawings convert to signed loads and give identical numbers.
- **V2.1.1-9.** Existing v1, v2 and v3 drawings open and calculate unchanged (the golden files and the contract tests stay green). Air side coils keep their Airside positions.
- **V2.1.1-10.** Unit tests cover placement state, the tab, the type change, the junction move, the box selection kinds and copy/paste with pipes and ducts. The tester checks V2.1.1-1 to V2.1.1-9 in a real browser. CI (`ci` and `portability (windows)`) is green. The owner guide is updated.

## Constraints
- No change to calculation results for existing drawings. The only engine change is R31: mode removal and signed loads. Any schema change keeps older drawings loading unchanged.
- R31 touches the same engine files as V2.1-T18b. The architect orders the two so they never run at the same time.
- All earlier constraints apply.

## Out of scope for v2 Phase 1.1
- Changing a component's type across views, for example turning a room into a boiler.
- Dragging bend points, diagonal pipes or ducts, and a clipboard shared with other apps (unchanged).
- The engine redesign V2.1-T18, which runs separately in the engine lane.

## Open questions (v2 Phase 1.1)
Decided with the owner (2026-12-11):
- New coils are Air side, and Direct load coils do not appear in the Airside view.
- Coils can be created in either view and wait unplaced in the other view's "Coils (n)" tab.
- The Type dropdown works within the current view.
- Junctions move with a dragged or nudged segment.
- Copy includes the selected pipes and ducts, and a single click or a box selection selects them.
- Left-to-right box selection is window (fully enclosed) and right-to-left is crossing (touched).
- Connections are purely geometric, and moving a component leaves its pipes and ducts in place.
- No heating/cooling mode on coils or rooms. Loads are signed.

Proposed by the product manager and open for the owner's confirmation in the PR review:
- The sign convention of R31.3, where positive means heat added to the fluid.
- Junction drags still carry their pipes and ducts (R30.3).
- A zero room load is an error in Calculated mode only (R31.2).
