# Test report: V2.1.1-T12 (head 8b2ecc1 + fix round 1)

Commands (in `ui/`): `npx vitest run` (full), `npx vitest run src/canvas/select`, `npx tsc --noEmit -p .`, `npx eslint src/canvas/select`.

## Results
- Full suite before the round-1 tester file: 147 files, 2714 tests pass. After it: 148 files, 2716 tests pass. tsc and eslint clean.
- Developer cases in boxKinds.test.tsx (14) and pipeClick.test.tsx (7): pass.
- My `boxKinds.tester.test.tsx` (5 tests): pass. Crossing box touching only the middle of a leg of a U pipe selects it whole; window over the same area selects nothing; window selects fully-inside pipe only; a missing crossing selects nothing; boxSelect follows drag direction and Ctrl adds in order; overlay is solid/`window` and dashed/`crossing`.

## Criteria coverage
1. Click, drag a segment, Ctrl/Shift: pipeClick.test.tsx. 2. Window/crossing and overlay: boxKinds tests plus mine. 3. Ctrl+drag, current view only: boxKinds tests. 4. Delete and colour: pipeClick tests. All covered; none uncovered.

## Handoff notes
Handoff was clear and matched. Manual browser checks were not run. CI result is recorded in the card verdict.

## Fix round 1 additions
- Exact count collected: 147 files, 2714 tests, all pass (was 2707 at 8b2ecc1; the 7 new are 6 in pipeClick.test.tsx and 1 in Inspector.test.tsx).
- Different-leg Shift coverage (pipeClick.test.tsx, Water and Airside each): click leg 0, Ctrl-click B, Shift-click leg 1 of A leaves only B in `selection` and `segments`; same-leg Shift as control; plain click and drag on B still moves B's segment after the removal.
- `canvas.test.tsx` "a pipe segment click..." updated: Shift on leg 1 now also drops leg 0's ref.
- Inspector test (two ducts, Airside, red swatch): fails on main's Inspector.tsx, passes now. Without the selection.ts fix, 4 of the Shift cases fail (checked).

## Tester, fix round 1 (head 1392e22)
All pass. Commands (cd ui, TMPDIR under ~/scratch): `npx vitest run` → 147 files, 2714 pass before my file (2716 with it); `npx tsc --noEmit`, `npx eslint src` clean.
- Developer's 6 Shift cases (Water + Airside): pass. With selection.ts from 8b2ecc1, 4 fail (leg-1 Shift and the drag-after-removal case); the same-leg controls pass, as expected.
- Inspector two-duct colour test: pass; with main's Inspector.tsx it fails (verified, then restored).
- My file `ui/src/model/shiftRemove.round1.tester.test.ts` (2 cases): every leg index of a 3-ref route removes all its refs and keeps other routes; unselected route is a no-op and inputs are not mutated. Pass.
- Criteria 1–4 of the architect's list are covered. Unclear/wrong in the handoff: none. Docs edits seen in the diff match the request.

## Round 2 re-verification (head 4ee7ffc, tests and docs only)
- `cd ui && npx vitest run` → 148 files, 2716 tests pass. tsc and eslint clean.
- canvas.test.tsx: P3-T7 Ctrl guard restored (P2 leg 0 stays after Ctrl-click on C1); test renamed to "...Shift removes the whole route". Pass.
- pipeClick.test.tsx (Water, Airside): B bent, separate plain click on leg 1, 40 px drag, B = (30,20),(42,20),(42,28),(46,28), far end and A unchanged. Pass.
- Docs: 5 tests and both counts in this report; OWNER_GUIDE credits the reviewer (comment 7716371603, by jwiens-bot, checked); L87 edit 2 in TEST_HANDOFF.md and in the PR description. All present.
- No new test file this round; no production code changed. Criteria: none uncovered.
