# TEST_REPORT: P2-T2 Engine accepts v2 (card t_e5aa2506)

Tested head: dev commit 88a6603 plus the tester commit (tests, report, count updates). Pinned toolchain rustc 1.100.1.

## Commands
- `cargo fmt --all --check` : clean
- `cargo clippy --workspace --all-targets -- -D warnings` : clean
- `cargo test --workspace` : **223 passed, 0 failed** (dev's 215 plus 8 new tester tests)
- New file: `api/tests/v2_live_binary_tester.rs`. It spawns the real `fluid-api` binary (FLUID_ADDR on a free port) and sends raw HTTP over a TCP socket, so it exercises the real binary rather than the in-process router.

## Cases (handoff numbers)
| # | Case | Result |
|---|---|---|
| 1 | Health `schema_version` 2, engine 0.1.0 | pass (`health_reports_schema_version_2`) |
| 2 | v1 ac5 request: 200, version 2, ok, B1 within 0.5% of 8151.102, all pipes a_to_b | pass (`v1_and_v2_ac5_give_same_numbers_with_result_version_2`) |
| 3 | v2 ac5-parallel-coils: same | pass (same test, results equal to v1) |
| 4 | v2 ac5-bent: same numbers | pass (same test) |
| 5 | open-end: one `pipe_open_end`, P2, field b, exact message, results {} | pass (`open_end_gives_single_pipe_open_end_error`) |
| 6 | other 5 engine-invalid fixtures: 200, invalid, results {}, at least 1 error | pass (`other_engine_invalid_fixtures_...`, iterates the whole directory) |
| 7 | 6 structural failures: 422, one schema_violation, object_id null, path in backticks (`pipes[1].b`, `components[0]`) | pass (`structural_v2_failures_...`) |
| 8 | route-one-point, bad-color: 200 | pass (`ui_only_defects_do_not_fail_the_engine`) |
| 9 | version 3: invalid, `unsupported_version`, "versions 1 and 2" | pass (`version_dispatch_...`) |
| 10 | v1 doc relabelled v2: 422 schema_violation | pass (same test) |
| 11 | ac5-backwards: invalid, `invalid_port` | pass (`every_v1_and_valid_v2_fixture_...`) |
| 12 | every v1 fixture ok, every other v2 valid fixture ok | pass (same test; also dev's unit test) |
| 13 | result schema validation | pass (dev's unit test, in the full suite) |
| 14 | 26 issue codes | pass (dev's `contract` tests, in the full suite) |
| 15 | release/v1 UI in a browser against this API | NOT RUN. No browser UI in this sandbox; source reading only, as the dev said. Flagged as unverified |

All P2-T2 criteria referenced in the handoff (AC1 to AC6) are covered by at least one test. No uncovered criteria, except the browser check in case 15.

## Handoff notes
- Results are keyed by object id (`results.B1`, `results.P1`, each with `kind`), not a `pipes` list. Worked out from the fixture; harmless.
- Counts updated by the tester in the same push: 215 -> 223 in TEST_HANDOFF.md and OWNER_GUIDE.md. The PR body is the developer's to keep consistent; I did not edit it.

## CI
No CI run exists on the PR (GitHub Actions outage); see the verdict on the card.
