# TEST_REPORT: P3-T3 (t_c59ecf82), PR #41

Tested developer head b0bac4d. Tester added `ui/src/model/routing.tester.test.ts` (18 tests, expected values hand-computed from PLAN 25.3-25.6).

## Cases (all PASS)
| Card item | Tests |
|---|---|
| Several segments on one pipe | 2 verticals; 3 horizontals; mixed H+V with Right; order/duplicate refs (4) |
| Segments on different pipes | per-pipe shifts and refs; untouched pipe keeps reference (2) |
| Mixed with components and junctions | B1+K moving with refs on P1 (25.4 example), Q, R; junction-only (2) |
| Arrow keys along and across | all four keys on horizontal and vertical segments; fixed-end jog (3) |
| Pipe translated by its ends plus a segment | both ends moving, each ref combination; pipe in ids; one end moving is level pass (3) |
| Refusals at +-1,000,000 | junction x/y both signs; segment shift both signs (input doc and refs returned, not clamped); huge delta; segment-only overflow (4) |

## Commands (in ui/)
- `npx vitest run src/model/routing.tester.test.ts`: 18 passed
- `npm run lint`: clean. `npm run typecheck`: clean. `npm run build`: ok
- `npm test`: **57 files, 1206 tests passed** (1188 developer + 18 tester)

## Acceptance coverage
AC1 (no segments = Phase 2), AC2 (across/along), AC3 (combined rule), AC4 (properties), AC5 (ref remap), AC6 (boundary), AC7 (helpers) are covered by the developer tests plus the cases above. No uncovered criteria. No defects found.

## Handoff notes
Handoff was accurate and followable. Counts: 1188 reproduced exactly.

## Round 1 re-verification (developer head c4cfb76)
Added 4 tests to `ui/src/model/routing.tester.test.ts` (now 22), expected values hand-computed:
- PASS pipes [P,Q], refs [Q:0,P:0], Right: routes shifted, refs [Q:0,P:0] in order.
- PASS document-order selection keeps order; duplicate [Q:0,P:0,Q:0] gives [Q:0,P:0].
- PASS case-1 pipe R listed before case-3 pipe P (document order P,R): refs [R:0,P:1].
- PASS open elbow (0,0)-(2,0)-(2,2), both segments, d=(-2,2): detour (0,2)(1,2)(1,3)(0,3)(0,2), segments [], not refused.
Negative check: the three order tests FAIL against the round-0 routing.ts (c8b9ffa), so they catch the bug.

Commands (in ui/): `npx vitest run src/model/routing.tester.test.ts` 22 passed; `npm run lint`, `npm run typecheck`, `npm run build` clean; `npm test` 57 files, **1213 tests passed**.
Acceptance: all required changes 1-5 of the architect decision are covered; no uncovered criteria. CI results: see below.
