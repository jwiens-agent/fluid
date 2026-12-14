# Owner guide: V2.1.1-T11 Junctions move with a moved segment

## What changed and why
When you drag or arrow-nudge the first or last piece of a pipe (or duct) and that end sits on a junction, the junction now moves with the piece (SPEC R27). The junction's other pipes follow and stretch, with jogs where needed. Before, the junction stayed put and a jog was added. An end on a component connector still stays put with a jog. One drag or press is one undo step. A move that would break the drawing is refused with the usual notice.

## Run it
```
cd ui && npm ci && npm run dev
```
Open the printed address in a browser.

## Manual checks
1. Draw a boiler, a junction and two pipes off the junction, or open an existing drawing with a junction. Click the end piece of a pipe that ends at the junction and drag it sideways. Expect: the junction moves the same amount, the other pipes stretch with it, all pieces stay horizontal or vertical. To see the stretching, make sure the pipe's far end is anchored (on a component connector or another junction). A pipe whose far end is open has nothing to stretch against and travels whole with the junction.
2. Press Ctrl/Cmd+Z once. Expect: everything goes back.
3. Select the piece and press an arrow key across it. Expect: the junction moves one square. An arrow along the piece changes nothing.
4. Drag an end piece attached to a component connector. Expect: the end stays on the connector and a small jog appears (as before).
5. Switch to the Airside view and repeat 1 to 3 on ducts. Expect: same result.
6. Drag far outside the drawing area. Expect: the notice appears and nothing changes.

## Files to read, in order
1. `ui/src/model/routing.ts`: `moveSelected` finds the junctions carried by moved end segments and moves them by the sideways part of the move. `dragSegment` hands junction-end drags to it.
2. `ui/src/model/segmentJunction.test.ts`: the new tests (pipes and ducts).
3. The edited old tests listed in `TEST_HANDOFF.md` (each asserted a junction stays put).
4. `docs/OWNER_GUIDE.md` section 7.6: wording updated.

## Known limits
- Only the first and last piece of a pipe carry a junction.
- A pipe on the carried junction with an open far end travels whole, as with any junction move.
- Not tested by hand in a browser; unit tests and the full suite pass (the current count is in `TEST_REPORT.md`).
- Fix round 1: selecting two end segments that share a junction moves the junction one square, not two; a pipe between two junctions that move by different amounts is routed to both, so it stays connected at both ends. Both are covered by `ui/src/store.junction.test.tsx`.
- Fix round 2: that between-two-junctions pipe is now routed from both final anchors at once, so the result no longer depends on which end is stored as `a` (before, a tight pair could be refused or get a small loop). Covered by `ui/src/model/segmentJunction.round2.test.ts`.

Kanban card: t_4eef50bd
