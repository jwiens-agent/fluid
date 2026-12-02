# T5 Engine flow solver: tester handoff

Branch `wt/t_24c3b262` (the card text says `feat/t5-flow`; the card's worktree branch is the one used). Base: main `0402358`.
Changed code: `engine/src/linalg.rs`, `engine/src/flow.rs`, `engine/tests/flow.rs`. Nothing else in the engine, api or ui.

## Setup

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_24c3b262
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt and clippy print nothing and exit 0. `cargo test --workspace` passes **155 tests, 0 failed**, of which:
- `fluid-engine` lib unit tests (all in `linalg`): **11**
- `engine/tests/flow.rs`: **28**
- `engine/tests/flow_tester.rs`: **2**
- `engine/tests/flow_round1_tester.rs`: **2**
- everything else (T2-T4, water, api): 112, unchanged from main.

Run only the new tests:
```
cargo test -p fluid-engine --lib linalg        # 11 passed
cargo test -p fluid-engine --test flow         # 28 passed
```

## API under test

`fluid_engine::flow::solve_flows(&Graph, &[f64]) -> Result<FlowSolution, Vec<Issue>>`. The slice has one entry per component, by component index; only coil entries are read. A `Graph` comes from `validate(&parse_system(json)?)`. `FlowSolution` has `pipe_flow`, `component_flow`, `junction_flow`, `series_governor`.

## Test cases (all in `engine/tests/flow.rs` unless stated)

Criterion numbers are the T5 acceptance criteria in `docs/PLAN.md` section 11.

| # | Test | Input | Expected | Criterion |
|---|---|---|---|---|
| 1 | `parallel_coils_mains_carry_the_sum` | boiler, mains J1/J2, coils 2994.925, 2661.556, 2494.621 | supply and return mains and boiler = sum; each branch = own flow; every junction balanced to < 1e-12 relative | 1 |
| 2 | `parallel_coils_balance_residual_is_tiny_for_awkward_flows` | flows 0.3, 1/3, 12345.678901234, 0.0077 | balance residual < 1e-12 | 1 |
| 3 | `ac5_fixture_flows_sum_at_the_boiler` | `schema/examples/valid/ac5-parallel-coils.json` with the section 5 flows | boiler 8151.102 | 1 |
| 4 | `two_hundred_parallel_coils_are_fast_and_balanced` | 200 parallel coils | < 1 s, balanced | 1 (perf target 4.7) |
| 5 | `pass_through_junction_is_part_of_its_stream` | a one-in one-out junction in the supply | all pipes 500 | 1 |
| 6 | `series_coils_with_equal_flows` | C1 1000, C2 1000 in series | all pipes 1000; C2's governor is C1 | 2 |
| 7 | `series_coils_within_tolerance_are_solved_at_the_upstream_flow` | 1000 then 1004 (0.4%) | all pipes and C2 at 1000 | 2 |
| 8 | `series_tolerance_is_relative_to_the_upstream_coil_in_flow_direction` | upstream 1004, downstream 1000 | stream at 1004 | 2 |
| 9 | `series_coils_beyond_tolerance_conflict_on_the_downstream_coil` | 1000 then 1010 | exactly one `flow_conflict`, `object_id` C2, `related_ids` [C1] | 2 |
| 10 | `series_conflict_direction_follows_the_pipes_not_the_document_order` | ring drawn C2 first | conflict is on C1, related C2 | 2 |
| 11 | `three_series_coils_each_checked_against_the_first` | 1000, 1004, 996 ok; 1000, 1004, 1020 | first solves at 1000; second: conflict on C3 only | 2 |
| 12 | `series_coils_inside_a_parallel_branch` | C1, C2 in series (800, 802) parallel to C3 200 | middle pipe 800, supply 1000 | 2 |
| 13 | `two_boilers_in_parallel_on_a_common_header_are_undetermined` | B1, B2 on header, one coil | `flow_undetermined` on S1, S2, R1, R2 only; related [J1, J2] | 3 |
| 14 | `bypass_across_a_coil_header_is_undetermined` | J1 to J2 pipe `BYP` beside a coil | `flow_undetermined` includes `BYP`, related [J1, J2] | 3 |
| 15 | `a_pass_through_bend_in_the_return_is_not_a_problem` | bend junction in the return | solves | 3 (negative) |
| 16 | `pipe_drawn_against_the_flow_is_reverse_flow` | injection loop, CA 1000, CB 1500 | `reverse_flow` on P1 and P4 only, message mentions -500 | 4 |
| 17 | `dead_branch_is_zero_flow` | CA 1000, CB 1000 | `zero_flow` on P1 and P4 only | 4 |
| 18 | `zero_flow_uses_the_scaled_threshold` | flows 1e6 and 1e6(1-1e-13) vs 1e6(1-1e-6) | first `zero_flow`, second solves | 4, 4.7 |
| 19 | `injection_loop_source_flow_is_the_coil_flow_difference` | CA 1000, CB 400 | boiler and P1/P4 = 600, P2/P3 = 1000, P5/P6 = 400 | 5 |
| 20 | `junction_mass_balance_that_coil_flows_make_impossible_is_a_conflict` | A 1000, B 500, C 1500 solves; C 1600 | `flow_conflict` on J1 and J2, related [A, B, C] | 5 (conflict mapping) |
| 21 | `two_independent_loops_are_solved_independently` | two loops, then change loop 2 | each loop's flows are its own; loop 1 unchanged by loop 2 | 6 |
| 22 | `a_fault_in_one_loop_does_not_hide_in_the_other` | bypass in loop 1 only | undetermined includes `BYP`; none on loop 2 pipes | 6 |
| 23 | `bad_coil_flows_are_internal_errors_not_panics` | flow 0, -5, NaN, inf; wrong-length list | `internal_error` on the coil (system level for the length) | robustness |
| 24 | `source_entries_in_the_flow_list_are_ignored` | NaN in the boiler's slot | solves | robustness |
| 25 | `a_closed_ring_with_no_coil_is_undetermined` | boiler and one bend junction in a ring, no coil | `flow_undetermined` on both pipes, nothing else | 3 |
| 26 | `every_fixture_system_has_a_flow_solution_when_coils_agree` | every `valid/*.json`, all flows 1000 | no panic; solved and balanced, or only flow-class issues | robustness |

Criterion 7 (`linalg` unit tests, in `engine/src/linalg.rs`, run with `cargo test -p fluid-engine --lib linalg`):

| Test | Expected |
|---|---|
| `full_rank_solve` | 3x3 system gives (5, 3, -2), rank 3 |
| `partial_pivoting_handles_zero_leading_entry` / `..._is_stable_for_tiny_leading_entry` | correct answers with a zero or 1e-12 leading entry |
| `rank_deficiency_marks_undetermined_columns` | rank 1, columns 0, 1, 2 undetermined |
| `determined_column_survives_next_to_a_free_one` | column 0 = 3 determined, column 1 undetermined |
| `redundant_but_consistent_row_is_not_an_error` | rank 1, no inconsistency |
| `inconsistent_row_reports_provenance` | one inconsistency, provenance rows [0, 2] (row 1 not included), residual magnitude 1 |
| `inconsistent_with_no_columns` / `empty_system` / `more_rows_than_columns_consistent` / `solve_unique_rejects_singular_and_misshapen` | edge shapes behave as named |

## Edge cases and failure paths to try by hand

- Two flow errors in different places return together (collected, not fail-fast): e.g. series conflict plus an unrelated loop's balance problem. Series conflicts and balance errors are reported together; sign errors (`reverse_flow`, `zero_flow`) are only reported when there are no earlier errors, because their values would be meaningless otherwise.
- `flow_conflict` for a junction mismatch reports each junction in the failing row's provenance (J1 and J2 in case 20).
- Nothing in the diff touches `graph.rs`, `validate.rs`, `api/**` or `ui/**`: `git diff --stat main...HEAD` should list only `engine/src/flow.rs`, `engine/src/linalg.rs`, `engine/tests/flow.rs` and `docs/tasks/t_24c3b262/*`.

## Review round 1 additions (2 tests, in `engine/tests/flow.rs`)

| # | Test | Input | Expected |
| --- | --- | --- | --- |
| 26 | `small_loop_conflict_is_not_hidden_by_a_large_unrelated_loop` | J1/J2 fixture, A=1000, B=500, C=1500.0005, with and without a 1,000,000 lb/hr ring | `flow_conflict` on exactly J1 and J2, related A, B, C, both ways; C=1500 with the ring is Ok and balanced |
| 27 | `closed_ring_entry_does_not_depend_on_pipe_order` | ring B1, C1, B2, C2 with C1=1000, C2=1004, pipes in two orders | all pipes 1000; C2 governed by C1 in both orders |

`bad_coil_flows_are_internal_errors_not_panics` now expects `object_id == None` and the message to contain `C2`. Run `cargo fmt --all --check` before pushing any added test.
