# T3 tester handoff: Air side coil duty from temperatures

Branch `wt/t_ad2d5ff3`, card t_ad2d5ff3. Spec: docs/PLAN.md V2.1.1-T3, 70.4.2, 70.4.4, L79-L81, L83, L87; SPEC R31.1.

## Setup
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ad2d5ff3
export TMPDIR=~/scratch/<your-card-id> && mkdir -p $TMPDIR
```
Full suite: `cargo test -q --workspace` -> expected **626 passed, 0 failed** (51 test binaries). `cargo clippy -q --workspace --all-targets` and `cargo fmt --check` are clean.

## Test cases (all in `engine/tests/airside_duty.rs`, 14 tests; run `cargo test -q --test airside_duty`)
| Criterion | Test | Input -> expected |
|---|---|---|
| 2 | `a_55_f_setpoint_with_75_f_air_and_44_f_water_cools` | RC-R1: 44 F water, 55 F set, 75 F air -> leaving 55, water outlet warmer than inlet |
| 2 | `a_115_f_setpoint_with_95_f_air_and_180_f_water_heats` | 95 F air, 180 F water -> heats, water outlet cooler |
| 2 | `swapping_the_v3_mode_...` (two) | flip `mode` -> byte-identical result JSON |
| 3 | `cooling_needed_with_water_warmer_...` | 60 F water, 55 F set, 75 F air, either mode -> exactly one `coil_water_temp_unusable` on C1, text "the entering water (60.0 F) cannot move the air towards the setpoint (55.0 F)...", no word "mode" |
| 3 | `heating_needed_with_water_cooler_...` | 105 F water, 110 F set -> same code |
| 4 | `entering_air_equal_to_the_setpoint_is_off`, `a_coil_that_is_off_...`, `duty_of_temps_...` | equal temps -> duty None, 0 flow, no coil issue at 44/60/120/180 F water |
| 5 | `equal_nominal_...refused`, `a_cooling_rating_on_a_heating_coil_...accepted` | equal nominal temps -> `invalid_parameter` on `parameters.nominal`, "must differ"; swapped-direction ratings accepted |
| 6 | `entering_air_that_crosses_the_setpoint_...` | setpoint swept through entering air (+-1e-12 ... 1 F), max_iter 1/2/100 -> no panic, ok or an error |
| T2 item | `a_saturated_heating_coil_cools_its_water_...` | saturated heating coil: water outlet < inlet; saturated cooling: outlet > inlet |
| 7 | `no_coil_mode_outside_the_legacy_serde_types` and `grep -rn CoilMode engine/src` | no output (type is now `LegacyMode`) |

Also changed existing tests (L87, mode-worded texts / internal structs): `drycoil.rs`, `drycoil_tester*.rs` (no `heating` field; WrongDirection test replaced), `net_core.rs` (`rated_coil(0)`), `direction.rs` and `validation.rs` (`CoilMode`->`LegacyMode`), `coupled.rs` (two message texts, equal-nominal cross-field case, two wrong-side tests removed), `airside_network.rs` (one wrong-side test removed), `contract_v3.rs` (one expectation), `api/tests/v3_live_binary_tester.rs` (message text).

## Criterion 1: byte comparison
Every JSON under `schema/examples` and `engine/tests/golden` was run through `calculate_json` before and after. Only two outputs differ, both engine-invalid fixtures (see OWNER_GUIDE). All valid v2 and v3 outputs are identical.

## Edge cases to try
- A v3 drawing with `mode` the wrong way round for its temperatures: result identical to the right mode.
- RC-S with C1's setpoint equal to its entering air (73.888... F): `invalid`, one `setpoint_wrong_side` on room R2 (existing rule), no coil issue, no panic.
- Do not touch `ui/`.
