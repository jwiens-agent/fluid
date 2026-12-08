# Test handoff: V2.1-T7 Coupled solve and Air side coil results

Card `t_f02ec718`. Branch `feat/v2-1-t7-coupled-solve`. Plan: `docs/PLAN.md` 57.5, 58.3 to 58.5, 62.4, the card "V2.1-T7", 67.10.10. V2.1-T16 is dropped (Q-V2.1-16 → C): T7 depends on T3, T6, T15 and T17 only, and the RC-V19 item of AC8 is skipped (the fixture does not exist and nothing pins RC-V19).

## Setup, exactly as typed

```
cd /Users/jwiens/hermes-workspace/repos/fluid   # the checkout that holds the PR branch (the .worktrees/t_f02ec718 folder is empty)
git fetch origin && git checkout feat/v2-1-t7-coupled-solve
cargo build -p fluid-api
FLUID_ADDR=127.0.0.1:18080 ./target/debug/fluid-api &      # live binary for AC7 and AC8
```

Stop the server at the end (`kill <pid>` from `ps aux | grep fluid-api`).

## The full suite

```
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: `fmt` and `clippy` print nothing. **594 tests passed, 0 failed** at the final head of fix round 2 (sum of the `test result` lines; for comparison the fix-round-1 developer head had 587 and the tester head 592). Of these, 39 are in `engine/tests/coupled.rs` (31 first round, 6 fix round 1, 2 fix round 2) and 2 are new in `engine/src/system.rs` (`proxy_tests`); the 5 live-binary tests of the tester (`api/tests/v3_live_binary_tester.rs`) are in the sum. No UI file is touched, so the UI checks are not needed (the UI reads only `schema/examples/v3/valid/rc-s.json`, which is unchanged).

## Goldens and edits to existing tests (confirm both)

- `git diff $(git merge-base origin/main HEAD) -- engine/tests/golden engine/tests/golden.rs` prints nothing. No re-record, no `FLUID_UPDATE_GOLDEN`.
- `git diff $(git merge-base origin/main HEAD) --stat -- engine/tests api/tests` shows exactly these five modified files (plus the new `coupled.rs`). Every edit is below. All of them follow from removing the 59.4 interim error, or from adding the card's engine-invalid fixtures:

| File | Test | Edit |
|---|---|---|
| `api/tests/http.rs` | `v3_with_rooms_is_200_invalid_with_the_interim_message` | renamed `v3_with_rooms_is_200_ok_with_the_coupled_result`: RC-S now gives `ok` with an `air_side` block on `C1` |
| `api/tests/t17_live_binary_tester.rs` | `rc_v20_over_http_is_not_refused_by_orientation` | the assertion block: RC-V20 over HTTP is now `ok` with one `room_setpoint_missed` warning on R3 (was the interim error) |
| `engine/tests/airside_network.rs` | `a_solved_air_network_still_ends_in_the_interim_error_on_each_air_side_coil` | renamed `a_solved_air_network_gives_the_coupled_result_for_every_fixture`; the section comment changed |
| `engine/tests/contract_v3.rs` | `rc_s_ends_in_the_interim_error_on_its_two_air_side_coils_only` | renamed `rc_s_calculates_ok_and_matches_its_result_fixture`, comparing with the new `results/rc-s.result.json` |
| `engine/tests/contract_v3.rs` | `every_invalid_fixture_fails_the_schema_and_the_model_accepts_exactly_the_schema_valid_set` | its last assertion ("the engine never calculates it") has one exception: `duct-route-one-point.json`, whose only fault is a route, which the engine never reads, so it now calculates (the interim hid it). It asserts `ok` for that one file |
| `engine/tests/contract_v3.rs` | `the_engine_invalid_fixtures_report_the_documented_issues` | five new `match` arms for the five new engine-invalid fixtures (a missing arm panics) |
| `engine/tests/proxy_rule.rs` | `the_rc_v20_fixture_is_not_refused_by_orientation` | RC-V20 through `calculate_json` is `ok` with one warning (was the interim error) |

One fixture file is deleted: `schema/examples/v3/results/interim-airside-not-available.result.json` (the result of the removed interim; nothing else read it). If any edit above seems wrong, say so in the report; the architect can overrule.

**Fix round 1 adds no edit to an existing test.** The seven blocks above are the whole list, in both this file and the PR description; the architect accepted the `duct-route-one-point.json` one (ruling on PR #89, finding 3: routes are UI-only data, as `ENGINE_MAY_CALCULATE` does for v2). Round 1 adds only new tests (6 in `coupled.rs`) and a `docs/SCHEMA.md` paragraph for `v3/invalid/duct-route-one-point.json`.

Scope exceptions granted by the architect (PR #89 ruling, finding 5), listed separately from the test edits: `engine/src/graph.rs`, `net.rs`, `thermal.rs`, `validate.rs`, `drawing.rs` (the rated-load table and the removed interim) and the `README.md` paragraph. For fix round 1 the architect also granted `engine/src/flow.rs` and the solve/thermal plumbing (`solve.rs`, `system.rs`, `thermal.rs`).

## Test cases (live binary unless it says `cargo`)

`B=http://127.0.0.1:18080/api/v1/calculate` and `X=schema/examples/v3`. Post with `curl -s -X POST --data-binary @FILE $B`.

### AC1 RC-S (V2.1-6): `X/valid/rc-s.json`
Expected: `status` `ok`, `version` 3, no errors, no warnings. Within 1e-6 relative:
- `C1`: `mass_flow_lb_hr` 3334.001759, `gpm` 6.658111723, `air_side.effectiveness` 0.6319702602, `air_side.ua_btu_hr_f` 2450.603788, `outlet_temp_f` 54.77612021, `load_btu_hr` 36000.
- `C2`: `mass_flow_lb_hr` 1895.448777, `gpm` 3.785273864, `effectiveness` 0.6, `outlet_temp_f` 54.53012201, `load_btu_hr` 20000, `air_side.air_mass_flow_lb_hr` 4624.254473.
- `CH1`: `mass_flow_lb_hr` 5229.450536, `inlet_temp_f` 54.6869554, `load_btu_hr` 56000.
- Rooms `R1`, `R2`, `R3` `mass_flow_lb_hr`: 4994.194831, 2937.761665, 4624.254473.
- Within 1e-9: every room's `return_temp_f` is its setpoint (75, 72, 74 F); `C1.air_side.leaving_air_temp_f` is 55, `C2`'s is 56; pipe `P1` = `P2` + `P3` and `P4` + `P5` = `P6`; chiller load = `C1` load + `C2` load.
- `cargo test -p fluid-engine --test coupled rc_s` passes (3 tests).

### AC2 RC-K: `X/engine-invalid/rc-k-capacity-exceeded.json`
Expected: `invalid`, `results` `{}`, one error `coil_capacity_exceeded`, object `C1`, field `parameters.leaving_air_temp_f`, message exactly: "Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) it can only heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise the supply water temperature, increase the nominal capacity or the maximum water flow, or lower the setpoint."
`X/valid/rc-k-110.json`: `ok`, `C1` `mass_flow_lb_hr` 7218.052805, ratio to the nominal 4859.599123 lb/hr = 1.485318567, `gpm` 14.80061423, `effectiveness` 0.4285714286, `ua_btu_hr_f` 1284.445959, `outlet_temp_f` 156.7089011.

### AC3 RC-K-max
- `X/engine-invalid/rc-k-max-14-5.json`: `coil_capacity_exceeded` on `C1`, message starts "Coil C1: even at its maximum water flow of 14.50 GPM (set on the coil) it can only heat the air to 109.7 F, short of its 110.0 F leaving air temperature."
- `X/valid/rc-k-max-15.json`: `ok`, same numbers as `rc-k-110.json` (ratio 1.485318567).
- 20 GPM bit-identical to the field absent: `cargo test -p fluid-engine --test coupled rc_k_max_at_20` passes.
- `X/engine-invalid/rc-k-max-9-99.json`: one `invalid_parameter` on `parameters.max_water_gpm`: "Coil C1: its maximum water flow of 9.99 GPM is below its nominal water flow of 10.00 GPM. Enter at least the nominal flow, or clear the field to use 2 × nominal." 10 GPM is accepted (`cargo test ... coupled rc_k_max_below_nominal`).

### AC4 Other errors
- `X/engine-invalid/coil-water-temp-unusable.json` (chiller 58 F, setpoint 55 F): one `coil_water_temp_unusable` on `C1`, field `null`, `related_ids` `["CH1"]`, message "Coil C1: its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature."
- `X/engine-invalid/airside-coils-in-series.json`: two errors `airside_coils_in_series`, on `C1` (related `["C2"]`) and on `C2` (related `["C1"]`), field `null`, message "Coil C1: it is in series with Air side coil C2 on the water side. Air side coils in series are not supported yet; put them in parallel." (and the same with C1/C2 swapped).
- A Direct load coil in series with an Air side coil gives `flow_conflict` (v1 rule), not the series error: `cargo test -p fluid-engine --test coupled a_direct_load_and_an_air_side`.
- `not_converged` with an Air side coil: `cargo test -p fluid-engine --test coupled not_converged_with_air_side_coils` (object is `C1` or `C2`, message "Coil C?: its water flow did not settle after 1 iterations. Check for loops where mixed water feeds back into Air side coils, and simplify the arrangement.").
- Every 57.2 field rule and the cross-field rules give `invalid_parameter` on the right field: `cargo test -p fluid-engine --test coupled every_field_rule`, and RC-B (parallel flow, 200,000 BTU/hr, "at most 181,910 BTU/hr"): `... a_nominal_capacity_the_configuration_cannot_give`.

### AC5 Result shape
An Air side coil result has `mass_flow_lb_hr`, `gpm`, `inlet_temp_f`, `outlet_temp_f`, `load_btu_hr` and an `air_side` block with `air_mass_flow_lb_hr`, `air_cfm`, `entering_air_temp_f`, `leaving_air_temp_f`, `water_dt_f`, `effectiveness`, `ua_btu_hr_f`. A Direct load coil result has no `air_side`. `water_dt_f` = |`inlet_temp_f` − `outlet_temp_f`|. `cargo test -p fluid-engine --test coupled an_air_side_coil_has_the_v2_fields` and `cargo test -p fluid-engine --test contract_v3` (all v3 result fixtures validate).

### AC6 Goldens and CI
Goldens unchanged (above). `ci` and `portability (windows)` green on the final head; `portability (macos)` is ignored (owner decision). Confirm `headRefOid` equals the local HEAD and quote the job conclusions.

### AC7 Live binary, hand comparison
POST RC-S, RC-K (both the 120 F error and the 110 F solve), RC-K-max (14.5 GPM) and the series fixture, and compare by hand in `TEST_REPORT.md`: three values each (for RC-K and RC-K-max also the limit quoted in the message). The reference values are in AC1 to AC4 above and in `docs/PLAN.md` 62.4.

### AC8 Rooms in series end to end
POST (live) and expect:
- `X/valid/rc-v1-series-pair.json`, `rc-v4-setpoint-miss.json`, `rc-v9-series-transfer.json` and `rc-v12-all-transfer-ring.json` (in `engine-invalid/`): the first three `ok`. RC-V1: `R1` and `R2` `mass_flow_lb_hr` 5875.523331, `R2` `cfm` 1312.594514, `C1` `load_btu_hr` 28000. RC-V4: warning `room_setpoint_missed` on `R2` ("it reaches 76.3 F, not its 75.0 F setpoint"), `C1` load 30100. RC-V9: `R2` `return_temp_f` 74.83333333. RC-V12: `invalid`, two `flow_undetermined` errors on `R1` and `R2`.
- `cargo test -p fluid-engine --test coupled the_series` (`..._calculate_ok_with_the_67_6_room_values`, `..._give_exactly_their_errors_through_calculate_json`) covers the seven T15 `ok` fixtures (`rc-v1`, `rc-v4`, `rc-v5`, `rc-v8`, `rc-v9`, `rc-v10`, `rc-v13`; also `rc-v16` and `rc-v20`), the five T15 engine-invalid fixtures (`rc-v2`, `rc-v3`, `rc-v11`, `rc-v12`, `rc-v14`), and the water-side balances for each `ok` case.
- Envelope warnings order (air warnings in room-id order, then water warnings): `... the_envelope_warnings_are_the_air_warnings_then_the_water_warnings`.
- New result fixtures `results/rc-v1-series-pair.result.json`, `rc-v4-setpoint-miss.result.json`, `rc-v9-series-transfer.result.json` validate and match the engine: `... the_result_fixtures_of_the_series_cases`.
- RC-V19 is skipped (the fixture does not exist). Do not add one.

### AC9 Fix round 1 (architect ruling on PR #89)

Live binary, with `B` and `X` as above. Build each drawing by editing `X/valid/rc-k-110.json` (a small Python or `jq` edit is fine, or run the `cargo` test named in each line):

- **Shared stream, rated coil governs** (`cargo test -p fluid-engine --test coupled a_rated_coil_governs_a_shared_stream`): add a heating Direct load coil `C0` (load 72.4 BTU/hr, `dt_f` 0.01, `mode` heating, with an `airside.position`) in series with `C1` on the water loop, B1 → C0 → C1 → B1, and set `C1.max_water_gpm` to 14.86. Expected: `ok`; `C1` `mass_flow_lb_hr` about 7218 to 7221 (never above the cap of 14.86 GPM; `gpm` ≤ 14.86), `C1` `load_btu_hr` 96000, and `C0` `mass_flow_lb_hr` equal to `C1`'s. Repeat with B1 → C1 → C0 → B1: same properties.
- **Beyond 0.5 %** (`... a_direct_load_coil_beyond_the_tolerance`): the same with C0 load 73.5: `invalid`, one `flow_conflict` on `C0` with `related_ids` `["C1"]`, in both orders, with and without `max_water_gpm`.
- **The reviewer's own value** (`... the_reviewers_shared_stream_reproduction_never_exceeds_the_cap`): C0 load 72.61361121605006, dt 0.01, `max_water_gpm` 14.86, both orders. The two outcomes the rule allows: `ok` with `C1` under the cap and every coil's `operate` giving its load, or `flow_conflict` on `C0` (related `C1`). Never `ok` with `C1` over the cap. (Note for the tester: with these exact numbers C0's own need is within 0.5 % of C1's flow when C0 is first, so the result is `ok` with C1 at about 14.81 GPM; the old build gave 14.87 GPM, over the cap.)
- **Saturated coil** (`... a_saturated_coil_gives_its_own_error`): `engine-invalid/rc-k-capacity-exceeded.json` with `nominal.water_gpm` 0.5 and `nominal.capacity_btu_hr` 15000: one error, `coil_capacity_exceeded` on `C1`, field `parameters.leaving_air_temp_f`, message containing "1.00 GPM (2 × nominal)", and no `temperature_out_of_range`. `engine-invalid/coil-water-temp-unusable.json` with `CH1.supply_temp_f` 58, 200 and 249: each gives exactly one `coil_water_temp_unusable` on `C1`, related `["CH1"]`.
- **A genuine range error is kept** (`... a_genuine_range_error_of_a_direct_load_coil_is_kept`): C0 with `dt_f` 150 ahead of `C1` on the 170 F loop: `temperature_out_of_range` is among the errors; neither `coil_capacity_exceeded` nor `coil_water_temp_unusable` is.
- **Coil rating in the preflight** (`... a_coil_rating_error_is_reported_with_the_structural_errors`): RC-B (parallel flow, 200,000 BTU/hr) with `ducts` emptied: the `invalid_parameter` on `parameters.nominal.capacity_btu_hr` and the air structure error are reported together. RC-B alone still gives its single error. Note: when only the rating is wrong and the air solve itself fails, the air error is reported (as `solve_air` alone does; `airside_network.rs::setpoint_wrong_side_for_a_coil` pins this and may not be edited).
- **The one-point duct route** (`cargo test -p fluid-engine --test contract_v3 every_invalid_fixture`): `X/invalid/duct-route-one-point.json` calculates `ok` (the engine never reads routes). The contract test is unchanged from round 0, and `docs/SCHEMA.md` now lists the fixture.

## R19.4 audit (the reviewer will read this too)

- `cargo test -p fluid-engine --test coupled the_loop_code_does_not_name_the_rated_coil` (no `RatedCoil` or `RatedLoad` in the code lines of `orient.rs`, `flow.rs`, `validate.rs`, `thermal.rs`).
- `... the_rated_flow_rule_lives_once_in_the_flow_rule_and_stage_3_uses_the_seed_function`: `water_flow_for` is called in exactly one place of the engine (the rated rule inside `required_flow`); stage 3's `proxy_flows` has no per-kind code.
- `cargo test -p fluid-engine --lib proxy_tests`: a rated coil's stage-3 proxy equals the seed step's flow bit for bit (RC-S, RC-K, RC-R1, RC-V1), and a saturated coil's proxy and seed are both the maximum water flow.

## Edge cases and failure paths to try

- A drawing with problems in both views (a room setpoint of 400 F plus the series layout) reports both: `coupled.rs` `two_air_side_coils_in_series_give_the_error_on_both_and_no_iteration_runs`. The series error is also the answer at iteration limit 0.
- Reorder the arrays of `rc-s.json` (reverse, rotate): identical numbers (`the_order_of_the_records_changes_no_number`).
- Heating coil with a boiler at 105 F and a 110 F setpoint: `coil_water_temp_unusable`, "... cannot heat the air ... Raise the hot water temperature ...".
- A heating coil on a chiller (mode mismatch): `ok` with the `mode_conflict` warning on the coil.
- Three Air side coils on one stream: each error names the other two ("Air side coils C1 and C3").
- A bypass that feeds water back into a coil settles slowly: 50 passes give `not_converged` on the coil, 100 passes solve (`a_mixing_loop_through_air_side_coils_solves_and_balances`). Known, and noted in the owner guide.
- Windows: result-fixture comparisons use the existing Windows-only 1e-12 helper; reference comparisons are 1e-6 or 1e-9 everywhere.

## Fix round 2 (architect ruling, issuecomment-7530079480)

Final-head total: **594 passed, 0 failed** (labelled apart from the round-1 developer head, 587, and the round-1 tester head, 592). Files: `engine/src/system.rs`, `engine/src/thermal.rs`, `engine/tests/coupled.rs` (+2 tests), `engine/tests/airside_network.rs` (one input edit).

Edit to an existing test (input only, granted by the architect): `airside_network.rs::setpoint_wrong_side_for_a_coil`, cooling case: nominal capacity set to 30,000 BTU/hr (a comment says why). Every assertion and message is unchanged.

| Case | Input | Expected |
|---|---|---|
| 1a | `rc-k-110.json`, C1 `parallel_flow`, nominal capacity 200,000; then the same with `rooms[0].parameters.setpoint_f` = 109.95 | both: exactly one error, `invalid_parameter` on C1, field `parameters.nominal.capacity_btu_hr`, identical messages |
| 1b | `rc-k-110.json` valid rating, R1 setpoint 109.95 | exactly one error, `room_dt_too_small` on R1 |
| 1c | RC-B plus `ducts: []` | structural errors plus the rating error (existing test, unchanged) |
| 2a | `rc-k-110.json`, B1 supply 249, C1 nominal 175,000, a heating Direct load coil C0 (dT 140, load 99,562.24 BTU/hr) in series BEFORE C1 (B1→C0→C1→B1) | exactly one error: `flow_conflict` on C0, related `[C1]`; no `temperature_out_of_range` |
| 2b | same, C0 load 100,000 | same property |
| 2c | round-1 cases | unchanged (existing tests `a_saturated_coil_gives_its_own_error_and_never_a_range_error`, RC-K and RC-K-max tests, the Direct 170→20 F range test) |

Run: `cargo test -p fluid-engine --test coupled a_bad_rating a_coil_that_first_saturates` (one filter per run: `cargo test -p fluid-engine --test coupled a_bad_rating`, then `... first_saturates`). Goldens: `git diff $(git merge-base origin/main HEAD) -- engine/tests/golden engine/tests/golden.rs` prints nothing.
