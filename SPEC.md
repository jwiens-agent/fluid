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
