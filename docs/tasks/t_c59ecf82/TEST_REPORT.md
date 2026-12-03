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
