# Tester handoff: V2.1.1-T4 Schema v4 and the engine accepts it (t_cf738808)

Branch `wt/t_cf738808`. Rust only; no UI change (`ui/` is untouched).

## Setup
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_cf738808
git checkout wt/t_cf738808
export CARGO_TARGET_DIR=/root/cargo-target
mkdir -p ~/scratch/t_cf738808 && export TMPDIR=~/scratch/t_cf738808
```

## Full suite
```
cargo fmt --check && cargo clippy -q --all-targets && cargo test -q --no-fail-fast
```
Expected: no failure; `cargo test -q --no-fail-fast 2>&1 | grep "test result" | awk '{s+=$4;f+=$6} END{print s" passed "f" failed"}'` prints `664 passed 0 failed`.
`git diff main --stat -- engine/tests/golden` must print nothing (no golden changed).

## Test cases (all in `engine/tests/contract_v4.rs` unless noted)
Run one: `cargo test -q -p fluid-engine --test contract_v4 <name>`.

| # | What | Input | Expected | Criterion |
|---|---|---|---|---|
| 1 | `the_v4_schemas_are_valid_closed_and_say_version_4`, `every_valid_and_engine_invalid_v4_fixture_passes_the_schema_and_parses`, `every_v4_result_fixture_passes_the_v4_result_schema_and_the_rust_types`, `v4_results_are_what_the_engine_returns_for_the_v4_valid_fixtures` | `schema/examples/v4/**` | every valid/engine-invalid fixture passes the v4 schema and parses; every `invalid/` fixture fails it; every result passes `calculation-result.v4` | 1 |
| 2 | `every_v3_fixture_converted_to_v4_gives_the_v3_bytes_but_the_version`, `v4_fixtures_are_the_conversion_of_every_v3_fixture` | each v3 valid/engine-invalid fixture, converted by the test helper (70.1.2) | engine output equals v3 output with only `"version": 3` → `4`; each v3 result file equals its v4 copy with only that change | 2 |
| 3 | `a_coil_without_position_or_airside_parses_and_calculates`, `unplaced_in_airside_gives_coil_no_air_flow`, `unplaced_in_water_gives_the_water_side_errors_of_a_coil_without_pipes`, `a_direct_load_coil_with_airside_is_a_schema_violation_in_schema_and_engine` | `v4/valid/coil-without-position.json`, `v4/engine-invalid/air-coil-unplaced-airside.json`, `coil-unplaced-water.json`, `v4/invalid/direct-load-with-airside.json` | ok; `coil_no_air_flow` only; two `port_unconnected` errors on C1 (same bytes as v3 doc with no coil pipes); one `schema_violation` mentioning `airside` | 3 |
| 4 | `any_mode_field_is_a_schema_violation_naming_it` | `v4/invalid/{direct-load,air-side,room}-with-mode.json` | one `schema_violation`, message contains `` `mode` ``, version 4 envelope | 4 |
| 5 | `direct_load_zero_is_refused_by_the_schema_and_by_the_engine`, `a_calculated_room_with_load_zero_is_schema_valid_and_refused_by_the_engine` | `v4/invalid/direct-load-load-zero.json`, `v4/engine-invalid/room-load-zero.json` | `invalid_parameter` on C1 / R1, field `parameters.load_btu_hr`; the first fails the schema, the second passes it | 5 |
| 6 | `version_5_is_unsupported_with_the_new_text` | `v4/valid/rc-s.json` with `version: 5` | one `unsupported_version`, text exactly "This engine understands system description versions 1, 2, 3 and 4, but the document says version 5. Set `version` to 4." | 6 |
| 7 | `api/tests/contract_v4_http.rs` (4 tests) | POST `v4/valid/ac5-two-rooms.json` | HTTP 200, `version` 4, `status` ok, body equals the engine's answer; a v4 domain error is 200; a `mode` doc is 422 with `version` 4; health `schema_version` 4 | 7 |
| 8 | `engine/tests/id_pattern.rs::id_pattern_equals_every_schema` | the two v4 schemas | `$defs.id.pattern` equals the engine pattern | 8 |
| 9 | `a_pipe_from_a_component_to_itself_is_pinned_as_invalid_pipe` | `v4/engine-invalid/self-connected-pipe.json` | status invalid, one `invalid_pipe` on `PSELF`, message "Pipe PSELF: both of its ends are on `B1`. Connect the pipe to two different objects." No behaviour change was made | owner request |
| 10 | `ac5_two_rooms_calculates_with_an_air_side_coil_serving_both_rooms` | `v4/valid/ac5-two-rooms.json` | status ok, results for R1, R2, C1, C2, C3, CH1 | Q-V2.1.1-3 |

## Edits to older tests (version 4 is now a real version)
Tests that used `version: 4` as "an unknown version" now use `5` (`contract.rs`, `contract_v3.rs`, `contract_v3_tester.rs`, `id_pattern.rs`, `orient.rs`, `validation.rs`, `api/tests/http.rs`, `id_pattern_matrix.rs`, `v2_live_binary_tester.rs`), and the expected message text and health `schema_version` (now 4) follow. `golden.rs` now also skips the `v4/` tree like `v3/`. No golden file and no v1/v2/v3 fixture changed.

## Edge cases / failure paths
- `version: 3` document with no `mode`: `schema_violation` in a `version: 3` envelope (`version-3-with-v4-shape.json`).
- `version: 5` with a v4 shape: `unsupported_version` in a `version: 4` envelope; with v3 shape in `version: 3`; with a v2 shape in `version: 2`.
- Explicit `null` for `position` or `airside` is a `schema_violation` (same as other optional fields).
- Live check: `cargo run -q -p fluid-api &` then `curl -s -X POST localhost:<port>/api/v1/calculate --data-binary @schema/examples/v4/valid/rc-s.json | head -c 120` should show `"version": 4`; stop the server afterwards (see README for the port).
