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

## Fix round 1 (head 43ddef7)

Tester re-ran the developer's fix-round-1 tests (F1-F6 in TEST_HANDOFF.md); no new test files were needed, because `ui/src/t6.round1.test.ts` and `ui/src/storage/fileio.round1.test.tsx` already cover each criterion.

| Case | Result |
|---|---|
| F1 unplaced coil stays unplaced (rename, edit, Water move/merge) | PASS |
| F2 (a) all v4 valid/engine-invalid open strictly, (b) v2 geometry-invalid refused, (c) ac5 and PSELF open, PSELF ends kept | PASS |
| F3 independent AC1 (reads original JSON, no migrate*, non-zero load count) | PASS |
| F4 mutants: doubled load, dropped negation, lost dt_f | PASS: 32, 26 and 23 failures (I ran each myself and restored the file) |
| F5 `git diff origin/main -- schema/examples/v4/results engine api` empty | PASS (0 bytes) |
| F6 connect.compat | PASS |

Commands (in `ui/`): `npx vitest run` gives 154 files and 2957 tests passed. `npx tsc --noEmit -p .` and `npx eslint src` are clean. `npx vitest run src/t6.round1.test.ts` gives 62 passed without mutants.
OWNER_GUIDE: the engine start command is present (line 16), step 8 describes PSELF as a loop with `invalid_pipe`, and no repair text remains (`grep repairRoute` finds nothing).
Note: the developer also made route-only edits to two v3/invalid files, because the engine test `contract_v4` requires them to equal the v4 files. I accept this as a necessary and minimal deviation, and the owner should confirm it at merge.
Uncovered criteria: none. CI: see the verdict.

## Fix round 2: mutant runs (developer)
Each mutant was applied to `ui/src/model/migrate.ts`, `npx vitest run src/t6.round1.test.ts` was run (63 tests; 63 pass without a mutant), and the file was restored with `git checkout`.

| Mutant | Result |
|---|---|
| `migrateV1` returns `pipes: []` | FAIL: 6 failed, 57 passed |
| doubled v1 load (`load_btu_hr * 2` in `migrateV1`) | FAIL: 6 failed, 57 passed |
| doubled v2 load (`load_btu_hr * 2` in `migrateV2`) | FAIL: 20 failed, 43 passed |
| dropped heating negation (`signedLoad` returns `q`) | FAIL: 26 failed, 37 passed |
| lost `dt_f` (Direct load coil in `migrateV3toV4`) | FAIL: 23 failed, 40 passed |

## Fix round 2: tester verification (head c82270f)
- Diff since a6c777a: only `ui/src/t6.round1.test.ts`, `ui/src/storage/fileio.round1.test.tsx` and `docs/tasks/t_b84d82f6/**`. No production code.
- `npx vitest run src/t6.round1.test.ts src/storage/fileio.round1.test.tsx`: 108 pass.
- Full suite `npx vitest run` (ui): 154 files, 2958 tests pass.
- Mutants re-run independently on `ui/src/model/migrate.ts` (restored with `git checkout` after each); the two test files fail under all of them:

| Mutant | Result |
|---|---|
| v1 to v2 returns `pipes: []` | 6 failed |
| doubled v1 load | 6 failed |
| doubled v2 load | 20 failed |
| dropped heating negation | 26 failed |
| lost `dt_f` | 23 failed |

- Required changes 1-4 (paste test, strict F2(a) ends with only the two L91 ends named, independent AC1 on ordered IDs, docs and PR body) are present; OWNER_GUIDE, TEST_HANDOFF and the PR body say schema definitions are unchanged and six example files had route-only edits.
- Uncovered criteria: none. Handoff issues: none.

## Fix round 3 (docs only), tester

- `git diff 04a9451 8997db4 --stat`: only `docs/tasks/t_b84d82f6/OWNER_GUIDE.md` and `TEST_HANDOFF.md`. No code or test changes. PASS.
- OWNER_GUIDE line 41 and PR #106 body line 41 both contain the architect's sentence word for word ("A coil newly placed in the Water view (from the palette or by paste), or switched from Direct load to Air side, gets the interim copy. The original coil you copied stays unplaced."). The paste bullet (line 43) is unchanged. TEST_HANDOFF agrees. PASS.
- CI: the developer's `[skip ci]` commit 8997db4 had no runs. The workflows' `paths-ignore` (`**/*.md`, `docs/**`) is evaluated against the whole PR diff, which includes code, so it does not stop pull_request runs. My report push ran CI on its head. On 7914cbe: `ci` pass, `portability (windows)` pass, `portability (macos)` cancelled after 15 min with no steps and no runner (infrastructure; `gh run rerun` is refused for this token). This follow-up report commit starts a fresh run on a new head.
- No tests were re-run: no code changed since round 2 (154 files, 2958 tests, green).
