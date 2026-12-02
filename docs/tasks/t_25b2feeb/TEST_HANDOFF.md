# T6 test handoff: thermal solve, iteration and `calculate`

Card: t_25b2feeb. Branch: `wt/t_25b2feeb`. Base: main at 515e0aa (T1-T5, T8).

## Setup

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_25b2feeb   # or a fresh clone, then: git checkout wt/t_25b2feeb
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt and clippy silent (clippy prints one pre-existing
`unused dependency fluid-engine` warning for the `api` crate manifest; it is
a warning, not an error, and is not part of T6). `cargo test --workspace`:
**182 passed, 0 failed** (pre-merge T6 snapshot; 196 after merging main, see OWNER_GUIDE) (sum of every `test result:` line). That is 155 tests
from main plus 27 new: `acceptance.rs` 7, `mixing.rs` 4, `topology.rs` 16.
Two existing tests in `engine/tests/contract.rs` were edited (see "Outside
the card's file list").

No dependencies were added.

## Print the actual deviations (AC5 and chiller)

```bash
cargo test -p fluid-engine --test acceptance -- --nocapture --test-threads=1
```

Expected output includes these lines (values are what the developer got on
this head; the test fails if any flow/GPM/load deviates >= 0.5 % or the worst
deviation is >= 0.1 %, or any temperature deviates >= 0.05 F):

```
AC5: worst relative deviation 0.03602 %, worst temperature deviation 0.00001 F
Chiller: worst relative deviation 0.00680 %, worst temperature deviation 0.00001 F
200-coil system: ~30 ms
```

Re-check independently against PLAN section 5 (Appendix A script, or by
hand): AC5 C1 2994.925 lb/hr, C2 2661.556, C3 2494.621, boiler 8151.102 lb/hr
and 16.7734 GPM, return 164.6938 F, load 125,000 BTU/hr. Chiller C1 9981.721,
C2 5987.828, chiller 15969.549 lb/hr and 31.8917 GPM, return 55.2500 F, load
180,000. The tests hard-code these numbers; the tester should compare them to
PLAN section 5, not to the test file.

AC6 value (print with
`cargo test -p fluid-engine --test mixing -- --nocapture --test-threads=1`):
`AC6: engine 150.012400 F, hand balance 150.012400 F`. PLAN oracle is
150.0115 F; tolerance 0.01 F; the difference is IF97 vs IAPWS-95.

## Test cases

| # | What | Input | Expected | AC |
|---|---|---|---|---|
| 1 | `acceptance::ac5_parallel_coils_match_the_iapws95_oracle` | `schema/examples/valid/ac5-parallel-coils.json` | status ok, no warnings; every flow/GPM/load within 0.5 % (actual 0.036 %), temperatures within 0.05 F, header pipes P1/P8 carry the totals | 1 |
| 2 | `acceptance::chiller_parallel_matches_the_iapws95_oracle` | `chiller-parallel.json` | same, actual 0.0068 % | 2 |
| 3 | `acceptance::every_valid_fixture_calculates_and_conserves` | all six valid fixtures | ok; junction balance < 1e-9; sources = coils < 1e-6; governing coil outlet = T_in -/+ dT within 1e-6 F; result validates against the result schema | 4, 7 |
| 4 | `acceptance::series_fixture_reports_the_adjusted_dt` | `series-coils.json` | C1 outlet 160 F, C2 flow = C1 flow, only warnings are `series_dt_adjusted` on C2 with related C1 | 5 |
| 5 | `acceptance::invalid_value_fixtures_give_invalid_status_and_empty_results` | every `invalid/` fixture | status invalid, `results` empty, errors non-empty, result schema valid | 6, 7 |
| 6 | `acceptance::status_is_ok_iff_no_errors_for_every_fixture` | valid + invalid fixtures | `ok` iff no errors; invalid implies empty results | 6 |
| 7 | `acceptance::two_hundred_coils_in_parallel_compute_in_under_a_second` | generated 200-coil system | ok, < 1 s in a debug build (about 30 ms), conservation holds | 8 |
| 8 | `mixing::ac6_two_inlets_1000_at_180_and_3000_at_140_mix_to_150_0115` | two boiler branches each followed by a coil, converging at J1, split back at J2 | J1 temp 150.0115 +/- 0.01 (engine 150.0124), equals hand balance within 1e-6, more than 0.005 F above the plain average 150.0 | 3 |
| 9 | `mixing::three_inlet_mix_matches_a_hand_energy_balance` | three branches | J1 temp equals hand balance (computed in the test from `water::enthalpy_btu_lb`) within 1e-6 F | 3 |
| 10 | `mixing::mixed_scale_flows_keep_the_thermal_matrix_well_conditioned` | branch flows 5 lb/hr and 5e6 lb/hr (and a three-branch variant) | matches hand balance within 1e-6 F, no `internal_error` (PR #10 note) | 3 |
| 11 | `mixing::a_pass_through_junction_leaves_the_temperature_unchanged` | B1 - J1 - C1 - J2 - B1 | J1 180 F, J2 160 F | 3 |
| 12 | `topology::series_coils_are_solved_with_consistent_flows` | B1, C1 (60000/20), C2 (30000/10) in series | ok, C2 flow = C1 flow, one `series_dt_adjusted` on C2 whose message contains "actual dT" | 5 |
| 13 | `topology::series_coils_needing_different_flows_conflict` | C2 needs half the flow | invalid, one `flow_conflict` on C2, related C1 | 5, 6 |
| 14 | `topology::two_boilers_in_series_each_add_their_share` | B1 170, B2 180, coil | coil inlet 180 (second source resets), P3 170, no warnings, loads sum to 60000 | 5 |
| 15 | `topology::two_boilers_in_series_with_a_colder_second_one_reverse_its_load` | B1 180 then B2 160 | ok, one `source_load_reversed` on B2, B2 load < 0 | 5 |
| 16 | `topology::boiler_and_chiller_in_one_loop_are_solved` | `boiler-chiller-series.json` | ok, both loads > 0, no warnings, energy balance | 5 |
| 17 | `topology::heating_coil_on_a_chiller_warns_mode_conflict_and_reversed_load` | chiller 44 F, heating coil dT 10 | ok; warnings exactly `mode_conflict` (C1) and `source_load_reversed` (CH1) | 5 |
| 18 | `topology::cooling_coil_on_a_boiler_warns_mode_conflict` | boiler 100 F, cooling coil | ok; `mode_conflict` on C1 and `source_load_reversed` on B1 | 5 |
| 19 | `topology::two_independent_loops_are_solved_independently` | `two-loops.json` | ok; loop 1 numbers identical to the same loop solved alone | 5 |
| 20 | `topology::injection_recirculation_loop_is_solved_and_balanced` | B1 180 F, C1 100000/20 main, C2 20000/10 recirculating into J1 | ok; B1 flow = C1 flow - C2 flow; C1 inlet below 179 F; J1 energy balance < 1e-9; source load 120000 | 5 |
| 21 | `topology::forced_single_iteration_on_a_recirculation_case_is_not_converged` | same loop via `solve::calculate_with_max_iter(&desc, 0 or 1)` | invalid, empty results, exactly one system-level `not_converged`; with 50 iterations the result equals `calculate` | 6 |
| 22 | `topology::one_iteration_is_enough_when_the_seed_is_exact` | AC5 fixture, max_iter 1 | ok (seed = supply temperature already converged) | 6 |
| 23 | `topology::heating_coil_on_a_40_f_supply_with_dt_20_is_out_of_range` | boiler 40 F, heating dT 20 | invalid, one `temperature_out_of_range` on C1 | 6 |
| 24 | `topology::cooling_coil_pushing_past_250_f_is_out_of_range` | chiller 240 F, cooling dT 20 | invalid, `temperature_out_of_range` on C1 | 6 |
| 25 | `topology::temperatures_exactly_at_32_and_250_f_are_accepted` | boiler 250 F heating; chiller 32 F cooling | both ok, outlet exactly 250 / 32 | 6 |
| 26 | `topology::flow_errors_surface_as_invalid_with_empty_results` | two parallel boilers on a header | invalid, `flow_undetermined` present, no warnings | 6 |
| 27 | `topology::validation_errors_surface_as_invalid_with_empty_results` | coil with dT 0, no pipes | invalid with errors | 6 |

Every test that calls `calculate` also validates the output against
`schema/calculation-result.v1.schema.json` (AC7) and checks the invariants
`status == ok` iff `errors` is empty, and empty `results` when invalid.

## Edge cases and failure paths worth trying by hand

- Add a test of your own with a `max_iter` of 2 or 3 on the injection loop to
  see how many iterations the default case really needs (it is a handful).
- A source at exactly 32 F or 250 F must be accepted (test 25); one degree
  outside is a validation error, not a solver error.
- `calculate` must never panic: run the `invalid/` fixtures through
  `calculate_json` (test 5).
- Solver code uses only `water::{enthalpy_btu_lb, cp_btu_lb_f,
  density_lb_ft3, temperature_from_enthalpy_f}`: `grep -n "region1_si(" engine/src/thermal.rs engine/src/solve.rs`
  returns nothing (the only mention is a doc comment in `solve.rs`).
- The thermal matrix rows are normalised: `grep -n "total" engine/src/thermal.rs`
  shows the division by the sum of inlet flows.

## Outside the card's file list

- `engine/tests/contract.rs`: two T2 tests asserted the old stub
  (`internal_error` "not implemented"). They fail as soon as `calculate` is
  real, so they were updated (renamed to `calculate_solves_a_parsed_valid_system`
  and `end_of_input_accepts_a_complete_document_and_trailing_whitespace`
  asserts `status: ok`). Same test count as before.
- `docs/SCHEMA.md`: the stub paragraph under the issue-code table now
  describes the real behaviour.

## Full-suite command

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

Expected: 196 passed, 0 failed (182 before merging main). UI tests are unchanged by T6.
