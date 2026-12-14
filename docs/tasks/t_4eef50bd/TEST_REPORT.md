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
Handoff was followable. 10 existing tests were edited under L87 as listed; they all assert junction-stays-put. The handoff's "Known behaviour" (open far ends travel whole) is real and was confirmed. Not tried in a real browser.
