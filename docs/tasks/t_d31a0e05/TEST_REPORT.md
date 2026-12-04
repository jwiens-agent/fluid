# Test report: P3-T1 connectors contract (PR #42, developer head 3533ccf)

New file: `ui/src/model/connectors.tester.test.ts` (18 tests, table hand-typed from PLAN 24.2, not copied from connectors.ts).

| # | Case | Result |
|---|---|---|
| 1 | 24.2 table, all 12 spots (in/out point + side, centre (10,7)) and `portAnchor` | PASS |
| 2 | Default component and spelled-out default: in (8,7), out (12,7) | PASS |
| 3 | 12 spots distinct, integer, on box edge, no -0 | PASS |
| 4 | Phase 2 fixtures (`valid`, `engine-invalid`, `invalid`): same ajv verdict as the schema on main c2121cf (snapshot in docs/tasks/t_d31a0e05/tester/) | PASS |
| 5 | `connectors/valid` + `geometry-invalid` accepted, all 6 `connectors/invalid` rejected | PASS |
| 6 | main's schema rejects a connectors file (field is new) | PASS |
| 7 | Edge cases: spelled-out default accepted; null, bad sides, extra key, empty object rejected | PASS |
| 8 | Developer's connectors.test.ts / connectors.contract.test.ts (default byte-identity, parseDrawing, pipe tool, moveObjects, makeComponent key order, copy/paste) | PASS (in full suite) |

## Commands
- `cd ui && npm run lint` clean; `npm run typecheck` clean; `npm test`: 57 files, 1231 tests passed (1213 + 18 mine); `npm run build` OK.
- `cd engine && cargo test`: all suites ok, 0 failed.
- `git diff main --diff-filter=M --name-only`: docs/SCHEMA.md, the schema, geometry.ts, ops.ts, schema.ts only. No existing test or fixture modified; routing.ts, selection.ts, engine untouched.

## Criteria
AC1-AC7 all covered (AC1 mine + contract test; AC2/3/4/5/6 developer tests plus mine for AC3; AC7 commands above). None uncovered.

## Handoff notes
- PLAN 24.2 says each pair is "always 2 cells apart"; the table puts left-right 4 apart. Developer followed the table; my tests do too. Architect should fix the PLAN wording.
- Handoff counts (56 files / 1213 tests) are now 57 / 1231 with my file.
- Engine behaviour on the new fixtures is P3-T2 and was not run.
- Browser smoke check not run; no UI code uses the field, and the unchanged-behaviour claim rests on the existing suite.
