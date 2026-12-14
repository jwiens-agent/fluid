# Test report: V2.1.1-T11 (PR #103, head 03b4563 + tester tests)

Commands (in `ui/`, TMPDIR under ~/scratch/t_4eef50bd): `npx vitest run`, `npm run typecheck`, `npm run lint`, `npx eslint` on the new file.

## Developer tests (segmentJunction.test.ts, 15) — all pass
Criterion 1 (carry, followers, one change/undo), 3 (refused, same object), 4 (pipes and ducts) are covered by cases 1–9 of the handoff; all PASS.

## Tester tests (segmentJunction.tester.test.ts, 4) — all pass
- moveSelected and dragSegment on a connector→junction pipe: connector end keeps its jog and stays fixed, J moves by the sideways part, open follower travels whole, pipe to a far connector stays anchored and rectilinear, a/b unchanged, components unchanged, drawing parses (criterion 1 + 2 + R30). PASS x2
- Move along the segment leaves the junction alone. PASS
- Input not mutated. PASS

## Full suite
139+1 files; all tests pass (2660). typecheck and lint clean.

## Criteria coverage
1, 3, 4: segmentJunction.test.ts. 2: existing connector tests are unedited (diff shows no connector assertion changed) plus my connector case. None uncovered.

## Handoff notes
Handoff was followable. 12 existing test cases were edited under L87, because R27 supersedes their old junction-stays-put assertions (the parameterized property test counted once): segmentGestures "carries the junction with a junction end segment"; routing.test "an end segment attached to a junction gets a jog at the b end" and "an open end moves with the segment"; routing.selected "Up/Down move a horizontal segment...", "a fixed end with its end segment selected gets a jog", "two adjacent segments of one pipe", "two non-adjacent segments of one pipe", "segments on two pipes together with a component and a junction", "the single-segment case becomes [p0+d, p1+s0, p1]...", "keeps selection order with a case-3 pipe..."; routing.tester "with a fixed end, a nudge across the first segment inserts a jog"; routing.property "every segment of every pipe can be dragged by -3..3" (exemption now derived from the input in fix round 1). The 12 edits replace the old junction-stays-put assertions under R27. The handoff's "Known behaviour" (open far ends travel whole) is real and was confirmed. Not tried in a real browser.

## Fix round 1 (tester)
Head under test: 59c5506. Tests added: `ui/src/model/segmentJunction.round1.tester.test.ts` (4 cases).
| Case | Result |
|---|---|
| Two horizontal end segments on one junction, d=(3,-2): J moves by dy only, once; both pipes stay attached, rectilinear | pass |
| Horizontal + vertical end segment on one junction, d=(1,1): J gets (1,1) once | pass |
| Split follower (F2 repro, d=(2,1)): A=(13,9), B=(25,15), F.a=A, F.b=B, ends on anchors, rectilinear | pass |
| Follower with equal end deltas still translates whole, both refs kept | pass |
| Developer `store.junction.test.tsx` (4: F1 + undo, F2 + undo, refusal notice/same doc/no history, single carry undo) | pass |

Regression check: with `routing.ts` swapped to a752cf5's version, the two reviewer repros in `store.junction.test.tsx` and my F1 and F2 cases fail (4 failed, 4 passed); restored afterwards.

Commands (in `ui/`): `npx vitest run src/model/segmentJunction.round1.tester.test.ts src/store.junction.test.tsx` (8 passed); `npx vitest run --maxWorkers=2` (full suite: 2668 passed, no OOM); `npx tsc --noEmit -p .` and `npx eslint src`: clean.

Criteria: architect items 1 (F1), 2 (F2), 3 (L87 derived from input; read in diff, exercised by the property test in the full suite), 4 (store path: undo, refusal), 5 (docs, read in diff) all covered. No engine/ or schema/ changes since a752cf5. Handoff was followable; the handoff says 141 files / 2664 tests, plus my file it is 2668. Minor: TEST_REPORT's handoff-notes paragraph repeats "they all assert junction-stays-put" twice (cosmetic).

## Fix round 2 (tester)
Head under test: f241ddd. Tests added: `ui/src/model/segmentJunction.round2.tester.test.ts` (2 cases).
| Case | Result |
|---|---|
| Developer `segmentJunction.round2.test.ts` (10): tight pair x=13 and x=1,000,000 both storage directions, symmetry over 5 split cases, F2 `[(13,9),(25,9),(25,15)]` | pass |
| Developer `segmentJunction.round2.test.ts` (10 at f241ddd) with `routing.ts` swapped to ada8468's version | 4 failed, 6 passed (both round-2 files together: 4 failed, 8 passed) (a-to-b x=13, a-to-b x=1,000,000, symmetry for both tight pairs), as the handoff claims; restored afterwards |
| Rotated (vertical-anchor) tight pair, x=13 and 1,000,000: reversed storage gives the exact reverse route, same refusal, rectilinear | pass |
| Sweep of every delta -2..2 x -2..2 on a three-point split follower: reversed storage gives the exact reverse route | pass |
Note: my two cases also pass on ada8468 (extra coverage; the regression coverage that fails on the old code is the developer's file).

Full suite (`cd ui && npx vitest run --maxWorkers=2`): 144 files, 2680 tests passed. `npx tsc --noEmit -p .` and `npx eslint src`: clean.
Scope: diff ada8468..f241ddd touches routing.ts (movePipe split branch plus new `splitFollow`), the new test file and docs/tasks only; no engine/ or schema/ change.
Docs (read in diff): TEST_HANDOFF round-1 case wording, TEST_REPORT duplicate sentence, OWNER_GUIDE count pointer fixed.
Criteria: architect required changes 1, 2 (all four regressions) and 3 covered. Handoff was followable; its counts (143 files / 2678) are right without my file.

## Fix round 3 (tester)
Head under test: 4a24453. Tests changed: `ui/src/model/segmentJunction.round2.tester.test.ts` (rotated case replaced by the exact transpose of `tight(x)`; sweep case kept).
| Case | Result |
|---|---|
| Developer `segmentJunction.round2.test.ts` (11, incl. new collapsed-follower case, both storage orders) | pass |
| Same file with `routing.ts` swapped to 02e3520's version | 1 failed, 10 passed (the collapsed case); restored afterwards |
| Transposed tight pair, x=13 and 1,000,000, both storage orders: `refused` false, A=(9,x), B=(9,x-1), F `[(9,x),(9,x-1)]` (reverse for b-to-a), refs intact, rectilinear | pass |
| Sweep of every delta -2..2 x -2..2: reversed storage gives the exact reverse route | pass |
Full suite (`cd ui && npx vitest run --maxWorkers=2`): 144 files, 2681 tests passed. `npx tsc --noEmit -p .` and `npx eslint src`: clean. No engine/ or schema/ change.
Architect item 3 note: the assessment lists SB as `[(9,x),(9,x+12)]`, which is vertical and gives B=(10,x), not (9,x-1). The exact transpose of `tight(x)` has SB horizontal `[(9,x),(20,x)]`, so I used that; it yields the expected A and B. Item 4 wording fixed above (line 20 and the round-2 baseline row).
Handoff was followable.
