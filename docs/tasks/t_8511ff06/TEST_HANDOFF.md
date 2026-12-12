# Test handoff: V2.1.1-T9 (card t_8511ff06), branch wt/t_8511ff06

## Setup
```
cd ui
npm ci
```
## Full suite (expected: 135 files, 2597 tests, all pass)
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
| 7 | Two connectors on one point | `model/connect.test.ts` | end open, stored reference removed | AC4 |
| 8 | Fixtures: pass off versus on | `model/connect.compat.test.ts` | exactly two differences by value (the two engine-invalid files); lower bounds on loaded counts | AC5 |
| 9 | Idempotent, fast | `model/connect.property.test.ts`, "takes under 5 ms" | idempotent, <5 ms with 500 objects | AC6 |
## Edge cases to try by hand
- Move a component with a pipe selected as well: both travel and stay connected.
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
