# Test report: V2.1.1-T9 (t_8511ff06), PR #101

Head tested: bfd54ca plus this report and `ui/src/model/connect.tester.test.ts`.

## Commands
- `cd ui && npx vitest run` : 131 files, 2588 tests, all pass (before my file); with my file 132/2592.
- `npx tsc -b`, `npx eslint .` : clean.
- `git diff --stat main -- engine schema` : empty.

## Cases
| # | Case | Result |
|---|------|--------|
| 1-5 | Handoff cases 1-5 (componentMove.test.tsx, layout/connectors/segments tests): AC1, AC2 | pass |
| 6 | AC3 pass-over and mid-pipe junction (connect.test.ts) + my independent junction test | pass |
| 7 | AC4 two connectors on a point, stale ref cleared (connect.test.ts + my tester test) | pass |
| 8 | AC5 fixtures: developer's test (via parseDrawing) + my direct run on every loadable v2/v3 fixture, zero a/b diffs | pass |
| 9 | AC6 idempotent (property test) and speed (developer <5 ms; mine <50 ms bound, 500 objects) | pass |

## Uncovered criteria
None. AC1 and AC2 are covered by the developer's componentMove tests, which I read and ran.

## Handoff notes
- Handoff was accurate and followable. The compatibility test skips engine-invalid fixtures and any that fail to load; I checked the loaded count is above 20.
