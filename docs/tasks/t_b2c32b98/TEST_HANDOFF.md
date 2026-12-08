# Test handoff: V2.1-T15 Rooms in series and the room airflow modes

Card `t_b2c32b98`. Branch `feat/v2-1-t15-series-rooms` (round 0 from `origin/main` 369d110; **fix round 1**, card `t_59833bde`, adds the requirements of `docs/PLAN.md` 67.10.9 and has `origin/main` 43ab3b6 merged in).
Plan: `docs/PLAN.md` section 67, **67.10** (round 1) and the task card V2.1-T15 (AC1–AC9).
Reference numbers: `docs/reference/series_rooms_ref.py` and `series_rooms_ref.out.txt` (RC-V1 … RC-V20).

**What round 1 changed (so you know what to re-check).** (1) A stream whose flow no component fixes (a boiler, chiller, coil air outlet or Transfer room) is judged on the *real* flows only: `Topology::orient(flows, judge)`; the first orientation (proxies) never judges it. (2) One `reverse_flow` text for every such component (67.10.3). (3) Roles: `is_pass_through()` and `sets_outlet_state()`; no flow, orientation or lead-in decision calls `is_transfer()` or matches an `AirflowMode`. (4) The `room_setpoint_missed` warning applies to every room, so a Calculated follower gets it (RC-V18). (5) Result-contract wording. (6) New fixtures `valid/rc-v16-transfer-branch-forward.json` and `engine-invalid/rc-v17-room-pulls-air-backwards.json`. (7) Test hardening. No UI file changed in round 1.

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
passes **519** tests, 0 failed (sum of every `test result` line; `series_rooms` is 50 of them, `contract_v3` 28).
UI (unchanged in round 1, so the round-0 figures hold): **106 test files, 2156 tests** pass (CI on 90b1ee4; the round-0 figure was 2153, before the file-I/O tests picked up the new fixtures); lint, typecheck and build exit 0.

## AC9: the API binary and every new fixture

```
cargo build -p fluid-api
FLUID_ADDR=127.0.0.1:9123 ./target/debug/fluid-api &
cd schema/examples/v3
for f in valid/rc-v1-series-pair valid/rc-v4-setpoint-miss valid/rc-v5-parallel-user \
         valid/rc-v8-series-calculated-match valid/rc-v9-series-transfer \
         valid/rc-v10-transfer-lead-in valid/rc-v13-transfer-return-main valid/rc-v16-transfer-branch-forward \
         engine-invalid/rc-v2-series-calculated-mismatch engine-invalid/rc-v3-series-user-mismatch \
         engine-invalid/room-user-airflow-missing engine-invalid/rc-v11-transfer-lead-in-wrong-side \
         engine-invalid/rc-v12-all-transfer-ring engine-invalid/rc-v14-transfer-branch \
         engine-invalid/rc-v17-room-pulls-air-backwards \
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
| the 8 `valid/` files | HTTP 200, `status: invalid`, one error: `invalid_parameter` on `C1`, field `parameters.coil_type`, "…the Airside calculation is not available in this build yet…" (the 59.4 interim; every drawing here has an Air side coil C1, and T7 will replace it). RC-V16 is `ok` inside the engine (checked by the test below); its API response is the interim error like the other seven |
| `rc-v17-room-pulls-air-backwards` | HTTP 200, exactly two `reverse_flow` errors, D6 then D7, `field` null, `related_ids` `["R3"]`, nothing else. D6 text, exactly: "Duct D6: the real flows need 1248.549 lb/hr to run backwards through Room R3 (out port to in port). At duct junction DJ2, where this duct's stream starts, the other ducts take 6242.744 lb/hr out but bring only 4994.195 lb/hr in, and the difference can only come back through this stream. Reverse flow through a component is not allowed: lower the flow taken out at DJ2, or give DJ2 another supply." D7 is the same with "Duct D7" and no other change |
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

Expected: `50 passed; 0 failed`. The air numbers are not in an API response until V2.1-T7,
so the tests are the check. In `TEST_REPORT.md` hand-check these against
`docs/reference/series_rooms_ref.out.txt` by reading the asserts in `engine/tests/series_rooms.rs`
(or print the numbers with a one-line `dbg!` in a scratch copy of the test):

- **RC-V1** (`rc_v1_…`): stream m 5875.523331 lb/hr; R2 cfm 1312.594514; R2 return 74.83333333; C1 load 28000; D3 cfm 1319.589488.
- **RC-V5** (`rc_v5_…`): R1 4994.194831; R2 3005.679218 lb/hr (650 CFM at 55 F); R2 return 71.61586107; C1 cfm 1792.985735.
- **RC-V10** (`rc_v10_…`): m 5826.560636; R1 return 72.14285714; R2 cfm 1302.005975; D3 cfm 1309.000949; the test runs with an iteration limit of 2.
- **RC-V12 message text**: `rc_v12_…` asserts the exact text of the table above.
- **RC-V16** (`rc_v16_…`, round 1): `ok`, no warning; R1 4994.194831; R2 3329.463221 (supply 65); R3 1664.73161 forward, supply 65, cfm 367.0052971, return 67.5; DJ1 mix = C1 entering air 79.16666667; C1 load 29000, cfm 1130.744531.
- **RC-V17** (`rc_v17_…`, round 1): exactly the two errors of the API table above (the test asserts the full text, the field `None` and `related_ids` `["R3"]`); the quoted numbers are R2 6242.743539 against R1 4994.194831, so R3 −1248.548708.
- **RC-V18** (`rc_v18_…`, round 1): R1 44.06642498 lb/hr; R2 cfm 9.844458852, return 92.77777778; C1 load 400; one warning on R2, field `parameters.airflow_mode`, related `["R1"]`: "Room R2: it carries 9.8 CFM, the flow Room R1 sets, and reaches 92.8 F, not its 92.0 F setpoint. To reach the setpoint, raise the airflow of its duct stream or lower the supply air temperature." Control at R2 215 BTU/hr: no warning, return 92.30555556.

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
| 18 | `the_order_of_the_records…` | RC-V1/V10/V13/V16 and RC-V18 (in memory), RC-V2/V3/V11/V12/V14/V17 with records reversed and rotated | same numbers (1e-12) on **every** room, duct, duct junction and coil field, same warnings, same issues in the same order | 7 |
| 19 | `rc_v16_…` | `valid/rc-v16-transfer-branch-forward.json` | ok, no warning, the RC-V16 numbers above | 1 (round 1) |
| 20 | `rc_v17_…`, `a_reverse_flow_is_reported_on_the_real_flows_in_every_record_order` | `engine-invalid/rc-v17-room-pulls-air-backwards.json`; shuffled records; D6 and D7 drawn backwards | exactly the two errors, the same in every order | 1, 2, 7 (round 1) |
| 21 | `rc_v18_…` (two tests), `the_setpoint_warning_is_silent_on_every_other_reference_room` | R2 220 and 215 BTU/hr; RC-V1, V8, V10, V13, V15, V16 | warning with `related_ids` `["R1"]` at 220, none at 215; no warning on the others | 4 (round 1) |
| 22 | `the_heating_advice_…` (three tests) | a heating ring (coil leaving air 100 F, R1 Calculated heating 72 F, R2 Transfer heating): R2 3000 BTU/hr @ 70, 3000 @ 74, 500 @ 70 | the three heating rows of the 67.2.6 advice, exact text | 4, 7 (round 1) |
| 23 | `a_water_source_stream_with_a_negative_proxy_and_a_positive_real_flow_solves` | `direction.rs`'s near-balanced drawing with X replaced by boiler B2 (Ja → B2 → Jb, 160 F) | `ok`; XA and XB `a_to_b` with a positive flow (this gave `reverse_flow` before round 1). The test asserts the proxy sign (q3/20 < q2/20) and the real sign | 1 (round 1) |
| 24 | `a_reversed_water_source_stream_gets_the_one_reverse_flow_text` | the drawing of `orient.rs`'s `reverse_flow_names_the_source_stream_and_its_sources` | `reverse_flow` on P1 and P4, related `["B1"]`, text "Pipe P1: the real flows need … lb/hr to run backwards through Boiler B1 (out port to in port). At junction J2, where this pipe's stream starts, the other pipes take … lb/hr out but bring only … lb/hr in, …"; out − in equals the quoted backwards flow within 0.002 | 2 (round 1) |
| 25 | `the_series_logic_lives_once…` (extended) | source text | `graph.rs` has `is_pass_through` and `sets_outlet_state`; `orient.rs`, `flow.rs` and the `iterate` section of `solve.rs` do not call `is_transfer()`; `flow.rs` and `iterate` do not name `AirflowMode::Calculated`; the stage-4 loops hold no `is_free_pipe`, `source_stream_sources` or `name_sources` | 3 (round 1) |

## Things to confirm (the card's "tester" list)

1. **Goldens byte-identical:** `git diff origin/main -- engine/tests/golden engine/tests/golden.rs api` prints nothing.
2. **Existing-test edits match 67.4.6.** `git diff origin/main -- engine/tests ui/src/model/*.test.ts` touches only:
   - `engine/tests/airside_network.rs`: `temperature_out_of_range_uses_the_air_range_and_words` (advice text, 67.3 thermal.rs) and `rooms_in_series_that_need_different_flows_are_a_flow_conflict_in_air_words`, replaced by `rooms_in_series_whose_second_room_is_on_the_wrong_side_get_the_series_wording` (RC-V7).
   - `engine/tests/contract.rs`: `issue_codes_match_the_result_schema_enums_and_severity` (4 warnings, 33 codes, `V3_ONLY` 7).
   - `engine/tests/contract_v3.rs`: `the_six_new_codes…` → `the_seven_new_codes_are_v3_only_at_the_end_of_all`; `the_v3_result_schema_accepts_each_new_code…` (warning placed in `warnings`); `result_schema_accepts_a_built_result…` (`airflow_mode` in the `RoomResult` literal, plus the `AirflowMode` import); `the_engine_invalid_fixtures_report_the_documented_issues` (six new arms).
   - `ui/src/model/schema.v2.test.ts` (v3 code tests) and `schema.v2.tester.test.ts` (4 warnings, 33 codes).
   - **The two edits that 67.4.6 did not list in round 0 are now granted there (ruling 2 on PR #83):** `engine/tests/contract.rs` `issue_code_serializes_to_exactly_the_section_14_4_strings` (one string `"room_setpoint_missed"` appended to the expected list, line ~636) and `engine/tests/contract_v3.rs` `VALUE_INVALID` (one name, `room-airflow-cfm-zero.json`, added, line ~120). Also one new `it` in `schema.v2.test.ts` ("the TS airflow modes equal the request and result schema enums", the parity test of ruling 3).
   - **Round 1 adds exactly one existing-test edit:** `engine/tests/contract_v3.rs` `the_engine_invalid_fixtures_report_the_documented_issues` gains one arm, for `rc-v17-room-pulls-air-backwards.json` (67.10.9 item 8). `engine/tests/series_rooms.rs` is the developer's own file and may change freely (the permutation test, the source-text test and the new tests). No other existing test file differs from round 0: `git diff 239a94b -- engine/tests ui` should list only `contract_v3.rs` and `series_rooms.rs`.
   - The water tests of 67.4.6 (`direction.rs`, `orient.rs`, the golden tests) are **unedited**: `git diff origin/main -- engine/tests/direction.rs engine/tests/orient.rs` prints nothing.
3. **T6 tests unedited:** `git diff origin/main -- engine/tests/airside_network.rs` shows no change to the RC-R1, RC-R2 or RC-N tests, nor to `there_is_no_air_specific_copy_of_the_solver`.
4. **Same code, water untouched:** `git diff origin/main --stat -- engine/src` lists only `drawing.rs flow.rs graph.rs lib.rs net.rs orient.rs result.rs solve.rs system.rs thermal.rs units.rs` (`lib.rs` is the round-1 scope exception: `calculate_traced` and the helper it no longer needs). No `api/` file, no `model.rs`, `validate.rs`, `water.rs`, `air.rs`.
5. **R19.4 audit (round 1), by reading.** In `engine/src/orient.rs`, `engine/src/flow.rs`, `solve.rs` `iterate` and `SeriesPlan`, and `system.rs` `map_air_flow_issues`, no decision is keyed on a component kind, a medium or `AirflowMode`: `grep -n "is_transfer\|AirflowMode" engine/src/orient.rs engine/src/flow.rs` shows only `orient.rs` `proxy_flows` (the per-kind proxy constants, 67.10.5 A6, a documented limitation) and a doc comment. `solve.rs` `required_flow` and the message wording may name the mode. `system.rs` `setpoint_warning` names the mode only in the wording of the lead.
6. **Round-1 limits are not built:** RC-V19 and RC-V20 are documented limitations. `rc_v19`/`rc_v20` tests do not exist, and a transient reversal still reports `reverse_flow` (no test pins it).
7. **AC4 wording (ruling 4):** `room-airflow-cfm-zero.json` gives HTTP 200 `invalid_parameter` (the engine refuses it); the other three `invalid/` room files give HTTP 422 `schema_violation`. This is what the table above says; the behaviour did not change.

## Edge cases and failure paths to try by hand

- `rc-v3-series-user-mismatch.json` with R2 `airflow_cfm` set to `1312.10` and `1313.08` → `ok` internally (the API shows the interim coil error), at `1312.08` → two `flow_conflict` (edit the file and POST).
- `rc-v9-series-transfer.json` with `"airflow_cfm": 500` added to R2: the same response as without it.
- `rc-v1-series-pair.json` with R2 `airflow_cfm` removed: `invalid_parameter` on R2 `parameters.airflow_cfm`.
- `rc-v1-series-pair.json` with R2 `"airflow_mode": "auto"`: HTTP 422, one `schema_violation`.
- A v1 or v2 request (for example `schema/examples/valid/single-loop.json`): the same response as on `origin/main`.

## Before PASS (the card)

Push with `git push origin HEAD:<pr-branch>`. Confirm the PR's `headRefOid` equals your final local HEAD and that `ci` and `portability (windows)` **finished green** on that sha. Quote the job conclusions. Ignore `portability (macos)`.
