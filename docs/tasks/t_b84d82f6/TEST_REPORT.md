# TEST_REPORT — V2.1.1-T6 (card t_b84d82f6), round 1

Developer head f3b51db, PR #106 (draft).

## Cases (handoff)
| # | Case | Result |
|---|------|--------|
| 1 | `npx vitest run src/model/migrate.v4.test.ts` (criteria 1, 2) | PASS |
| 2 | `npx vitest run src/inspector/signedLoads.test.tsx` (3, 5) | PASS |
| 3 | `npx vitest run src/storage/persistence.v4.test.tsx` (4) | PASS |
| 4 | self-connected-pipe loads without a crash | PASS |
| 5 | Browser manual walk-through (OWNER_GUIDE) | NOT RUN (headless; covered by automated cases above) |

## Tester tests added: `ui/src/model/migrate.v4.tester.test.ts` (51 cases, all PASS)
- version 5 refused with `Unsupported drawing version 5. Expected 1, 2, 3 or 4.`
- `*-with-mode`, direct-load load 0, direct-load with airside refused; every file in `v4/invalid` refused
- every `v4/engine-invalid` example returns a result and never throws; self-connected-pipe and ac5-two-rooms open
- every `v4/valid` file round-trips (open, serialise, reparse) identically with no `"mode"`

## Criterion 1, numbers identical (ad hoc, not committed)
I migrated all 32 v1/v2/v3 valid fixtures with the UI, then ran the engine's `calculate_json` on the original and on the migrated file (scratch crate against `engine/`). The results are identical apart from `version`: 32 compared, 0 differing.

## Commands and results
- `cd ui && npx vitest run`: 2852 passed, 0 failed (2801 developer + 51 mine)
- `npx tsc -b`: clean. `npx eslint .`: clean. `npm run build`: OK

## Criteria coverage
1 (migrate fixtures + engine numbers), 2, 3, 4 and 5 are each covered by at least one automated test. Nothing uncovered. Part of criterion 3 (multi-select Inspector shows no Mode) rests on the developer's signedLoads tests.

## Handoff notes
- Handoff followed without problems. Manual browser case 5 was not run.
- The repo currently has CI on the PR; see the verdict for the check results.

## Fix round 1: mutant runs of the independent AC1 test (`ui/src/t6.round1.test.ts`)
- doubled load (`migrate.ts:107` `: q * 2`): 32 failures
- dropped heating negation (`0 - q` to `q`): 26 failures
- lost `dt_f` (`migrate.ts:131` removed): 23 failures
- unmutated: 62 pass. Unplaced-coil regression: 4 of 6 cases fail with the old ops.ts/views.ts, all pass with the fix.
