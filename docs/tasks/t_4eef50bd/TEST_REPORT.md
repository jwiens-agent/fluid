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
Handoff was followable. 12 existing test cases were edited under L87, replacing requirement R27 (the parameterized property test counted once): segmentGestures "carries the junction with a junction end segment"; routing.test "an end segment attached to a junction gets a jog at the b end" and "an open end moves with the segment"; routing.selected "Up/Down move a horizontal segment...", "a fixed end with its end segment selected gets a jog", "two adjacent segments of one pipe", "two non-adjacent segments of one pipe", "segments on two pipes together with a component and a junction", "the single-segment case becomes [p0+d, p1+s0, p1]...", "keeps selection order with a case-3 pipe..."; routing.tester "with a fixed end, a nudge across the first segment inserts a jog"; routing.property "every segment of every pipe can be dragged by -3..3" (exemption now derived from the input in fix round 1). All assert junction-stays-put in the old rule; they all assert junction-stays-put. The handoff's "Known behaviour" (open far ends travel whole) is real and was confirmed. Not tried in a real browser.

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
