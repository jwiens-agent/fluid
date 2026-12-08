# Test handoff: V2.1-T15 Rooms in series and the room airflow modes

Card `t_b2c32b98`. Branch `feat/v2-1-t15-series-rooms` (from `origin/main` 369d110).
Plan: `docs/PLAN.md` section 67 and the task card V2.1-T15 (AC1–AC9).
Reference numbers: `docs/reference/series_rooms_ref.py` and `series_rooms_ref.out.txt`.

Follow this literally. All commands run from the repository root unless stated.

## Setup

```
git fetch origin
git checkout feat/v2-1-t15-series-rooms
git log --oneline -3
cd ui && npm ci && cd ..
```

Rust is the sandbox toolchain (1.100.1). Do not install Rust on the host.

## Full suite

```
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd ui && npm run lint && npm run typecheck && npm test && npm run build && cd ..
```

Expected: `cargo fmt --check` and clippy print nothing and exit 0. `cargo test --workspace`
passes **508** tests, 0 failed (sum of every `test result` line; `series_rooms` is 39 of them).
UI: **106 test files, 2153 tests** pass; lint, typecheck and build exit 0.

## AC9: the API binary and every new fixture

```
cargo build -p fluid-api
FLUID_ADDR=127.0.0.1:9123 ./target/debug/fluid-api &
cd schema/examples/v3
for f in valid/rc-v1-series-pair valid/rc-v4-setpoint-miss valid/rc-v5-parallel-user \
         valid/rc-v8-series-calculated-match valid/rc-v9-series-transfer \
         valid/rc-v10-transfer-lead-in valid/rc-v13-transfer-return-main \
         engine-invalid/rc-v2-series-calculated-mismatch engine-invalid/rc-v3-series-user-mismatch \
         engine-invalid/room-user-airflow-missing engine-invalid/rc-v11-transfer-lead-in-wrong-side \
         engine-invalid/rc-v12-all-transfer-ring engine-invalid/rc-v14-transfer-branch \
         invalid/room-airflow-cfm-zero invalid/room-airflow-cfm-null \
         invalid/room-airflow-mode-null invalid/room-airflow-mode-unknown; do
  echo "== $f"
  curl -s -w "\nHTTP %{http_code}\n" -X POST -H 'Content-Type: application/json' \
       --data-binary @$f.json http://127.0.0.1:9123/api/v1/calculate
done
```

Record each response in `TEST_REPORT.md`. Expected:

| Fixture | Expected response (`version` 3) |
|---|---|
| the 7 `valid/` files | HTTP 200, `status: invalid`, one error: `invalid_parameter` on `C1`, field `parameters.coil_type`, "…the Airside calculation is not available in this build yet…" (the 59.4 interim; every drawing here has an Air side coil C1, and T7 will replace it) |
| `rc-v2-series-calculated-mismatch` | HTTP 200, two `flow_conflict`: R1 (field `parameters.airflow_mode`, related `["R2"]`) then R2 (same field, related `["R1"]`). R1 text starts "Room R1: it sets the air of its duct stream to 5875.5 lb/hr, but Room R2 in series with it needs a different flow (transfer air)."; R2 says "… 1312.6 CFM at this room's 72.0 F supply air, but this room needs 5549.1 lb/hr to hold its 75.0 F setpoint." |
| `rc-v3-series-user-mismatch` | HTTP 200, two `flow_conflict`: R1 as above, R2 field `parameters.airflow_cfm`, "…but this room's airflow of 1250.0 CFM is 5595.3 lb/hr. … set this room's airflow to 1312.6 CFM, set it to Transfer, …" |
| `room-user-airflow-missing` | HTTP 200, one `invalid_parameter` on R2, field `parameters.airflow_cfm`: "Room R2: it is set to User airflow but has no airflow. Enter its airflow, or set it to Calculated or Transfer." |
| `rc-v11-transfer-lead-in-wrong-side` | HTTP 200, one `setpoint_wrong_side` on R2, field `parameters.setpoint_f`, related `["R1"]`: "…The air is 55.0 F before Room R1 (Transfer, upstream of it), and together with this room they cool the air by a net 6000 BTU/hr. …" |
| `rc-v12-all-transfer-ring` | HTTP 200, exactly two `flow_undetermined`, R1 then R2, field `parameters.airflow_mode`, related `["D1","D2","D3"]`, text "Room R1: it is in Transfer mode, so it takes the air of its duct stream, but no room in Calculated or User airflow mode sets the flow of that stream. Set this room, or another room in series with it, to Calculated or User airflow." No duct issue, no coil issue |
| `rc-v14-transfer-branch` | HTTP 200, exactly one `flow_undetermined` on R2, related `["D3","D5"]`; nothing on D1, D6 or C1 |
| the 4 `invalid/` files | HTTP 422, one `schema_violation`, EXCEPT `room-airflow-cfm-zero`: HTTP 200, `invalid_parameter` on R2 "Room R2: airflow must be a number greater than 0 CFM (got 0). Enter a positive airflow." (a value error: it parses, the engine reports it) |

Stop the server: `kill %1`.

## AC9: the reference numbers (`cargo test --test series_rooms`)

```
cargo test -p fluid-engine --test series_rooms
```

Expected: `39 passed; 0 failed`. The air numbers are not in an API response until V2.1-T7,
so the tests are the check. In `TEST_REPORT.md` hand-check these against
`docs/reference/series_rooms_ref.out.txt` by reading the asserts in `engine/tests/series_rooms.rs`
(or print the numbers with a one-line `dbg!` in a scratch copy of the test):

- **RC-V1** (`rc_v1_…`): stream m 5875.523331 lb/hr; R2 cfm 1312.594514; R2 return 74.83333333; C1 load 28000; D3 cfm 1319.589488.
- **RC-V5** (`rc_v5_…`): R1 4994.194831; R2 3005.679218 lb/hr (650 CFM at 55 F); R2 return 71.61586107; C1 cfm 1792.985735.
- **RC-V10** (`rc_v10_…`): m 5826.560636; R1 return 72.14285714; R2 cfm 1302.005975; D3 cfm 1309.000949; the test runs with an iteration limit of 2.
- **RC-V12 message text**: `rc_v12_…` asserts the exact text of the table above.

## Test cases (what each covers)

| # | Test (in `engine/tests/series_rooms.rs`) | Input | Expected | AC |
|---|---|---|---|---|
| 1 | `rc_v1_a_matching_series_pair…` | `valid/rc-v1-series-pair.json` | ok, no warning, values of 67.6 RC-V1 at 1e-6, `airflow_mode` calculated/user | 1 |
| 2 | `rc_v2…`, `rc_v3…`, `rc_v6…` | the mismatch fixtures; RC-V6 by editing R1 to User 1300 CFM | exact two errors each, in order | 1 |
| 3 | `rc_v3_the_half_cfm_boundary…` | R2 airflow 1312.10, 1313.08, 1312.08, 1313.10 | first two ok, last two two `flow_conflict` | 2 |
| 4 | `rc_v4_…` (two tests) | RC-V4; loads 4927 and 4955 | warning text exact; 4927 none, 4955 warning | 1, 2 |
| 5 | `rc_v5_…` (two tests) | RC-V5; R2 600 CFM | no warning; warning at 600 CFM, exact text; result cfm 650 within 1e-9 | 1, 2 |
| 6 | `rc_v7_…` (two tests) | RC-V7 and a 72.05 F variant | `setpoint_wrong_side` / `room_dt_too_small` with the series wording, only on R2 | 1 |
| 7 | `rc_v8_…` (two tests) | RC-V8 | ok although the seed demand is 624.27 lb/hr | 1, 3 |
| 8 | `rc_v9_…` (two tests), `the_warning_text_for_the_other_directions` | RC-V9, loads 6100/4927/4955 | values; warning text for each direction of the 67.2.6 table | 1, 2 |
| 9 | `rc_v10_…`, `rc_v15_…` | RC-V10 with `solve_air_with_max_iter(…, 2)`; RC-V15 default limit | ok | 3 |
| 10 | `rc_v11_…`, `rc_v12_…`, `rc_v13_…`, `rc_v14_…` | the fixtures | exact errors / values | 1 |
| 11 | `three_rooms_in_one_stream…`, `two_followers…` | R1 Calculated, R2 User matching, R3 User not matching; R3 Transfer; R2 Transfer | errors on R1 (naming R3 only) and R3, none on R2; ok with R3 Transfer | 3 |
| 12 | `a_lead_in_whose_net_load_is_zero…`, `a_lead_in_setpoint_within…`, `a_lead_in_with_two_transfer_rooms…` | edits of RC-V10 | the exact texts of AC3 | 3 |
| 13 | `an_explicit_calculated_mode…`, `an_airflow_on_a_transfer_room…` | rc-r1/r2/n/s with `airflow_mode` / `airflow_cfm` added | bit-identical `AirSolution` | 4 |
| 14 | `user_mode_without_an_airflow…`, `a_zero_or_negative_airflow…` | user mode with no cfm; cfm 0 and −5 in all three modes | the `invalid_parameter` texts, field `parameters.airflow_cfm` | 4 |
| 15 | `the_new_fixtures_validate_as_the_contract_says`, `the_airflow_mode_enums…` | all new fixtures, both schemas | valid/invalid as listed; lossless round trip; enums `calculated,user,transfer` | 4, 5 |
| 16 | `a_v3_result_built_from_rc_v4_and_rc_v9…` | `CalculationResult::ok(...).with_version(3)` | validates against the v3 result schema; a room without `airflow_mode` is refused | 5 |
| 17 | `the_series_logic_lives_once…`, `a_water_series_pair_keeps_the_v1_flow_conflict_text` | source text; `series-coils.json` with C2 dT 5 | logic in `flow.rs`/`solve.rs` only; water pair gives the v1 text "(more than 0.5% apart). Give them matching loads and dTs, or put them in parallel branches." | 6 |
| 18 | `the_order_of_the_records…` | RC-V1/V10/V13 and RC-V2/V3/V11/V12/V14 with records reversed and rotated | same numbers (1e-12), same issues in the same order | 7 |

## Things to confirm (the card's "tester" list)

1. **Goldens byte-identical:** `git diff origin/main -- engine/tests/golden engine/tests/golden.rs api` prints nothing.
2. **Existing-test edits match 67.4.6.** `git diff origin/main -- engine/tests ui/src/model/*.test.ts` touches only:
   - `engine/tests/airside_network.rs`: `temperature_out_of_range_uses_the_air_range_and_words` (advice text, 67.3 thermal.rs) and `rooms_in_series_that_need_different_flows_are_a_flow_conflict_in_air_words`, replaced by `rooms_in_series_whose_second_room_is_on_the_wrong_side_get_the_series_wording` (RC-V7).
   - `engine/tests/contract.rs`: `issue_codes_match_the_result_schema_enums_and_severity` (4 warnings, 33 codes, `V3_ONLY` 7).
   - `engine/tests/contract_v3.rs`: `the_six_new_codes…` → `the_seven_new_codes_are_v3_only_at_the_end_of_all`; `the_v3_result_schema_accepts_each_new_code…` (warning placed in `warnings`); `result_schema_accepts_a_built_result…` (`airflow_mode` in the `RoomResult` literal, plus the `AirflowMode` import); `the_engine_invalid_fixtures_report_the_documented_issues` (six new arms).
   - `ui/src/model/schema.v2.test.ts` (v3 code tests) and `schema.v2.tester.test.ts` (4 warnings, 33 codes).
   - **Two edits that 67.4.6 does not list** (flagged on the card, see the PR description): `engine/tests/contract.rs` `issue_code_serializes_to_exactly_the_section_14_4_strings` (one string `"room_setpoint_missed"` appended to the expected list, line ~636) and `engine/tests/contract_v3.rs` `VALUE_INVALID` (one name, `room-airflow-cfm-zero.json`, added, line ~120). Also one new `it` in `schema.v2.test.ts` ("the TS airflow modes equal the request and result schema enums") next to the edited tests. Confirm the owner accepted them.
3. **T6 tests unedited:** `git diff origin/main -- engine/tests/airside_network.rs` shows no change to the RC-R1, RC-R2 or RC-N tests, nor to `there_is_no_air_specific_copy_of_the_solver`.
4. **Same code, water untouched:** `git diff origin/main --stat -- engine/src` lists only `drawing.rs flow.rs graph.rs net.rs orient.rs result.rs solve.rs system.rs thermal.rs units.rs`. No `api/` file, no `model.rs`, `validate.rs`, `water.rs`, `air.rs`.

## Edge cases and failure paths to try by hand

- `rc-v3-series-user-mismatch.json` with R2 `airflow_cfm` set to `1312.10` and `1313.08` → `ok` internally (the API shows the interim coil error), at `1312.08` → two `flow_conflict` (edit the file and POST).
- `rc-v9-series-transfer.json` with `"airflow_cfm": 500` added to R2: the same response as without it.
- `rc-v1-series-pair.json` with R2 `airflow_cfm` removed: `invalid_parameter` on R2 `parameters.airflow_cfm`.
- `rc-v1-series-pair.json` with R2 `"airflow_mode": "auto"`: HTTP 422, one `schema_violation`.
- A v1 or v2 request (for example `schema/examples/valid/single-loop.json`): the same response as on `origin/main`.

## Before PASS (the card)

Push with `git push origin HEAD:<pr-branch>`. Confirm the PR's `headRefOid` equals your final local HEAD and that `ci` and `portability (windows)` **finished green** on that sha. Quote the job conclusions. Ignore `portability (macos)`.
