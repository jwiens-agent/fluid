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

## Round 1 re-verification (head 35d86fb)
Limitation: the tester sandbox has no Rust toolchain, and the only install route tried (the rustup installer script) was blocked by the owner's command deny rule, so nothing was run locally. Evidence is the CI logs of the exact head 35d86fb (run 46974468721 `ci`, run 46974469142 `portability`), which run `cargo test --workspace` on the pinned toolchain.

| Case | Result |
|---|---|
| Reproduction (v1 AC5 + ` {}` and v2 AC5 + ` {}`): 422 `schema_violation`, message has "at `.`", no "unknown field" / `from` | pass: `trailing_input_after_a_valid_document_is_a_root_path_422_for_both_versions ... ok` in `ci`, windows and macOS logs (real router) |
| Engine trailing-text and syntax-error cases via public `parse_system`, v1 and v2 | pass: `contract` 48 passed |
| All earlier v1/v2 cases (live-binary tester tests 2 + 8, acceptance, validation, flow, etc.) | pass: every binary reports 0 failed; api `http` 13 (was 12) |
| Test count | 224 per handoff matches the per-binary sums in the CI log |
| Code read of the fix | `probe_version` uses `Deserializer::from_str` + `Probe::deserialize` with no end check; trailing input is reported by `parse_doc` at `.` |

CI on 35d86fb: `ci` pass, `portability (windows)` pass, `portability (macos)` pass (ignored by owner decision anyway).
Uncovered: browser check (case 15) remains unverified, as before. Local fmt/clippy not re-run by the tester (the `ci` job runs them).
