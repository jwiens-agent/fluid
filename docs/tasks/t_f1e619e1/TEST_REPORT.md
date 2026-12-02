# P2-T3 Test report (tester)

Head tested: developer commit 39a1a54 plus tester files only. Toolchain: the sandbox's own cargo 1.100.1 (the `.rt` path from the card does not exist in the tester sandbox; no installer was run).

## Commands
```
cargo fmt --check                                  # clean
cargo clippy --workspace --all-targets -- -D warnings   # clean
cargo test --workspace --no-fail-fast              # 281 passed, 0 failed
cargo test -p fluid-api --test direction_live_binary_tester   # 12 passed
```
Full suite: developer head 269 passed, 0 failed (matches TEST_HANDOFF). With my file: **281 passed, 0 failed** (269 + 12 new). Developer docs still say 269; that is the developer count, 281 is the final count.

## Cases (all PASS) - api/tests/direction_live_binary_tester.rs (real fluid-api binary over HTTP)
| Case | Result |
|---|---|
| ac5_with_any_subset_of_pipes_swapped_gives_the_v1_numbers: all 256 swap subsets of AC5, B1 8151.102 within 0.5%, C1/C2/C3 flows, B1 inlet, v1 file gives identical results, no warnings, directions flip exactly where swapped | pass |
| every_pipe_of_every_valid_fixture_has_a_direction_and_junctions_balance: 8 v2 valid fixtures, direction always a_to_b/b_to_a, junction mass balance | pass |
| ac6_mixing_temperature_holds_when_drawn_backwards: J1 temp equals flow-weighted mix, several swap masks identical, chiller-parallel ok | pass |
| two_independent_sources_each_loop_solves_whatever_way_it_is_drawn: two boilers, 16 drawings | pass |
| series_coils_chain_temperatures_and_directions_for_every_drawing: 3 series coils, 16 drawings, chained temps, same flow all along | pass |
| cross_connection_direction_follows_the_flows_and_any_drawing_agrees: X a_to_b and b_to_a cases, X = abs(C3-C2), junction balance, 4 drawings each | pass |
| balanced_cross_connection_reports_zero_flow_on_x_only: zero_flow on X only | pass |
| engine_invalid_fixtures_report_the_documented_codes: six fixtures, exact code/object sets as in TEST_HANDOFF TC3 | pass |
| errors_do_not_depend_on_how_the_pipes_are_drawn: dead-end, no-source, two-out-ports with swapped pipes | pass |
| boiler_out_to_coil_out_through_a_junction_flags_both_pipes | pass |
| a_dead_end_stub_on_a_working_loop_is_a_junction_dead_end | pass |
| reversed_source_stream_is_reverse_flow_not_a_crash (only checks documented shape, weak) | pass |

Developer-side cases TC1-TC11 pass as part of the 269 (orient.rs 26, direction.rs 18, contract.rs 49).

## Criteria coverage
AC5 backwards, AC6 mixing, open end / direction conflict / junction dead end errors, every pipe has a direction, unusual topologies: all covered. Not covered by any test (stated by developer): the stage-4 `not_converged` outcome. UI not touched.

## Handoff notes
- `.rt` toolchain path does not exist in the tester sandbox; sandbox cargo was used.
- Test mistakes I made first (not product bugs): `zero_flow` is an error (status invalid), not a warning; series coils need matching m = load/dT.
- A live `open-end` fixture cannot be drawn-swapped (null end becomes schema_violation); excluded from the swap-invariance error test.
- The result of my reverse-flow test is weak by design; the developer's direction.rs covers exact reverse_flow codes.

## CI
See below / verdict.
