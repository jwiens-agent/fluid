# TEST_REPORT: P3-T4 layout change and multi-component parameters

Tester file: `ui/src/model/layout.tester.test.ts` (10 tests, hand-computed from PLAN 24.2/27.1). All PASS.

| Case | Result |
|---|---|
| Multi-segment pipe at moved connector: first point cut, end key deleted, removed 1, other component same ref | PASS |
| Single-segment pipe deleted, removed 1 | PASS |
| Self pipe 3 segs: both ends cut, route [(12,13),(8,13)], removed 2 | PASS |
| Self pipe 1 seg (top -> bottom): deleted, removed 1 | PASS |
| Junction pipe kept, only component end cut | PASS |
| Switch out->in keeps pipe attached, route unchanged, removed 0; switch twice = original | PASS |
| Multi-edit one value for all; others same reference | PASS |
| Multi-edit mixed selection: components lacking the key skipped | PASS |
| No-op same doc; load 0/NaN/Infinity, dt 0, supply 251 refused (same doc) | PASS |
| Persistence: 12 layouts via store + drawingFileText -> parseDrawing, JSON equal | PASS |

## Commands (in ui/)
`npx vitest run src/model/layout.tester.test.ts` (10 passed); `npm run lint && npm run typecheck && npm test && npm run build` all clean.
Full suite: 64 files, 1367 tests passed.

## Coverage of the card's criteria
Section removal (multi, single, both ends on one component), switch, multi-edit (one value, mixed untouched, invalid refused), persistence round-trip are all covered.

## Handoff notes
- The card says "8 layouts"; the handoff and code use 12 (6 sides x switched). I tested all 12.
- The handoff says `all-layouts.json` is absent on main; I also built the doc in code.
- A 2-segment self pipe cannot be valid, so it is not tested (as the handoff says).
- The handoff's branch name `wt/t_dbff8323` is the local name; the PR branch is feat/p3-t4-layout-multiedit-model.
