# Test handoff: V2.1.1-T11 Junctions move with a moved segment

Branch `feat/v2-1-1-t11` (from main 774b5bf). UI only: `ui/src/model/routing.ts`. No engine or schema change.

## Setup
```
cd <worktree>/ui
npm ci
```

## Full suite
`npx vitest run` → **2656 passed, 139 files**. Also `npm run typecheck` and `npm run lint` are clean.

## Test cases (new file `ui/src/model/segmentJunction.test.ts`, 15 tests)
Star drawing: junction J (5,5) with P1 (open end → J, horizontal (0,5)-(5,5)), P2 (J → junction K (5,0), vertical), P3 (J → open end (10,5)).
1. Move P1 segment 0 by (0,1) (`moveSelected`, the gesture and nudge path). Expect J at (5,6), P1 `[(0,6),(5,6)]`, P2 `[(5,6),(5,0)]`, P3 `[(5,6),(10,6)]`, all rectilinear, result passes `parseDrawing`. Criterion 1.
2. Same move: `a`/`b` of P1, P2, P3 are unchanged (no connection change except by the R30 geometric rule). Criterion 1 + R30.
3. `dragSegment(doc, P1:0, 1)` gives the same result as 1. Criterion 1.
4. Move by (0,-4): P2 shrinks to `[(5,1),(5,0)]`. Move by (0,-5) (J lands on K): the result stays rectilinear, no zero-length segment, valid.
5. Move by (0, 2,000,000): refused; the returned document is the same object as the input. Criterion 3.
6. Cases 1 to 5 are run twice: pipes (water view) and ducts (airside lens through `withLens`/`viewDoc`). Criterion 4.
7. Multi-segment pipe Q (A, K): only the end segment at K carries K; moving the middle segment moves no junction. An open stub on K travels with it.
8. A one-segment pipe between two junctions moves both junctions.
9. The input document is never mutated. A selected junction still moves by the full delta.

## Existing tests edited under L87 (rule replaced: R27)
Each asserted that a junction end stays put and gets a jog; the junction now moves and there is no jog. No connector assertion changed.
- `routing.test.ts`: "an end segment attached to a junction gets a jog at the b end", "an open end moves with the segment" (the m3 case at junction J1).
- `routing.tester.test.ts`: "with a fixed end, a nudge across the first segment inserts a jog at the end" (end is a junction).
- `routing.selected.test.ts`: "Up/Down move a horizontal segment…", "a fixed end with its end segment selected gets a jog", "two adjacent segments of one pipe", "two non-adjacent segments of one pipe", "segments on two pipes together with a component and a junction", "the single-segment case…", "keeps selection order with a case-3 pipe…".
- `routing.property.test.ts`: the drag property no longer expects other pipes on a carried junction to be unchanged.
- `segmentGestures.test.tsx`: "keeps the attached end and adds a jog at a junction end segment" became "carries the junction with a junction end segment (R27, no jog)".
Check that the connector tests ("…attached to a connector gets a jog and the end stays fixed", and the others) are unedited: `git diff main -- ui/src | grep connector` shows nothing removed.

## Edge cases to try by hand
- Drag an end segment on a junction with the mouse, then Ctrl+Z once: everything returns (one step).
- Nudge with arrow keys across and along an end segment: across moves the junction, along does nothing.
- A segment end on a component connector still jogs.
- Switch to the Airside view and repeat with ducts.
- Drag so the move leaves the drawing area: notice shows, nothing changes.

## Known behaviour
A pipe on the carried junction whose far end is open travels whole (existing junction-move rule). A far end on a connector or another junction stays put and the pipe stretches.

## Fix round 1 (architect assessment on PR #103, comment 7713557781)

Setup: `cd ui && npm ci`. Run the full suite with `cd ui && npx vitest run` (use `--maxWorkers=2` on a small machine; the full run can be killed for memory otherwise). Expected: 141 files, 2664 tests, all pass.

Changes: (1) `moveSelected` carries each junction once per axis (a junction requested by two end segments of the same axis moves once; by a horizontal and a vertical one, gets (dx,dy)). (2) An unselected pipe whose two ends move by different deltas is end-followed at both ends (`movePipe`, `split`), so both `a` and `b` survive. (3) The L87 exemption in `routing.property.test.ts` ("every segment of every pipe can be dragged") is derived from the input: carried junctions = junction at index 0 / last segment, moved by exactly the offset on the sideways axis; every other junction and every pipe not on one is unchanged. (4) New `ui/src/store.junction.test.tsx` drives moves through `moveSelection`.

Test cases (all in `ui/src/store.junction.test.tsx`, run `npx vitest run src/store.junction.test.tsx`, expect 4 passed):
1. F1 repro. L `[(5,8),(13,8)]` b=J, R `[(13,8),(21,8)]` a=J, J(13,8); select L0 and R0, `moveSelection({0,1})`. Expect J=(13,9) (one square), L.b and R.a still J, L=[(5,9),(13,9)], R=[(13,9),(21,9)], rectilinear, one history entry, one undo restores the document. Fails on a752cf5 (the move was refused and J stayed put).
2. F2 repro. A(13,8), B(23,15), SA `[(5,8),(13,8)]` b=A, SB `[(23,15),(23,25)]` a=B, F a=A b=B `[(13,8),(23,8),(23,15)]`; select SA0 and SB0, move (2,1). Expect A=(13,9), B=(25,15), F=[(13,9),(25,9),(25,15)], F.a=A, F.b=B, rectilinear, one undo restores. Fails on a752cf5 (F.b dropped).
3. Refused carry: select L0, move (0,2000000). Expect the notice "That move would leave the drawing area.", `doc` is the same object, no history entry.
4. Single carry through the store: one undo restores.

Edge checks: all the earlier cases of this handoff still pass unchanged (`segmentJunction.test.ts`, `segmentJunction.tester.test.ts`); the 12 edited L87 cases are listed in TEST_REPORT.md.

## Fix round 2 (developer)
Change: `movePipe` (split branch) now routes an unselected follower whose two ends move by different deltas from both final anchors at once (`splitFollow` in `ui/src/model/routing.ts`). Two-point route: `normalizeRoute(defaultRoute(newA, newB))`. Longer routes: p0 and p(n-1) move by their own deltas, p1 and p(n-2) slide sideways, then normalize once. The result no longer depends on which end is stored as `a`.

Tests: `cd ui && npx vitest run src/model/segmentJunction.round2.test.ts`, expect 10 passed (4 of them fail on ada8468: the a-to-b storage at x=13 and x=1,000,000, and the symmetry check for both tight pairs).
1. Tight pair (A=(x,8), B=(x,9), SA `[(x-8,8),A]`, SB `[B,(x,20)]`, F between A and B; select SA0 and SB0, move (-1,1)), x=13 and x=1000000, F stored both ways: `refused` false, A=(x,9), B=(x-1,9), F is the straight two-point route, `a`/`b` intact.
2. Direction symmetry over five split cases (tight x=13, tight x=1000000, three-point, F2, four-point): the reversed-storage result is the exact reverse of the forward result.
3. F2 case still gives `[(13,9),(25,9),(25,15)]`.
Full suite: `cd ui && npx vitest run`, expect 143 files, 2678 passed. tsc and eslint clean.
Docs: TEST_HANDOFF round-1 case 1 wording, TEST_REPORT duplicate sentence and OWNER_GUIDE count pointer fixed.

## Fix round 3 (developer)
Change: in `movePipe` (split branch only, `ui/src/model/routing.ts`), when the follower route collapses (first point equals last point, both anchors coincide), the fixed 1x1 detour from `defaultRoute(p,p)` is oriented by the end ids: kept if `pipe.a.id < pipe.b.id`, otherwise reversed. `defaultRoute` and `normalizeRoute` are unchanged. The refusal at the positive drawing limit is unchanged.

Test: `cd ui && npx vitest run src/model/segmentJunction.round2.test.ts`, expect 11 passed (the new test fails without the change).
1. Collapsed follower: A=(13,8), B=(14,9), SA `[(5,8),A]` b=A, SB `[B,(14,20)]` a=B, F `[(13,8),(14,8),(14,9)]`; select SA0 and SB0, move (-1,1). Expect `refused` false, A=B=(13,9), F route `[(13,9),(14,9),(14,10),(13,10),(13,9)]` when stored a-to-b, the exact reverse when stored b-to-a, refs `a`/`b` intact in both.
Full suite: `cd ui && npx vitest run`, expect 144 files, 2681 passed (local, this head).

For the tester (not done by the developer):
- Item 3: in `segmentJunction.round2.tester.test.ts` (lines ~27-48) replace the "rotated tight pair" with the exact transpose of `tight(x)`: A=(8,x), B=(9,x), SA `[(8,x-8),(8,x)]` b=A, SB `[(9,x),(9,x+12)]` a=B, F `[(8,x),(9,x)]`, delta (1,-1), x=13 and 1,000,000. Assert both storage orders commit, A=(9,x), B=(9,x-1), F exactly `[(9,x),(9,x-1)]` (reverse for b-to-a), refs intact. No refusal accepted.
- Item 4: TEST_REPORT.md line 20: say the 12 edits replace the old junction-stays-put assertions because R27 supersedes them (not that R27 was replaced). Line 43: label the baseline as both round-2 files (4 failed / 8 passed) or the developer file alone (4 failed / 6 passed).
- CI: `portability (macos)` was cancelled before; re-run on the new head. Gate is green `ci` + `portability (windows)`.
