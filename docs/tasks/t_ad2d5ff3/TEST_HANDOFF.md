# T3 tester handoff: Air side coil duty from temperatures

Branch `wt/t_ad2d5ff3`, card t_ad2d5ff3. Spec: docs/PLAN.md V2.1.1-T3, 70.4.2, 70.4.4, L79-L81, L83, L87; SPEC R31.1.

## Setup
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ad2d5ff3
export TMPDIR=~/scratch/<your-card-id> && mkdir -p $TMPDIR
```
Full suite: `cargo test -q --workspace` -> expected **635 passed, 0 failed** (52 result lines; airside_duty has 16 tests). `cargo clippy -q --workspace --all-targets` and `cargo fmt --check` are clean.

## Test cases (all in `engine/tests/airside_duty.rs`, 14 tests; run `cargo test -q --test airside_duty`)
| Criterion | Test | Input -> expected |
|---|---|---|
| 2 | `a_55_f_setpoint_with_75_f_air_and_44_f_water_cools` | RC-R1: 44 F water, 55 F set, 75 F air -> leaving 55, water outlet warmer than inlet |
| 2 | `a_115_f_setpoint_with_95_f_air_and_180_f_water_heats` | 95 F air, 180 F water -> heats, water outlet cooler |
| 2 | `swapping_the_v3_mode_...` (two) | flip `mode` -> byte-identical result JSON |
| 3 | `cooling_needed_with_water_warmer_...` | 60 F water, 55 F set, 75 F air, either mode -> exactly one `coil_water_temp_unusable` on C1, text "the entering water (60.0 F) cannot move the air towards the setpoint (55.0 F)...", no word "mode" |
| 3 | `heating_needed_with_water_cooler_...` | 105 F water, 110 F set -> same code |
| 4 | `entering_air_equal_to_the_setpoint_is_off`, `entering_air_inside_the_off_band_is_off_with_zero_heat`, `a_coil_whose_entering_air_equals_..._full_path`, `a_coil_that_is_off_...`, `duty_of_temps_...` | equal or in-band temps -> duty None, heat 0.0, flow 0; full path gives exactly zero_flow P1, P2 |
| 5 | `equal_nominal_...refused`, `a_cooling_rating_on_a_heating_coil_...accepted` | equal nominal temps -> `invalid_parameter` on `parameters.nominal`, "must differ"; swapped-direction ratings accepted |
| 6 | `entering_air_that_crosses_the_setpoint_...` | entering-air sweep, see fix round 1 below |
| T2 item | `a_saturated_heating_coil_cools_its_water_...` | saturated heating coil: water outlet < inlet; saturated cooling: outlet > inlet |
| 7 | `no_coil_mode_outside_the_legacy_serde_types` and `grep -rn CoilMode engine/src` | no output (type is now `LegacyMode`) |

Also changed existing tests (L87, mode-worded texts / internal structs): `drycoil.rs`, `drycoil_tester*.rs` (no `heating` field; WrongDirection test replaced), `net_core.rs` (`rated_coil(0)`), `direction.rs` and `validation.rs` (`CoilMode`->`LegacyMode`), `coupled.rs` (two message texts, equal-nominal cross-field case, two wrong-side tests removed), `airside_network.rs` (one wrong-side test removed), `contract_v3.rs` (one expectation), `api/tests/v3_live_binary_tester.rs` (message text).

## Criterion 1: byte comparison
Every JSON under `schema/examples` and `engine/tests/golden` was run through `calculate_json` before and after. Only two outputs differ, both engine-invalid fixtures (see OWNER_GUIDE). All valid v2 and v3 outputs are identical.

## Edge cases to try
- A v3 drawing with `mode` the wrong way round for its temperatures: result identical to the right mode.
- RC-S with C1's setpoint equal to its entering air (73.888... F): `invalid`, one `setpoint_wrong_side` on room R2 (existing rule), no coil issue, no panic.
- Do not touch `ui/`.

## Fix round 1 (architect decision, PR #102 comment 7713441403)
Changes: `Graph::heat_load_btu_hr` returns 0.0 for an off coil (`engine/src/graph.rs`); tests in `engine/tests/airside_duty.rs` (now 16); two SCHEMA.md spots; docs.
Run: `cargo test -q --test airside_duty` -> 16 passed; `cargo test -q --workspace` -> 635 passed, 0 failed.

| Case | Input | Expected |
|---|---|---|
| Off coil, equal | `rated_ring(chiller(44), 60.0, 60.0)` | duty None, heat Some(0.0), solve stops with an error and none on C1 |
| Off coil, in band | `rated_ring(chiller(44), 60.0+5e-10, 60.0)` | duty None, heat Some(0.0), `water_flow_for` = `Rated::Flow(0.0)`, same stop |
| Full path | rc-r1, R1 user 1000 CFM, cooling 1e-6 | `solve_air` C1 entering-leaving <= 1e-9; `calculate_json` invalid with exactly [zero_flow P1, zero_flow P2], no warnings |
| Sweep (AC6/R2) | rc-r1, R1 user 1000 CFM, supply 44 / 180, loads as in the architect's table | 44 cooling 1000/1/1e-3: ok, water flow>0, outlet>inlet, entering air>55. In band (44 and 180, cooling and heating 1e-6): exactly [zero_flow P1, P2]. 44 heating 1e-3/1/1000 and 180 cooling 1000/1/1e-3: exactly one coil_water_temp_unusable on C1. 180 heating 1e-3/1/1000: ok, outlet<inlet, entering air<55. At max_iter 1 and 2: same issues, or exactly one not_converged |

Deviation to note: the architect asked that the network-level `solve::solve` give only `zero_flow` errors. At that layer (no drawing, no orientation pass) the engine instead stops in `flow::solve_flows` with one `internal_error` ("Coil C1 was given a flow of 0 lb/hr ..."), no object id. `zero_flow` on P1/P2 comes from the orientation pass of a full Calculate and is asserted in the full-path test and the sweep. The network-level tests assert the internal-error stop and no C1 issue. Fixing it would touch flow.rs/solve.rs (outside this round's scope); a full Calculate never reaches it. Suggest backlog.
Also: SCHEMA.md line 663 (error-code table) still lists a coil clause for `setpoint_wrong_side`; not in the two sanctioned spots, left for T4/backlog.
