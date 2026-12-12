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
7. (Until V2.1.1-T12, a click on a pipe selects only that piece of pipe.) Draw a straight pipe from the boiler out port to the coil in port. Click the boiler, Ctrl/Cmd+click the coil, Ctrl/Cmd+click the pipe, then drag the group down. Expected: the boiler, the coil and the pipe piece move together, but the pipe's two ends stay on the old connector spots with short jogs, so both ends show as open. Press Ctrl/Cmd+Z: everything returns, connected, in one step. Selecting whole pipes, so that they stay connected in a group move, comes with V2.1.1-T12.

## Files worth reading, in order
1. `ui/src/model/connect.ts`: the pure geometric pass (`connectByGeometry`).
2. `ui/src/model/lens.ts`: `settle`, runs the pass through the Water/Airside view.
3. `ui/src/model/routing.ts`: `endState` (a component moves alone, a junction carries), and the settle call after moves.
4. `ui/src/model/layout.ts`: no more cutting; the notice is removed.
5. `ui/src/store.ts`: the pass in the single commit path; `ui/src/model/checkDrawing.ts`: the pass on load.
6. Tests: `connect.test.ts`, `connect.property.test.ts`, `connect.compat.test.ts` (every loadable fixture, pass off versus on), `checkDrawing.connect.test.ts` and `ui/src/store.connect.test.tsx` (the two load and commit passes), `ui/src/canvas/componentMove.test.tsx` (including a walk of step 7).

## Known limits
- Two `engine-invalid` v3 examples change on load, by value, because they name an object on the wrong network, which the editor cannot produce (decision D1; **owner: please confirm at merge approval**):
  - `schema/examples/v3/engine-invalid/duct-end-at-chiller.json`: duct D1 end `a` is `{CH1, out}` (a chiller water port) before, `{C1, out}` (the Air side coil whose air connector lies on that point) after.
  - `schema/examples/v3/engine-invalid/pipe-end-at-room.json`: pipe P1 end `b` is `{R1, in}` (a room air port) before, `{J1}` (the junction on that point) after.
  - Why this is accepted: R30.1 makes a connection purely geometric and only the right medium counts, so a pipe reference to a room air port, or a duct reference to a chiller water port, was never a connection. The engine still sees the original references when these files are posted directly, so the engine tests are unaffected. Every other loadable fixture (v1, v2, v3 under `schema/examples/**` and `engine/tests/golden/**`) keeps every `a`/`b` exactly; `connect.compat.test.ts` checks that file by file.
- Box selection picks only components and junctions until V2.1.1-T12. If you box-select a component and a junction and drag, a pipe between them follows the junction at one end and stays at the component's old spot at the other, and that end opens.
- If a moved connector lands on an open end while another pipe already ends on that connector, both ends connect to it, and Calculate reports the existing error for more than one pipe on one port.
- Tests that encoded the old behaviour (end follow, section cut, notice) were rewritten as allowed by L87; see the table below.
- Not tested by hand in a real browser; checks are jsdom tests. Step 7 is walked in `componentMove.test.tsx` (the pipe is the one already in the test drawing, and the pipe piece is selected with `addSegment`, the store action behind a Ctrl/Cmd+click).
- Rooms moving alone and ducts follow the same rule, covered by the model tests; the coil (Water and Airside) and room layout paths have UI tests.

## L87: existing tests edited (old rule, replacing requirement)
Each edit asserts a rule that this task replaces: component end-follow (R30.2, 70.3.3), or the section cut and the notice (R26.2, 70.3.4).

| File and test | Old rule | Replaced by |
|---|---|---|
| `canvas/select/select.test.tsx` "a pipe between a moved and a fixed object follows" | component end-follow | R30.2 / 70.3.3: a component moves alone, its pipe stays and the end opens |
| `inspector/connectors.test.tsx` "a side change cuts only the moved end section..." and "an arrangement change also cuts and shows the notice" | section cut, count notice | R26.2 / 70.3.4: routes stay, end opens, no notice |
| `inspector/roomConnectors.test.tsx` "a layout change keeps the unchanged rule: the duct end ... is cut" | section cut | R26.2 / 70.3.4 |
| `model/connectors.contract.test.ts` "moveObjects keeps a pipe attached to a right-layout corner port" | component end-follow | R30.2 / 70.3.3 (and moving back reconnects) |
| `store.segments.test.tsx` "setConnectorLayout ..." and "keeps segment refs only on routes the change left alone" | cut and notice; refs lost with cut routes | R26.2 / 70.3.4: one history entry, every route and ref kept, notice null |
| `store.views.test.tsx` "editing in the Airside view" | the duct end followed the moved coil | R30.2 / 70.3.3 |
| `model/layout.tester.test.ts` "section removal" group | R12 removal and removed count | R26.2 / 70.3.4: whole route kept, ends open |
| `model/layout.test.ts` `layoutNotice` and "sides" groups | removal rules and notice texts | R26.2 / 70.3.4; `layoutNotice` is gone |
| `model/routing.test.ts` "end follow (E12)" group, and the R-VALID boundary test | component end-follow; a port anchor past the limit refused | R30.2 / 70.3.3 |
| `model/routing.selected.test.ts` 25.4 worked example and related | component end-follow | R30.2 / 70.3.3; the junction case keeps the end-follow coverage (input edit below) |
| `model/routing.tester.test.ts` "mixed selections" P1 route | component end-follow | R30.2 / 70.3.3 (B1 moved alone, so the fixed end keeps its place) |
| `model/routing.rvalid.tester.test.ts` case 2 | port anchor past the limit refuses the move | R30.2 / 70.3.3: the component moves alone, the pipe stays and opens |
| `model/routing.property.test.ts` | a/b never change on any move | a drag may only add a reference, never remove one |

Two input edits, forced by the new rules:
- `layout.test` route `three`: its last bend `(8,0)` was removed, because the old drawing only parsed after the cut shortened it; now the route is kept whole and must be valid as given.
- `routing.selected` worked example: boiler B1 became a junction JB at the same point, because the example is about a junction end following (R30.3); the component case is covered by the new tests in `routing.test.ts`.
