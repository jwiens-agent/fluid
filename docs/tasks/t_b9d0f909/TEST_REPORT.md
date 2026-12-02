# T7 Engine HTTP API: test report

Base: developer commit a3eb000. Tester added `api/tests/live_binary_tester.rs` (2 tests) and updated counts in TEST_HANDOFF.md / OWNER_GUIDE.md.

## Commands
- `cargo fmt --all --check` : clean
- `cargo clippy --workspace --all-targets -- -D warnings` : clean
- `cargo test --workspace` : **64 passed** (api 11 = 8 http + 1 scaffold + 2 live; engine 53, incl. new `malformed_json_reports_known_path_never_unknown_marker`)
- `python3 /tmp/ac4.py` : ran the real binary for AC4 (below)

## Cases
| Case | Result | AC |
|---|---|---|
| health_returns_json_with_versions (dev) | PASS | 3 |
| valid_fixtures_match_calculate_json, all 6 fixtures (dev) | PASS | 1 |
| malformed_json_is_422_with_path (asserts ``at `.` ``) | PASS | 2 |
| malformed_json_reports_known_path_never_unknown_marker (engine: `{oops` -> `.`, `{"components":[{oops` -> `components[0]`, no `?`) | PASS | 2 |
| unknown_field_is_422_with_json_path (dev) | PASS | 2 |
| empty_and_non_utf8_bodies_are_422 (dev) | PASS | 2 |
| domain_errors_are_200_invalid (dev) | PASS | 2 |
| body_over_1mb_is_413_and_exactly_1mb_is_not (dev) | PASS | 2 |
| content_type_is_not_required_or_checked (dev) | PASS | 2 |
| fluid_addr_overrides_bind_and_serves_health_and_calculate (automated, real binary, TCP; override only) | PASS | 4 |
| invalid_fluid_addr_fails_to_start (tester) | PASS | 4 |

## AC4 live run (manual, real binary; default bind verified manually only. Override and invalid address are automated)
- Default: stdout `fluid-api listening on 127.0.0.1:8080`; GET health -> 200, `application/json`, `{"status":"ok","engine_version":"0.1.0","schema_version":1}`; POST valid fixture -> 200, `status:"invalid"` with one `internal_error` (engine stub), as expected.
- `FLUID_ADDR=127.0.0.1:9000`: logs 9000; health 200 on 9000; 8080 connection refused.

## Criteria coverage
1-4 covered by automated tests (4 also run live). AC5 (no calculation logic in api/) is a reviewer-inspection criterion: api/src/lib.rs only forwards bytes to `calculate_json` and maps status; no uncovered automated criteria.

## Handoff notes
- Handoff was accurate and followable. The dev-dependency `serde_json` addition (outside the "no new dependencies" wording) is flagged by the developer; it is test-only and already in the lockfile, left for the owner to accept.
- Undocumented 400 for unreadable bodies is not in the plan's status table (developer disclosed it).
