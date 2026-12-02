# TEST_REPORT: P2-T5 UI geometry, v1→v2 migration, drawing check

Card t_90df76e9, PR #21. Dev head 889036c; tester adds `ui/src/model/geometry.tester.test.ts` and this report.

## Commands (from `ui/`)
```
npm run lint && npm run typecheck && npm test && npm run build
npx vitest run src/model/geometry.tester.test.ts
```
Results: lint clean, typecheck clean, build OK. Full suite at dev head: 546 tests / 26 files (matches handoff). With tester file: **590 tests / 27 files** (546 + 44 new).

## Acceptance criteria
| AC | Coverage | Result |
|---|---|---|
| AC1 migrateV1 equals v2 fixtures | dev `migrate.test.ts` (6 fixtures); tester: all 6 v1 fixtures migrated, checked with ajv v2 schema, own G1-G3 checker, parseDrawing (`migrated: true`), deep-equal to `v2/valid/<name>`; input not mutated | pass |
| AC2 normalize/defaultRoute satisfy G1/G2 | dev property table (336 pairs); tester grid of 7×5×7×5 = 1225 pairs incl. negatives, ends kept, own G checker | pass |
| AC3 parseDrawing | tester: 8 v2/valid load unchanged (`migrated:false`), 8 v2/invalid refused, junk (`{}`, null, [], string, number) refused without throwing; diagonal, fractional, end-off-anchor refused | pass |
| AC4 crossings | dev tests only (plus, T-touch, shared junction, self-crossing, collinear); not independently re-tested | covered by dev tests, pass |
| G2 ruling | tester: straight run, doubled back (0,0)→(3,0)→(1,0) = (0,0)→(1,0), repeated points, cascading repeats, bend kept, idempotent, no -0, no input mutation, collapse-to-one-point detour, plus parseDrawing straight-run and doubled-back cases | pass |

## Tester cases: 44, all pass
v1 fixtures (6 + count + no-mutation), v2 valid (8), v2 invalid (8), junk (5), G2 normalization (9), G1-G3 via parseDrawing (6, with assertions guarding against vacuous branches).

## Uncovered criteria
None. AC4 relies on developer tests only.

## Handoff notes
- Handoff followed without problems; counts (546 / 26 files, 103 new) are correct for the dev head. After this push the totals are 590 / 27 files; the dev docs describe the dev head and were left unchanged (outside tester scope).
- No application code was changed; dev diff touches only the Files list plus task docs.

## CI
No CI checks exist on this head: `gh pr checks 21` reports "no checks reported". Reason given on the card: GitHub Actions outage (no run created). `ci`, `portability (macos)` and `portability (windows)` are NOT verified.

## Round 1 re-verification (head 2cc8849)

New file: `ui/src/model/checkDrawing.tester.test.ts` (33 tests). Commands, run in `ui/`: `npm run lint`, `npm run typecheck`, `npx vitest run src/model/checkDrawing.tester.test.ts`, `npx vitest run`, `npm run build`. All clean.

| Case | Result |
|---|---|
| Reviewer repro 1: schema-valid open v2 pipe P1 route (0,0)→(0,0)→(2,0) is refused, message names P1 | pass |
| Valid (0,0)→(3,0)→(0,0) detour case still handled, and any accepted result passes the v2 schema | pass |
| Reviewer repro 2a: schema-valid v1 junction (20000020,0) migrates to x=1000001 and is refused | pass |
| Reviewer repro 2b: schema-valid v2 route (1000000,0)→(999999,0)→(1000000,0) is refused | pass |
| All 6 v1 fixtures parse with migrated:true and the result passes the v2 schema | pass |
| All 8 v2/valid fixtures parse unchanged (migrated:false) and pass the schema | pass |
| All 6 v2/engine-invalid fixtures still load | pass |
| All 8 v2/invalid fixtures are refused | pass |
| Every successful parse re-parses ok (save/open guarantee) | pass |

Full suite: 647 tests in 28 files pass (614 at developer head + 33 new). The docs say 614/27, which was correct for 2cc8849 before this file; with this commit the total is 647/28.

Acceptance criteria: the three required changes are covered (zero-length refusal, validation on migrated and v2 paths, counts). Nothing uncovered. Handoff was clear.
