# Test report: V2.1-T15 Rooms in series and the room airflow modes

Tester run on developer commit 13588a9 (PR #83). No application code was changed. The developer's
`engine/tests/series_rooms.rs` (39 tests) already is the automated test set the handoff describes; I
added no new test file, only this report and my edge-case runs below.

## Commands and results
| Command | Result |
|---|---|
| `cargo fmt --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 508 passed, 0 failed (sum of all `test result` lines); `series_rooms` 39 passed |
| `cd ui && npm ci && npm run lint && npm run typecheck` | clean |
| `cd ui && npm test` | 106 files, 2153 tests passed |
| `cd ui && npm run build` | built OK (chunk size warning only) |
| `git diff origin/main --stat -- engine/tests/golden engine/tests/golden.rs api` | empty: goldens and `api/` byte-identical |

## AC9: API binary, every new fixture (17 POSTs to /api/v1/calculate, all as the handoff table says)
- 7 `valid/` files: HTTP 200, version 3, status invalid, one `invalid_parameter` on C1 `parameters.coil_type` (the 59.4 interim Airside error).
- rc-v2: HTTP 200, `flow_conflict` R1 (`parameters.airflow_mode`, related R2) then R2 (related R1), texts 5875.5 lb/hr / 1312.6 CFM / 5549.1 lb/hr as expected.
- rc-v3: `flow_conflict` R1, then R2 on `parameters.airflow_cfm`, "airflow of 1250.0 CFM is 5595.3 lb/hr".
- room-user-airflow-missing: one `invalid_parameter` R2 `parameters.airflow_cfm`, exact text.
- rc-v11: one `setpoint_wrong_side` R2 `parameters.setpoint_f`, related [R1], "55.0 F before Room R1 (Transfer, upstream of it) ... net 6000 BTU/hr".
- rc-v12: exactly two `flow_undetermined` (R1, R2), related [D1,D2,D3], exact text.
- rc-v14: one `flow_undetermined` R2, related [D3,D5].
- room-airflow-cfm-zero: HTTP 200 `invalid_parameter` R2 "airflow must be a number greater than 0 CFM (got 0)".
- room-airflow-cfm-null, -mode-null, -mode-unknown: HTTP 422, one `schema_violation` each.

## AC9: reference numbers (hand-checked, asserts in series_rooms.rs vs series_rooms_ref.out.txt, all at 1e-6)
- RC-V1: m 5875.523331, R2 cfm 1312.594514, R2 return 74.83333333, C1 load 28000, D3 cfm 1319.589488: match.
- RC-V5: R1 4994.194831, R2 3005.679218, R2 return 71.61586107, C1 cfm 1792.985735: match.
- RC-V10: m 5826.560636 (=28000/(cp*20)), R1 return 72.14285714, R2 cfm 1302.005975, D3 cfm 1309.000949: match; test uses iteration limit 2.
- RC-V12 text: matches the API response above.

## Edge cases by hand (live API)
- rc-v3 with R2 cfm 1312.10 and 1313.08: no flow_conflict (only the interim coil error); 1312.08 and 1313.10: two flow_conflict. PASS.
- rc-v9 with `airflow_cfm: 500` added to Transfer R2: identical response. PASS.
- rc-v1 with R2 airflow_cfm removed (R2 is user): `invalid_parameter` R2 `parameters.airflow_cfm`. PASS. (R2 is `user` in that fixture.)
- R2 `airflow_mode: "auto"`: HTTP 422 `schema_violation`. PASS.
- v2 request `valid/single-loop.json`: HTTP 200, version 2, ok. PASS.

## Test-case table (handoff 1-18) and acceptance criteria
All 18 groups map to passing tests in `series_rooms.rs` (39/39). AC1-AC4, AC6, AC7 are covered by those; AC5 by
`the_airflow_mode_enums...`, `a_v3_result_built_from...` and the UI test "the TS airflow modes equal the schema
enums"; AC8 (no api/other module, goldens) by the diff checks above; AC9 by this report. No uncovered criteria.

## Existing-test edits (vs 67.4.6)
Match the handoff list: airside_network.rs (two tests), contract.rs `issue_codes_match...`, contract_v3.rs (four tests),
schema.v2.test.ts and schema.v2.tester.test.ts. T6 RC-R1/R2/N tests and `there_is_no_air_specific_copy_of_the_solver`
are unedited (no diff lines). Edits NOT in 67.4.6, flagged by the developer: contract.rs
`issue_code_serializes_to_exactly_the_section_14_4_strings` (+1 string), contract_v3.rs `VALUE_INVALID` (+1 name),
a new `it` in schema.v2.test.ts with `AIRFLOW_MODES` in schema.ts. Each is minimal and necessary (suite red without the
first two); the owner should confirm acceptance. Also outside the T15 Files list: a README.md section (docs only).

## Unclear / wrong in the handoff
- Handoff edge case "rc-v1 ... R2 airflow_cfm removed" only applies because R2 is user mode there; fine.
- `README.md` edit is not listed in the handoff or the 62.1 Files list.

## CI
See the PR checks result recorded on the card.
