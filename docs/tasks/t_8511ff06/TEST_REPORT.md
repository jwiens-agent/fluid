# Test report: V2.1.1-T9 (t_8511ff06), PR #101, fix round 1

Head tested: developer's 04bd58b plus this report and the edited `ui/src/model/connect.tester.test.ts` (item 12).

## Commands (in `ui/`, TMPDIR under ~/scratch/t_c803dd27)
- `npx vitest run`: 135 files, 2597 tests, all pass.
- `npx tsc -b`, `npx eslint .`: clean.
- `git diff --stat origin/main...HEAD -- engine schema`: empty.
- Mutant, applyDoc pass removed (`next = connectByGeometry(next)` commented out in `store.ts`): `store.connect.test.tsx` fails (1 test).
- Mutant, load pass removed (`connectByGeometry(checked.doc)` replaced with `checked.doc` in `checkDrawing.ts`): both `checkDrawing.connect.test.ts` tests fail, and my edited AC5 test fails too. Both files restored afterwards.

## Cases
| # | Case | Result |
|---|------|--------|
| 1 | AC1 move onto a pipe end, posted through a mocked fetch (`componentMove.test.tsx`) | pass |
| 2 | AC2 layout change and Airside coil (`componentMove.test.tsx`, layout/connectors/segments tests) | pass |
| 3 | AC3 pass-over and mid-pipe junction (`connect.test.ts`, my `connect.tester.test.ts`) | pass |
| 4 | AC4 two connectors on a point, stale ref cleared | pass |
| 5 | AC5 pass off versus on, exactly two differences (`connect.compat.test.ts`) | pass |
| 6 | AC5 item 12, my rewrite: raw file a/b versus loaded doc over every loadable v2/v3 fixture, engine-invalid included; exactly `duct-end-at-chiller.json:D1.a` and `pipe-end-at-room.json:P1.b` differ | pass; fails when the load pass is removed |
| 7 | AC6 idempotent and fast (property test, my test) | pass |
| 8 | Both 70.3.2 passes pinned (mutants above) | pass |

## Uncovered criteria
None. AC1-AC6 each have at least one test; AC5 is now checked against raw file references, not only idempotence.

## Handoff notes
- The handoff was accurate and followable. Item 12 was done as the first option: raw references versus loaded ones, with the same two named exceptions.
