# Test handoff: V2.1.1-T9 (card t_8511ff06), branch wt/t_8511ff06

## Setup
```
cd ui
npm ci
```
## Full suite (expected: 135 files, 2605 tests, all pass; was 2597 before fix round 2)
```
npx vitest run
npx tsc -b
npx eslint .
```
## Test cases
| # | What | Input | Expected | Criterion |
|---|------|-------|----------|-----------|
| 1 | Drag a component | `src/canvas/componentMove.test.tsx` "drag" | pipe route unchanged, end it left undefined, other end kept, one undo step restores the doc | AC1 |
| 2 | Arrow nudge | same file, "nudge" | one history entry per press, pipe stays, moving back reconnects | AC1 |
| 3 | Land connector on end | same file, "moving a connector onto a pipe end" | `a` reference present in the doc that Calculate posts | AC1 |
| 4 | Junction drag | same file | pipe follows junction, ref kept, one undo step | AC1 |
| 5 | Layout change | same file "layout change", plus `inspector/connectors.test.tsx`, `roomConnectors.test.tsx`, `store.segments.test.tsx` | all routes unchanged, open end, `notice` null | AC2 |
| 6 | Pass over a connector, mid-pipe junction | `model/connect.test.ts` | pass-over does not connect; end on a junction connects | AC3 |
| 7 | Two connectors on one point | `model/connect.test.ts` | an end with no stored reference stays open; with a stored reference naming one of them it keeps it (rule B) | AC4, R30.5 |
| 8 | Fixtures: pass off versus on | `model/connect.compat.test.ts` | exactly two differences by value (the two engine-invalid files); lower bounds on loaded counts | AC5 |
| 9 | Idempotent, fast | `model/connect.property.test.ts`, "takes under 5 ms" | idempotent, <5 ms with 500 objects | AC6 |
## Edge cases to try by hand
- UI check: follow owner-guide step 7 (group move of boiler, coil and a pipe piece; both ends open; one undo restores).
- Whole-pipe movement (a selected pipe translates its whole route) is a **model-level check** until V2.1.1-T12 lets you select whole pipes: run `npx vitest run src/model/routing.test.ts src/store.test.ts` (see fix round 2 below).
- Undo/redo after a move: one step each.
- Load a saved drawing whose ends no longer match geometry: ends are corrected on load.
- No file under `engine/` or `schema/` is changed: `git diff --stat main -- engine schema` is empty.

## Fix round 1 (architect's required changes 1 to 12)
Run the full suite as above: expected **135 files, 2597 tests**, all pass, plus `npx tsc -b` and `npx eslint .` clean.

| # | What | Where | Expected |
|---|------|-------|----------|
| 1 | AC5 walks every loadable fixture with the pass off versus on | `ui/src/model/connect.compat.test.ts` (`vi.mock('./connect')` is the identity) | Exactly two differences: `v3/engine-invalid/duct-end-at-chiller.json` D1.a `{CH1,out}` to `{C1,out}`; `v3/engine-invalid/pipe-end-at-room.json` P1.b `{R1,in}` to `{J1}`. Loaded: at least 6 v1, 16 v2, 35 v3 |
| 2 | Mutant for the store pass | in `ui/src/store.ts` `applyDoc`, comment out `next = connectByGeometry(next)`, run `npx vitest run src/store.connect` | `store.connect.test.tsx` fails (restore the line afterwards) |
| 3 | Mutant for the load pass | in `ui/src/model/checkDrawing.ts` replace `connectByGeometry(checked.doc)` with `checked.doc`, run `npx vitest run src/model/checkDrawing.connect` | both tests in `checkDrawing.connect.test.ts` fail (restore afterwards) |
| 4 | Airside coil, AC2 | `componentMove.test.tsx` "Air side coil in the Airside view" | duct route unchanged, coil end undefined, water pipes equal, `notice` null, one undo restores the doc |
| 5 | AC1 posts through a mocked fetch | `componentMove.test.tsx` "moving a connector onto a pipe end..." | the body posted to `/api/v1/calculate` has P1 `a` `{B1,out}` and `b` `{C1,in}` |
| 6 | R26.1 | `ui/src/model/connect.ts` | no `PORTS`, no `coil_type` test; ports come from `portsOf` in `kinds.ts` (`kinds.source.test.ts` passes) |
| 7 | Owner guide step 7 | `componentMove.test.tsx` "step 7 of the owner guide, walked" | group moves, pipe ends stay at (12,10) and (28,10) with jogs, both ends open, one undo restores |
| 8 | Property test says what its title says | `connect.property.test.ts` | every derived end has exactly one match on its point; every open end has none or several |
| 9 | `store.segments.test.tsx` setConnectorLayout | one end of `expected.doc` is undefined that BENT had |
| 10 | Titles and docstrings | `routing.property.test.ts:53`, `routing.ts` top docstring and `moveObjects` docstring | read as "a segment drag may only add a reference, never remove one" and "component ends stay fixed unless their pipe is selected (70.3.3)" |
| 11 | Scope | `git diff --stat origin/main...HEAD -- engine schema` | empty |

### Item 12 (for the tester, re-test round)
Edit the "direct" AC5 test in `ui/src/model/connect.tester.test.ts` (it was left untouched on purpose). It runs the pass on parsed output, which only proves idempotence. Make it compare the raw file references against the parsed ones, or mock the pass off as `connect.compat.test.ts` does, with the same two named exceptions. The TEST_REPORT must not claim "Uncovered criteria: None" without these tests. The existing test still passes as it is.

## Fix round 2 (architect's comment 7645311533, owner rule B)
Merge: origin/main (T2 engine, 891f9c2) merged in, no conflicts. Full suite: **135 files, 2605 tests**, all pass; `npx tsc -b`, `npx eslint .` clean. Run from `ui/` with TMPDIR set to a scratch folder.

| # | What | Where | Expected |
|---|------|-------|----------|
| 1 | Whole-route move, one attachment outside the group (70.3.3) | `model/routing.test.ts` "regression: a selected pipe moves whole when one attachment is outside the group" | select `['B1','P1']`, delta (0,3): P1 route `[(6,8),(10,8)]`, `a={B1,out}`, `b` undefined; `moveSelected` gives the same doc |
| 2 | Selected pipe, one end on an unselected junction | same file, "...one end on an unselected junction translates and that end opens" | P2 translates whole, `a` undefined; both APIs equal |
| 3 | Selected pipe, both ends on unselected components | same file, "...both ends on unselected components translates and opens both ends (both APIs)" and the replaced "a selected open pipe translates; ..." | whole route translates, `a` and `b` undefined |
| 4 | Store drag is one undo step | `src/store.test.ts` "T9 fix round 2" | route `[(12,13),(28,13)]`, `a={B1,out}`, `b` undefined, history +1; undo restores the original doc |
| 5 | Rule B, tie-break | `model/connect.test.ts` "rule B: ..." (5 tests) | stored reference to one of the stacked connectors is kept (either one); reviewer repro (B1 out and B2 in at (12,10)) keeps both pipes' references; no reference stays open; a reference to a connector not on the point is opened or re-derived (D1); holds on `parseDrawing` and after `settle` |
| 6 | Mutant: remove the tie-break | in `ui/src/model/connect.ts` `derive`, replace `if (stored === undefined) return undefined` by `return undefined`, run `npx vitest run src/model` | 3 tests fail (the first, second and fifth "rule B" tests in `connect.test.ts`); restore afterwards |
| 7 | AC5 walk still shows exactly two D1 differences; idempotence property | `connect.compat.test.ts`, `connect.property.test.ts` | pass; the m2 property now reads "exactly one match, or a stored reference to one of several" |
| 8 | Docs | OWNER_GUIDE steps 2, 3, rule B line, Known limits (D1 owner-confirmed); L87 table is one row per test | as written |
| 9 | Scope | `git diff --stat origin/main...HEAD -- engine schema` | empty |
