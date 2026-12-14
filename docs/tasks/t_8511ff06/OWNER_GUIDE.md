# V2.1.1-T9: connections come from geometry; components move alone

Kanban card: t_8511ff06 (owner approval needed before merge)

## What changed and why
You asked that dragging a component must not drag its pipes and ducts, and that
a connection exists only where a pipe end and a connector sit on the same canvas
point. That is now the rule (SPEC R30):

- An end is connected when it lies on the same grid point as exactly one matching connector or junction. Where several are on that point, the end keeps a saved reference that names one of them; otherwise it is open. An end you draw onto such a point is always open. The program works this out after every edit, on load, and on undo and redo. The saved file still stores `a`/`b`, so the engine is untouched.
- Moving a component (drag or arrow keys) moves only the component. The pipes stay, and the end it left becomes open.
- Moving a connector onto an open end connects it.
- Dragging a junction still carries its pipes and ducts (R30.3, your decision).
- A connector layout change (sides or arrangement) no longer cuts or removes any section. Ends whose connector moved away become open. The "N sections removed" notice is gone.
- A route that passes over a connector without ending there does not connect. Two connectors on one point leave a new end open.
- **Rule B (your decision, 2026-12-12):** when several matching connectors share the grid point of a pipe or duct end, the end's existing stored reference breaks the tie, if it names one of them. With no such reference the end stays open. This keeps older drawings that stack two connectors on one point (for example B1 out and B2 in both at (12,10)) opening with the connections they had. It holds on load and on every edit, because it lives in `connectByGeometry`. Edits that stack connectors are not refused. The pipe and duct tool follows the same rule: an end you click onto a point with two or more connectors or junctions is committed open, at the start or the finish, whatever order the components are in.
- A pipe that is selected moves its whole route by the move distance, whatever its ends are attached to; the program then re-derives which ends are connected (70.3.3).

## Run it
```
cd ui
npm ci
npm run dev
```
Open the URL it prints.

## Manual checks
1. Place a boiler and a coil, draw a pipe from the boiler out port to the coil in port. Drag the boiler down. Expected: the pipe stays put, its boiler end is open (shown as an open end), the coil end is still connected.
2. Press Ctrl/Cmd+Z. Expected: the boiler returns and the pipe end is connected again (one step). Then redo step 1 (drag the boiler away again) so the pipe end is open for the next check.
3. Drag the boiler so its out connector lands exactly on the open pipe end. Expected: connected again. To check Calculate, start the engine API in a second terminal first, as the README describes (`cargo run -p fluid-api`, from the repository root; it listens on http://127.0.0.1:8080), then press Calculate: the request carries the connection.
4. Select the boiler, press the arrow keys. Expected: the same as a drag, one undo step per press.
5. Drag a junction that has pipes. Expected: its pipes follow it.
6. Select the boiler, change Connector sides in the Inspector. Expected: every pipe keeps its full route, the end that lost its connector is open, no notice. Repeat for a coil in Water and Airside view, and for a room.
7. (Until V2.1.1-T12, a click on a pipe selects only that piece of pipe.) Draw a straight pipe from the boiler out port to the coil in port. Click the boiler, Ctrl/Cmd+click the coil, Ctrl/Cmd+click the pipe, then drag the group down. Expected: the boiler, the coil and the pipe piece move together, but the pipe's two ends stay on the old connector spots with short jogs, so both ends show as open (a piece of pipe is a segment selection, not a selected pipe). Press Ctrl/Cmd+Z: everything returns, connected, in one step. Selecting whole pipes comes with V2.1.1-T12; until then the whole-route move of a selected pipe (70.3.3) is a model-level behaviour, checked by the unit tests `routing.test.ts` and the store test in `store.test.ts`, not by a click in the editor.

## Files worth reading, in order
1. `ui/src/model/connect.ts`: the pure geometric pass (`connectByGeometry`).
2. `ui/src/model/lens.ts`: `settle`, runs the pass through the Water/Airside view.
3. `ui/src/model/routing.ts`: `endState` (a component moves alone, a junction carries), and the settle call after moves.
4. `ui/src/model/layout.ts`: no more cutting; the notice is removed.
5. `ui/src/store.ts`: the pass in the single commit path; `ui/src/model/checkDrawing.ts`: the pass on load.
6. Tests: `connect.test.ts`, `connect.property.test.ts`, `connect.compat.test.ts` (every loadable fixture, pass off versus on), `checkDrawing.connect.test.ts` and `ui/src/store.connect.test.tsx` (the two load and commit passes), `ui/src/canvas/componentMove.test.tsx` (including a walk of step 7).

## Known limits
- Two `engine-invalid` v3 examples change on load, by value, because they name an object on the wrong network, which the editor cannot produce (decision D1, **confirmed by the owner, 2026-12-12**):
  - `schema/examples/v3/engine-invalid/duct-end-at-chiller.json`: duct D1 end `a` is `{CH1, out}` (a chiller water port) before, `{C1, out}` (the Air side coil whose air connector lies on that point) after.
  - `schema/examples/v3/engine-invalid/pipe-end-at-room.json`: pipe P1 end `b` is `{R1, in}` (a room air port) before, `{J1}` (the junction on that point) after.
  - Why this is accepted: R30.1 makes a connection purely geometric and only the right medium counts, so a pipe reference to a room air port, or a duct reference to a chiller water port, was never a connection. The engine still sees the original references when these files are posted directly, so the engine tests are unaffected. Every other loadable fixture (v1, v2, v3 under `schema/examples/**` and `engine/tests/golden/**`) keeps every `a`/`b` exactly; `connect.compat.test.ts` checks that file by file.
- Box selection picks only components and junctions until V2.1.1-T12. If you box-select a component and a junction and drag, a pipe between them follows the junction at one end and stays at the component's old spot at the other, and that end opens.
- Rule B depends on the saved reference as well as on geometry at a stacked point: if you move a component so that its connector lands on an end that is already connected, the end keeps its connection, and the moved component's connector shows the existing unconnected-port error. An end with no reference on a stacked point stays open. A stored reference that names a connector not on the point is re-derived (one match there) or opened (several), as in D1.
- If a moved connector lands on an open end while another pipe already ends on that connector, both ends connect to it, and Calculate reports the existing error for more than one pipe on one port.
- Tests that encoded the old behaviour (end follow, section cut, notice) were rewritten as allowed by L87; see the table below.
- Not tested by hand in a real browser; checks are jsdom tests. Step 7 is walked in `componentMove.test.tsx` (the pipe is the one already in the test drawing, and the pipe piece is selected with `addSegment`, the store action behind a Ctrl/Cmd+click).
- Rooms moving alone and ducts follow the same rule, covered by the model tests; the coil (Water and Airside) and room layout paths have UI tests.

## L87: existing tests edited (old rule, replacing requirement)
One row per named test (`it`) or per parameterized declaration (`it.each`). Each edit asserts a rule that this task replaces: component end-follow (R30.2, 70.3.3), selected-pipe end-follow (R30.1, 70.3.3), or the section cut and the notice (R26.2, 70.3.4). "Removed" means the old test is gone and the row after it is its replacement.

| File | Test | Old rule | Replaced by |
|---|---|---|---|
| `canvas/select/select.test.tsx` | removed: "a pipe between a moved and a fixed object follows (end follow)" | component end-follow | R30.2 / 70.3.3 |
| `canvas/select/select.test.tsx` | "a component moves alone: its pipe stays and the end it left opens (R30)" | (replacement) | R30.2 / 70.3.3 |
| `inspector/connectors.test.tsx` | removed: "a side change cuts only the moved end section, leaves an open end, shows the count, one undo" | section cut, count notice | R26.2 / 70.3.4 |
| `inspector/connectors.test.tsx` | "a side change leaves every route in place, opens the end that lost its connector, shows no notice, one undo (R26.2)" | (replacement) | R26.2 / 70.3.4 |
| `inspector/connectors.test.tsx` | removed: "an arrangement change also cuts and shows the notice" | section cut, notice | R26.2 / 70.3.4 |
| `inspector/connectors.test.tsx` | "an arrangement change also keeps the route, opens the end and shows no notice" | (replacement) | R26.2 / 70.3.4 |
| `inspector/roomConnectors.test.tsx` | removed: "a layout change keeps the unchanged rule: the duct end on the moved connector is cut (T9 changes it)" | section cut | R26.2 / 70.3.4 |
| `inspector/roomConnectors.test.tsx` | "a layout change keeps the duct route, opens the end that lost its connector and shows no notice (R26.2)" | (replacement) | R26.2 / 70.3.4 |
| `model/connectors.contract.test.ts` | removed: "moveObjects keeps a pipe attached to a right-layout corner port" | component end-follow | R30.2 / 70.3.3 |
| `model/connectors.contract.test.ts` | "moveObjects leaves the pipe of a moved right-layout corner port in place, with its end open" | (replacement) | R30.2 / 70.3.3 (moving back reconnects) |
| `store.segments.test.tsx` | removed: "is one history entry, shows the cut notice, and undo restores the cut pipes too" | section cut, notice | R26.2 / 70.3.4 |
| `store.segments.test.tsx` | "is one history entry, keeps every route, shows no notice, and undo restores the ends" | (replacement) | R26.2 / 70.3.4 |
| `store.segments.test.tsx` | removed: "keeps segment refs only on routes the change left alone" | refs lost with cut routes | R26.2 / 70.3.4 |
| `store.segments.test.tsx` | "keeps every segment ref: a layout change leaves all routes alone (R26.2)" | (replacement) | R26.2 / 70.3.4 |
| `store.views.test.tsx` | "moving a room, a coil and a duct segment together is one undo step" (assertion edited: duct end stays at (12,30) and opens) | the duct end followed the moved coil | R30.2 / 70.3.3 |
| `model/layout.test.ts` | removed: "has the exact texts" (the `layoutNotice` texts) | count notice | R26.2 / 70.3.4 (`layoutNotice` is gone) |
| `model/layout.test.ts` | "has the exact refusal text, and no layoutNotice any more" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.test.ts` | "swaps the pipe port on the component and nothing else": lost `removed` assertion | `removed` count | R26.2 / 70.3.4 |
| `model/layout.test.ts` | the `it.each` declaration "sides: every ordered pair..." and its `%s -> %s` case: lost `removed` assertions | `removed` count 0/1 | R26.2 / 70.3.4 |
| `model/layout.test.ts` | removed: "self-pipe with 1 and 3 segments" | section cut | R26.2 / 70.3.4 |
| `model/layout.test.ts` | "self-pipe with 1 and 3 segments keeps its route and opens both ends" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.test.ts` | removed: "two pipes on one port are both cut" | section cut | R26.2 / 70.3.4 |
| `model/layout.test.ts` | "two pipes on one port both stay, with open ends" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.test.ts` | removed: "a pipe between two changed components loses both end sections; 2 segments go entirely" | section cut | R26.2 / 70.3.4 |
| `model/layout.test.ts` | "a pipe between two changed components keeps its whole route with both ends open" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.test.ts` | removed: "pipes on other components are untouched and junctions are kept" | removal count | R26.2 / 70.3.4 |
| `model/layout.test.ts` | "pipes on other components are untouched and junction ends are kept" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.test.ts` | "returns the same reference when nothing changes" (arrangement no-op): lost its `removed` assertion | `removed` count 0 | R26.2 / 70.3.4 |
| `model/layout.test.ts` | "a refusal returns the input doc" (R-VALID refusal): lost its `removed` assertion | `removed` count 0 | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "section removal" group, removed: "multi-segment pipe loses first point; end key deleted; removed 1" | section cut | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "multi-segment pipe keeps its whole route; its a end opens" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "section removal" group, removed: "single-segment pipe is deleted" | pipe deleted | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "single-segment pipe stays" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "section removal" group, removed: "self pipe of 3 segments: both ends cut, removed 2" | section cut | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "self pipe of 3 segments: both ends open, route kept" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "section removal" group, removed: "self pipe of 1 segment is deleted, removed 1" | pipe deleted | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "self pipe of 1 segment stays, both ends open" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "section removal" group, removed: "junction pipe is kept when only its component end is cut" | section cut | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "junction pipe keeps its route; only the component end opens" | (replacement) | R26.2 / 70.3.4 |
| `model/layout.tester.test.ts` | "out->in, twice returns to the original": lost its `removed` assertion | `removed` count | R26.2 / 70.3.4 |
| `model/routing.test.ts` | "end follow (E12)" group, removed: "single-segment pipe becomes defaultRoute" | component end-follow | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "end follow (E12)" group, removed: "keeps every bend except the first segment far point (horizontal first segment)" | component end-follow | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "end follow (E12)" group, removed: "vertical first segment slides p1 in x" | component end-follow | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "end follow (E12)" group, removed: "moving along the first segment collapses it via normalize" | component end-follow | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "end follow (E12)" group, removed: "a pipe whose ends both move translates" | end-follow of a pipe between moved components | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "end follow (E12)" group, removed: "coinciding ends fall back to the defaultRoute detour" | component end-follow | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "end follow (E12)" group, removed: "component whose attached port anchor would pass the limit is refused although its centre stays in range" | R-VALID refusal through a followed end | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "a moved component leaves its pipes in place, with the end it left open" | (replacement) | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "every pipe of a moved component stays (ac5-bent)" | (replacement) | R30.2 / 70.3.3 |
| `model/routing.test.ts` | "moving a component away and back reconnects" | (replacement) | R30.1 / 70.3 |
| `model/routing.test.ts` | "moving a junction reshapes its pipes at the end (junction drags carry, R30.3)" | (replacement) | R30.3 / 70.3.3 |
| `model/routing.test.ts` | "a pipe between a moved component and a moved junction follows only the junction" | (replacement) | R30.2, R30.3 / 70.3.3 |
| `model/routing.test.ts` | "a selected pipe travels with its selected component and stays connected" | (replacement) | R30.2 / 70.3.3 |
| `model/routing.test.ts` | removed this round: "a selected open pipe translates; a selected pipe with fixed end stays" (a selected pipe with a fixed end kept its route) | selected-pipe end-follow | R30.1 / 70.3.3: a selected pipe translates its whole route |
| `model/routing.test.ts` | "a selected open pipe translates; a selected pipe between unselected components translates whole and opens both ends (70.3.3)" | (replacement, this round) | R30.1 / 70.3.3 |
| `model/routing.test.ts` | "a component whose port anchor passes the limit still moves alone (L87: it no longer drags the pipe end past the limit)" | R-VALID refusal through a followed end | R30.2 / 70.3.3 |
| `model/routing.selected.test.ts` | removed: "the 25.4 worked example, and Phase 2 end follow without the selected segment" | component end-follow | R30.2 / 70.3.3 |
| `model/routing.selected.test.ts` | "the 25.4 worked example (a junction end), and Phase 2 end follow without the selected segment" | (replacement; B1 became junction JB, see input edits) | R30.3 / 70.3.3 |
| `model/routing.selected.test.ts` | "segments on two pipes together with a component and a junction" | component end-follow expectations | R30.2 / 70.3.3 |
| `model/routing.selected.test.ts` | "the single-segment case becomes [p0+d, p1+s0, p1]; without the segment it is the Phase 2 route" | component end-follow expectations | R30.2 / 70.3.3 |
| `model/routing.selected.test.ts` | "invariants over 1,200 random selections" (edited twice: round 1 for component ends; this round, a selected pipe may open or switch ends because it travels whole) | an end only opens when its component moves; selected-pipe end-follow | R30.2, R30.1 / 70.3.3 |
| `model/routing.tester.test.ts` | "component and junction move by d, fixed-end pipe uses the level pass, open-ended R shifts its segment" (P1 route expectation) | component end-follow | R30.2 / 70.3.3 (B1 moved alone, so the fixed end keeps its place) |
| `model/routing.rvalid.tester.test.ts` | removed: "2. boiler centre in range but out-port anchor would reach 1,000,001: refused; smaller step accepted" | the port anchor past the limit refuses the move | R30.2 / 70.3.3 |
| `model/routing.rvalid.tester.test.ts` | "2. boiler centre in range, out-port anchor past 1,000,000: moves alone, the pipe stays and opens (L87)" | (replacement) | R30.2 / 70.3.3 |
| `model/routing.property.test.ts` | removed: "200 random moves/nudges/drags keep invariants; a/b never change; input not mutated" | a/b never change on any move | R30.1 / 70.3.3: a segment drag may land an open end on a connector |
| `model/routing.property.test.ts` | "200 random moves/nudges/drags keep invariants; a segment drag may only add a reference, never remove one; input not mutated" | (replacement) | R30.1 / 70.3.3 |

Fix round 4 (start re-derived at finish) changed no existing pipe-tool test either: `pipeTool.test.ts` and `pipeTool.tester.test.ts` pass unedited, so there is no new L87 row for L90. Round 4 only rewrote two tests added on this branch in round 3 (the connector plus junction test in `t9r3.pipeStacked.test.ts`, and the `sel.has` test in `model/routing.selected.test.ts`) and added `t9r4.interleaved.test.ts`.

Fix round 3 changed no existing pipe-tool test (`pipeTool.test.ts`, `pipeTool.tester.test.ts` pass unedited), so there is no new L87 row for L90. The new tests are additions: `t9r3.pipeStacked.test.ts` and one test in `model/routing.selected.test.ts`.

Input edits, forced by the new rules:
- `layout.test` route `three`: its last bend `(8,0)` was removed, because the old drawing only parsed after the cut shortened it; now the route is kept whole and must be valid as given.
- `routing.selected` worked example: boiler B1 became a junction JB at the same point, because the example is about a junction end following (R30.3); the component case is covered by the new tests in `routing.test.ts`.
