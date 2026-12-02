# TEST_REPORT: T4 Engine validation and graph (PR #7)

Head tested: 149bba6 plus tester file `engine/tests/validation_tester.rs`.
Toolchain: installed rustup 1.100.1 (pinned) in the sandbox; all commands ran locally.

## Commands
- `cargo fmt --all --check` -> clean
- `cargo clippy --workspace --all-targets -- -D warnings` -> clean (only the pre-existing cargo "unused dependency" manifest note)
- `cargo test --workspace` -> developer head: 93 passed, 0 failed (validation 39)
- `cargo test -p fluid-engine --test validation_tester` -> 12 passed
- Full suite after tester tests: 105 passed, 0 failed

## Tester-added cases (engine/tests/validation_tester.rs, all PASS)
| Case | Criterion |
|---|---|
| t_version_two_reported_with_system_level_fields | AC1 unsupported_version |
| t_duplicate_id_flags_the_later_object | AC1 duplicate_id |
| t_three_unrelated_errors_all_returned (invalid_parameter x2 w/ field, unknown_reference) | AC1, AC2 |
| t_self_pipe_is_invalid_pipe | AC1 invalid_pipe |
| t_second_pipe_on_a_port_is_port_multiple_pipes | AC1 |
| t_missing_return_pipe_is_port_unconnected | AC1 |
| t_dangling_junction_reports_no_inlet_and_no_outlet | AC1 node_no_inlet / node_no_outlet |
| t_loop_of_coils_only_is_no_source | AC1 no_source |
| t_all_valid_fixtures_validate (6 fixtures) | AC3 |
| t_chiller_series_fixture_lists_both_sources_and_chiller_only_lists_one | AC4 |
| t_every_message_is_a_sentence_naming_its_object | AC5 (automated check that each message names its object and ends in a sentence; wording not read by hand) |
| t_baseline_loop_is_valid_and_lists_its_boiler | control |

All 39 developer tests (TEST_HANDOFF.md table) also pass. `invalid_port` is covered by the developer's `invalid_port_all_variants`.

## Acceptance criteria
AC1-AC5 each covered by developer and tester tests. None uncovered.

## Handoff notes
Handoff was accurate and followable. Counts in docs/PR body updated to 105 for tester's added file. Design extension (upstream search passes a source inlet, never a coil) is beyond plan 4.1 wording but is required for AC4 and was disclosed.

## CI
GitHub Actions `ci` run 46802880844 was green on head 7199498 (the head the figures above were taken at). Round 1 changes the gating in `validate.rs` and adds two tests (suite now 105); the green `ci` run for that final head is recorded on PR #7, not here, because a doc cannot name the run of the commit that contains it.
