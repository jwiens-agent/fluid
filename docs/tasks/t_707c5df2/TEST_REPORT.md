# TEST_REPORT: V2.1-T8 (card t_707c5df2), head 40cfc17 + tester files

Verdict: **CHANGES REQUESTED** (one acceptance item not met; see "Failures").

## Commands
- `cd ui && npm ci && npm run lint && npm run typecheck && npm test && npm run build`: lint/typecheck clean; `Test Files 98 passed (98)`, `Tests 1973 passed (1973)`; build ok.
- `npx vitest run src/storage/fileio.v3.tester.test.ts` (new tester file, 45 cases, real `openDrawingFile` path).

## Cases
| Case | Result |
|---|---|
| Developer TC1-TC7 (migrate, storage, AC3 water view, units, contract, ids, narrowing) | pass (in the 1973) |
| v3/valid/ac5-parallel-coils.json, water-only.json: Open then Save text equals file | pass |
| v3/valid/rc-s.json, rc-s-max-water.json: Open then Save | **FAIL**: refused, "Duct D7's route has a diagonal segment from (26, 14) to (46, 18)..." (committed as `it.fails` so CI stays meaningful) |
| All v3/invalid files: refused with `<name> was not opened: ...`, no confirm prompt, drawing unchanged | pass |
| `{"version":4}`: "Unsupported drawing version 4. Expected 1, 2 or 3." | pass |
| Every v2/valid file and v1 valid file opens, saves as version 3 (rooms/ducts/duct_nodes `[]`, coils `direct_load` + `airside.position`) | pass |
| v2 autosave read migrated, no setItem, v2 key unchanged, v3 key null | pass |

## Failures / uncovered
- Card says "Round-trip every `schema/examples/v3/valid` file." Two of four are refused by the UI. Code follows PLAN 59.1 (ducts get G1-G3), so the defect is the fixtures (diagonal D7), which this card may not edit. Needs a decision: bend D7 in the fixtures (schema/ is outside T8) or accept the exception for this card.
- Not done: a manual fresh-browser run (headless sandbox); covered by jsdom tests of the same code paths only.

## Handoff notes
Handoff was clear and followable; the 35 edited existing tests are disclosed.
