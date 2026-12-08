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

---
# Round 1 (card t_59833bde), head 9963bc4 (+ this report)

## Commands and results
- `git diff origin/main -- engine/tests/golden engine/tests/golden.rs api engine/tests/direction.rs engine/tests/orient.rs`: empty (goldens byte-identical, water tests unedited).
- `git diff 239a94b..HEAD` existing-test edit: only `contract_v3.rs` (+3 lines, the rc-v17 arm); `series_rooms.rs` is the developer's own file.
- `cargo fmt --check`: clean. `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace`: **519 passed, 0 failed** (matches the handoff).
- R19.4 grep: `grep -n "is_transfer\|AirflowMode" engine/src/orient.rs engine/src/flow.rs` finds only the import and the A6 proxy constants in `orient.rs` `proxy_flows` (lines 927-929), as the handoff says.
- UI unchanged in round 1 (no `ui/` diff since 239a94b); npm checks not re-run.

## AC9 live API (fluid-api on 127.0.0.1:9123)
- rc-v16 (valid): HTTP 200, only the interim C1 coil error (RC-V16 is `ok` in the engine, asserted by `rc_v16_…`). PASS
- rc-v17: HTTP 200, exactly two `reverse_flow` errors D6 then D7, field null, related [R3], text identical to 67.6 / ref out. PASS
- rc-v1: interim coil error. rc-v12: two flow_undetermined R1,R2, related [D1,D2,D3], exact text. rc-v14: one on R2, related [D3,D5]. room-airflow-cfm-zero: 200 invalid_parameter R2. mode-unknown: 422 schema_violation. PASS
- RC-V18 (follower warning) is covered by `rc_v18_…` tests (warning on R2, related [R1], exact text; none at 215 BTU/hr). PASS

## 67.6 hand-check vs docs/reference/series_rooms_ref.out.txt
RC-V16: R1 4994.194831, R2 3329.463221, R3 1664.73161, supply 65, cfm 367.0052971, return 67.5, DJ1 79.16666667: asserted in `rc_v16_…`, equal to ref.
RC-V17: D6 text, 6242.744 out / 4994.195 in, 1248.549 backwards: equal to ref.
RC-V18: m 44.06642498, V 9.844458852, return 92.77777778 (220) / 92.30555556 (215), C1 load 400, warning text: equal to ref.

## Criteria
All AC1-AC9 and the round-1 items are covered by the handoff table (cases 1-25, all pass inside the 519). No uncovered criteria.

## Handoff notes
Nothing unclear or wrong; the handoff's UI figures are carried from round 0.

## Fix round 2 (tester, head bd45d0b)

Diff 90b1ee4..bd45d0b touches only graph.rs, solve.rs, result.rs (comment), tests/series_rooms.rs (+13, 0 removed lines) and docs/tasks/t_b2c32b98. No golden or api file changed; no existing test line removed or edited.

| Case | Result |
|---|---|
| `SeriesPlan::new` gate uses series_rule()==MustMatch / sets_outlet_state() / is_pass_through(), no ComponentData::Room | PASS (diff read) |
| `lead_in_room_flow` uses outlet_setpoint_f()/load_btu_hr()/mode(); no Room or AirflowMode | PASS (diff read) |
| `the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium` asserts both text conditions | PASS |
| RC-V1..RC-V18 and all T15 tests unchanged and passing | PASS |
| Goldens byte-identical | PASS (git diff empty) |

Commands: `cargo fmt --check` (clean); `cargo clippy --workspace --all-targets -- -D warnings` (clean); `cargo test --workspace` (519 passed, 0 failed).

Note: the new "role-only" coverage is the architect's text guard (item 3), not a behavioural network with a non-Room load; no such component exists in the codebase, so a behavioural role-only test was not possible.

## Round 2 re-test (developer head a24fb81, CRLF fix)

Commands: `cargo fmt --check` (clean); `cargo clippy --workspace --all-targets -- -D warnings` (clean); `cargo test --workspace` (519 passed, 0 failed).

| Case | Result |
|---|---|
| Kind gates gone from `SeriesPlan::new` and `lead_in_room_flow` (no `ComponentData::Room` / `AirflowMode` in either; confirmed by reading solve.rs) | PASS |
| Guard test `the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium` asserts both text conditions, CRLF-normalised | PASS |
| RC-V1..RC-V18 and all T15 tests: diff of engine/tests shows one removed line only (the `let solve = src(...)` line, replaced by the CRLF-normalising version) | PASS |
| Goldens and api byte-identical to 90b1ee4 | PASS |

Notes: no behavioural role-only network exists because no non-Room load exists in the codebase; the architect's guard is a text check. Remaining `ComponentData::Room` uses in solve.rs (`required_flow`, `upstream_room`, follower checks) are outside the gates the architect listed.
CI: see the final verdict on the card (`ci` and `portability (windows)` checked on the final head; macOS ignored).
