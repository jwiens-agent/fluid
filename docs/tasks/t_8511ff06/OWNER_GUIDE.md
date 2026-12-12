# V2.1.1-T9: connections come from geometry; components move alone

Kanban card: t_8511ff06 (owner approval needed before merge)

## What changed and why
You asked that dragging a component must not drag its pipes and ducts, and that
a connection exists only where a pipe end and a connector sit on the same canvas
point. That is now the rule (SPEC R30):

- An end is connected when it lies on the same grid point as exactly one matching connector or junction. The program works this out after every edit, on load, and on undo and redo. The saved file still stores `a`/`b`, so the engine is untouched.
- Moving a component (drag or arrow keys) moves only the component. The pipes stay, and the end it left becomes open.
- Moving a connector onto an open end connects it.
- Dragging a junction still carries its pipes and ducts (R30.3, your decision).
- A connector layout change (sides or arrangement) no longer cuts or removes any section. Ends whose connector moved away become open. The "N sections removed" notice is gone.
- A route that passes over a connector without ending there does not connect. Two connectors on one point leave the end open.

## Run it
```
cd ui
npm ci
npm run dev
```
Open the URL it prints.

## Manual checks
1. Place a boiler and a coil, draw a pipe from the boiler out port to the coil in port. Drag the boiler down. Expected: the pipe stays put, its boiler end is open (shown as an open end), the coil end is still connected.
2. Press Ctrl/Cmd+Z. Expected: the boiler returns and the pipe end is connected again (one step).
3. Drag the boiler so its out connector lands exactly on the open pipe end. Expected: connected again. Press Calculate: the request carries the connection.
4. Select the boiler, press the arrow keys. Expected: the same as a drag, one undo step per press.
5. Drag a junction that has pipes. Expected: its pipes follow it.
6. Select the boiler, change Connector sides in the Inspector. Expected: every pipe keeps its full route, the end that lost its connector is open, no notice. Repeat for a coil in Water and Airside view, and for a room.
7. Select a pipe, boiler and coil together and drag. Expected: everything moves together and stays connected.

## Files worth reading, in order
1. `ui/src/model/connect.ts`: the pure geometric pass (`connectByGeometry`).
2. `ui/src/model/lens.ts`: `settle`, runs the pass through the Water/Airside view.
3. `ui/src/model/routing.ts`: `endState` (a component moves alone, a junction carries), and the settle call after moves.
4. `ui/src/model/layout.ts`: no more cutting; the notice is removed.
5. `ui/src/store.ts`: the pass in the single commit path; `ui/src/model/checkDrawing.ts`: the pass on load.
6. Tests: `connect.test.ts`, `connect.property.test.ts`, `ui/src/canvas/componentMove.test.tsx`.

## Known limits
- Tests that encoded the old behaviour (end follow, section cut, notice) were rewritten as allowed by L87. Examples under `schema/examples` and `engine/tests/golden` are unchanged; the engine-invalid fixture `duct-end-at-chiller.json` names a chiller on a duct end on purpose, and the UI would now correct it from geometry. The engine never sees that, and the compatibility test skips `engine-invalid`.
- Not tested by hand in a real browser; checks are jsdom tests.
- Rooms moving alone and ducts follow the same rule, covered by the model tests but only the coil and room layout paths have UI tests.
