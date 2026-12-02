# TEST_REPORT: T4 Engine validation and graph (PR #7), round 1

Developer head tested: 89e6242. Tester adds `engine/tests/validation_gating_tester.rs` (7 cases).
Toolchain: pinned Rust 1.100.1, all commands run locally.

## Commands
- `cargo fmt --all --check` -> clean
- `cargo clippy --workspace --all-targets -- -D warnings` -> clean (only the pre-existing cargo "unused dependency" manifest note)
- `cargo test --workspace` -> **112 passed, 0 failed** (api 2, engine contract 32, round1 3, round2 1, validation 39, validation_gating_tester 7, validation_tester 12, water 10, water_tester 6)
- `cargo test -p fluid-engine --test validation_gating_tester` -> 7 passed

## Round-1 gating checks (new, all PASS; built from JSON via parse_system + validate)
| Case | Checks |
|---|---|
| g_repro_exact_issue_set | repro (B1 supply 300, C1 dT 0, isolated C9/J9 loop): exactly 6 issues, 2 invalid_parameter (B1, C1) + no_source on C9, J9, P8, P9 |
| g_parameter_errors_come_before_no_source | stage-1 issues precede no_source |
| g_missing_pipe_still_suppresses_no_source | missing pipe: port_unconnected, no no_source |
| g_topology_error_plus_parameter_error_suppresses_no_source | topology + invalid_parameter: both of B1/C1 invalid_parameter reported, no no_source |
| g_version_and_parameter_errors_do_not_hide_no_source | version 2 + params + orphan loop: 1 + 2 + 4 = 7 issues |
| g_version_error_with_topology_error_suppresses_no_source | version error does not lift the topology gate |
| g_clean_with_no_issues_still_ok_only_when_fed | orphan loop alone: 4 no_source only; no Ok |

Earlier tester cases (validation_tester.rs, 12) and all 39 developer tests in validation.rs still pass.

## Acceptance criteria
AC1-AC5 each covered by developer and tester tests; the architect's 3 required changes are each verified (gating in validate.rs, regression and missing-pipe tests, docs). None uncovered.

## Handoff notes
Handoff followable and accurate. Counts in docs updated to 112 (tester-added tests in this push).

## CI
Updated after the push; see PR #7 checks for the final head.
