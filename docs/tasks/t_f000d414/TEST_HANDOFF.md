# T4 test handoff: engine validation and graph

Card: t_f000d414. Branch: `wt/t_f000d414`. Files changed: `engine/src/validate.rs`,
`engine/src/graph.rs`, `engine/tests/validation.rs` (new), plus these docs.
No dependency changes. UI untouched.

## Setup

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_f000d414
git checkout wt/t_f000d414
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt and clippy silent (the `unused dependency fluid-engine` note on
`api/Cargo.toml` is a pre-existing cargo warning, not clippy); tests all pass.

**Full suite: 112 tests pass, 0 fail** (api 2, engine contract 32, round1 3,
round2 1, validation 39, water 10, water_tester 6, validation_tester 12 and validation_gating_tester 7 [tester-added]). T4 itself adds the 39 in
`engine/tests/validation.rs`.

Run only T4: `cargo test -p fluid-engine --test validation` -> `39 passed`.

## Public API under test

`fluid_engine::validate::validate(&SystemDescription) -> Result<Graph, Vec<Issue>>`
and `fluid_engine::graph::Graph` (`components`, `junctions`, `pipes`,
`component.in_pipe/out_pipe/upstream_sources`, `junction.inlets/outlets`,
lookup by id).

## Test cases

Each row is a test in `engine/tests/validation.rs`; run `cargo test -p fluid-engine --test validation <name>`.

| Test | Input | Expected | Criterion |
|---|---|---|---|
| `unsupported_version` | valid loop with version 2, -1, 0 | exactly one `unsupported_version`, `object_id` null, `field` null, message contains the version | AC1 |
| `empty_system` | no components, nodes, pipes | exactly one `empty_system`, system-level | AC1 |
| `duplicate_id_between_components`, `duplicate_id_across_kinds` | two `C1` components; a junction named `B1`, a pipe named `C1` | one `duplicate_id` per later object, `object_id` = the id, `field` = `id`; message names both objects | AC1 |
| `invalid_parameter_each_field`, `_non_finite`, `supply_temperature_bounds_are_inclusive` | supply 300 / 31.9, load -5 / 0, dT 0 / -3, NaN/inf | one issue per bad field, `field` = `parameters.supply_temp_f` / `load_btu_hr` / `dt_f`; 32 and 250 accepted; 31.999 and 250.001 rejected | AC1 |
| `unknown_reference_from_and_to`, `_to_a_pipe_id` | pipe ends naming `NOPE`, `GONE`, or a pipe id | `unknown_reference` on the pipe, `field` = `from` or `to` | AC1 |
| `invalid_port_all_variants` | from `in` port, to `out` port, component end without port, junction end with port | four `invalid_port` on P1..P4, fields `from`,`to`,`from`,`from` | AC1 |
| `invalid_pipe_same_object_both_ends` | junction to itself, component out to own in | `invalid_pipe` on the pipe, `related_ids` = the object | AC1 |
| `port_unconnected_in_and_out` | boiler out piped, nothing else | `port_unconnected` on B1 `ports.in` and C1 `ports.out` | AC1 |
| `port_multiple_pipes_lists_the_pipes` | boiler out and in each with two pipes | `port_multiple_pipes` on B1, `ports.in` related `[P3,P4]`, `ports.out` related `[P1,P2]` | AC1 |
| `node_no_inlet_and_no_outlet`, `isolated_junction_...` | junction with only outlet / only inlet / nothing | `node_no_inlet` and `node_no_outlet` on the junction, `field` null | AC1 |
| `no_source_*` (4 tests) | coils in a closed loop; unfed second loop; no sources at all | `no_source` on every unreached component, junction and pipe, nothing on the fed loop | AC1 |
| `three_unrelated_errors_are_all_returned` | B1 supply 300, C2 dT 0, pipe to unknown id | all three issues returned | AC2 |
| `version_error_does_not_hide_other_errors` | version 2 and empty | both `unsupported_version` and `empty_system` | AC2 |
| `every_valid_fixture_validates_with_no_issues` | all 6 files in `schema/examples/valid/` | `Ok(graph)` for each, with matching counts | AC3 |
| `value_invalid_fixtures_are_rejected_with_the_expected_code` | the 6 value-invalid fixtures | expected code and `field` per fixture | AC3 |
| `coil_fed_only_by_a_chiller_...` | chiller loop | C1 upstream = `[CH1]` | AC4 |
| `coil_downstream_of_boiler_and_chiller_in_series_lists_both` | fixture `boiler-chiller-series.json`, plus a variant with junctions | C1 upstream lists both B1 and CH1 | AC4 |
| `ac5_parallel_...`, `series_coils_...`, `two_independent_loops_...`, `parallel_sources_with_own_coils_do_not_list_each_other`, `coil_in_series_after_another_coil_...` | fixtures and extra topologies | upstream lists as described in the test comments (no cross-contamination through return headers) | AC4 |
| `every_message_names_the_object_and_says_how_to_fix_it`, `node_and_no_source_messages_...` | invalid documents of several kinds | every message contains the object id, ends with a full stop, and contains an instruction ("Set", "Connect", "Remove", ...) | AC5 |
| `graph_gives_indexed_access_to_connections`, `graph_keeps_validated_parameters` | AC5 fixture | id lookups; each component's in/out pipe points back at it; junction inlets/outlets consistent; every pipe end accounted for once | build |
| `parameter_errors_do_not_hide_no_source` | single loop + isolated C9/J9 loop (P8, P9); B1 supply 300, C1 dT 0 | exactly 2 `invalid_parameter` (B1 `parameters.supply_temp_f`, C1 `parameters.dt_f`) then `no_source` on C9, J9, P8, P9; 6 issues total | AC2 |
| `version_error_does_not_hide_no_source` | version 2 plus an unfed C9/J9 loop | 1 `unsupported_version` and 4 `no_source` | AC2 |
| `reachability_waits_for_the_document_checks`, `a_bad_pipe_does_not_cascade_...`, `validate_is_deterministic` | see test | see edge cases below | design |

## Edge cases and design points to check by hand (optional)

- `no_source` runs unless the document checks found a topology issue
  (`empty_system`, `duplicate_id`, `unknown_reference`, `invalid_port`,
  `invalid_pipe`, `port_unconnected`, `port_multiple_pipes`, `node_no_inlet`,
  `node_no_outlet`). A missing pipe therefore reports its port problem first
  and the `no_source` cascade only after it is fixed (test:
  `reachability_waits_for_the_document_checks`). `invalid_parameter` and
  `unsupported_version` do not suppress it (test:
  `parameter_errors_do_not_hide_no_source`).
- A pipe end that fails its checks is not counted against the component it
  touches, so one bad pipe gives one issue, not a chain.
- `duplicate_id`: one issue per object that reuses an earlier object's id
  (the first owner is not flagged). Later references to that id resolve to
  the first owner.
- Upstream-source search passes through a source's `in` port but never through
  a coil on that continuation (documented in `graph.rs`). This is what makes
  criterion 4 hold in both directions: a boiler+chiller series lists both, while
  two parallel loops sharing a return header do not list each other.
- `unsupported_version` and `empty_system` are system-level (`object_id` and `field` null).
- `region1_si` is not used anywhere in T4 code (`grep region1_si engine/src/validate.rs engine/src/graph.rs engine/tests/validation.rs` prints nothing).

## Full suite

`cargo test --workspace` -> 112 passed, 0 failed.
