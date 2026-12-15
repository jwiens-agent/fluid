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
Expected: no failure; `cargo test -q --no-fail-fast 2>&1 | grep "test result" | awk '{s+=$4;f+=$6} END{print s" passed "f" failed"}'` prints `672 passed 0 failed` (664 in the first round; round 1 adds 2 tests, see below).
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
Tests that used `version: 4` as "an unknown version" now use `5` (`contract.rs`, `contract_v3.rs`, `contract_v3_tester.rs`, `id_pattern.rs`, `orient.rs`, `validation.rs`, `tests/http.rs`, `id_pattern_matrix.rs`, `live_binary_tester.rs`, `v2_live_binary_tester.rs`), and the expected message text and health `schema_version` (now 4) follow. `golden.rs` now also skips the `v4/` tree like `v3/`. No golden file and no v1/v2/v3 fixture changed.

## Edge cases / failure paths
- `version: 3` document with no `mode`: `schema_violation` in a `version: 3` envelope (`version-3-with-v4-shape.json`).
- `version: 5` with a v4 shape: `unsupported_version` in a `version: 4` envelope; with v3 shape in `version: 3`; with a v2 shape in `version: 2`.
- Explicit `null` for `position` or `airside` is a `schema_violation` (same as other optional fields).
- Live check: `cargo run -q -p fluid-api &` then `curl -s -X POST localhost:<port>/api/v1/calculate --data-binary @schema/examples/v4/valid/rc-s.json | head -c 120` should show `"version": 4`; stop the server afterwards (see README for the port).

## Fix round 1 (architect assessment on PR #105, required changes 1–4)
No engine code changed. `git diff b8935f3 -- engine/src api/src` prints nothing.

| # | What | Test / file | Expected | Item |
|---|---|---|---|---|
| F1 | Airside pin: an Air side coil with no `airside` whose ducts still reference it gives the same result as the placed control | `cargo test -q -p fluid-engine --test contract_v4_tester t1b` | 1 passed; status `ok` both, results equal, no `coil_no_air_flow` | 1 |
| F2 | Water pin (existing) | `... --test contract_v4_tester t1_` | 1 passed | 1 |
| F3 | Migration coverage: all 65 v3 fixtures (`valid/` 18, `engine-invalid/` 18, `invalid/` 29) | `cargo test -q -p fluid-engine --test contract_v4 every_v3_fixture_has` | 1 passed: 61 pairs (60 `3 → 4` plus the version-2 control) byte-equal after `version` and the serde ` at line N column M` are masked; 4 listed exceptions each with an exact v4 status, code, field, message | 2 |
| F4 | A fixture with no counterpart and no exception fails | copy any `schema/examples/v3/invalid/*.json` to a new name (e.g. `zzz.json`), run F3, delete the copy | F3 fails: "v3/invalid/zzz.json has no v4 counterpart and is not a listed exception" | 2 |
| F5 | Docs | `docs/SCHEMA.md` 9.1 (`position`, `airside` rows) and 9.2; the `position`/`airside`/coil descriptions in `schema/system-description.v4.schema.json`; the `description` of `schema/calculation-result.v4.schema.json` ("version 4 request") | state the three unplaced-coil points; the masking rule and the four exceptions; no "version 3 request" | 1, 2, 4 |

The four 70.1.1 exceptions: `invalid/air-side-unknown-field` and `invalid/direct-load-with-air-field` (v4 `schema_violation`, expected-field list no longer names `mode`), `invalid/coil-without-airside` (valid in v4), `invalid/room-load-zero` (v4 `invalid_parameter` on `parameters.load_btu_hr`).

### L87 traceability: edited existing tests and the rule that replaced each assertion
| Test file | Old assertion | New assertion | Rule |
|---|---|---|---|
| `api/tests/live_binary_tester.rs` | health `"schema_version":3` | `"schema_version":4` | health reports the current schema version (70.1) |
| `api/tests/http.rs` | health `schema_version` 3; "version 4 is unsupported" bodies | `schema_version` 4; version 5 is the unsupported one | 4 is now supported (70.1.1) |
| `api/tests/id_pattern_matrix.rs` | version 4 body is the unknown version | version 5 | same |
| `api/tests/v2_live_binary_tester.rs` | `schema_version` 3; "versions 1, 2 and 3" text; version 4 as unknown | `schema_version` 4; new text; version 5 | same |
| `engine/tests/contract.rs`, `contract_v3.rs`, `contract_v3_tester.rs`, `id_pattern.rs`, `orient.rs`, `validation.rs` | version 4 as unknown; "versions 1, 2 and 3 ... Set `version` to 3" | version 5; new text below | same |
| `engine/tests/golden.rs`, `id_pattern.rs` | (list of trees / schemas) | also skips `v4/`; also checks the two v4 schemas | new tree and schemas |

**Unsupported-version message (separate from the 70.4.4 Air side exceptions; no golden file holds it):**
- Before: "This engine understands system description versions 1, 2 and 3, but the document says version N. Set `version` to 3."
- After: "This engine understands system description versions 1, 2, 3 and 4, but the document says version N. Set `version` to 4." (N is now 5, 0, 6, 99, ...: version 4 is valid.)

## Fix round 2 (architect's required changes 1-3, PR #105)

Tests and docs only. No engine code changed. Setup: `cd engine`.

| # | What | Command | Expected |
|---|---|---|---|
| R1 | Migration test checks raw result versions: 3 (v3 side) and 4 (v4 side); `bad-version-2.json` is 2 and 2. `mask_location` applies only to `schema_violation` errors | `cargo test -q -p fluid-engine --test contract_v4 every_v3_fixture_has` | 1 passed |
| R2 | Relabelled-fixture mutation: `sed -i 's/"version": 4/"version": 3/' ../schema/examples/v4/invalid/air-side-bad-configuration.json`, rerun R1, then `git checkout -- ../schema/examples/v4/invalid/air-side-bad-configuration.json` | R1 command | FAILS: `v4/invalid/air-side-bad-configuration.json: raw result version` left 3, right 4. The developer ran this: it failed, and the fixture was restored |
| R3 | All four exceptions now calculate the v3 side as well, next to the pinned v4 outcome (same test) | R1 command | 1 passed. Legacy v3 outcomes: `air-side-unknown-field` and `direct-load-with-air-field` are `schema_violation` and the expected-field list includes `mode`; `coil-without-airside` is `schema_violation` ("missing field `airside`"); `room-load-zero` is `invalid_parameter` on `parameters.load_btu_hr` ("load must be a number greater than 0 BTU/hr (got 0)") |
| R4 | A v3 fixture with no counterpart and no exception still fails (F4 above) | as F4 | fails |
| R5 | OWNER_GUIDE line 6 states the measured scope; no trailing space | `git diff --check origin/main...HEAD` | no output |
| R6 | Full suite | `cargo test -q --workspace` | 672 passed, 0 failed (604 of them in `engine/`); `cargo fmt --check` and `cargo clippy --all-targets` clean |

## Fix round 3 (architect's required changes 1-3, PR #105)

Tests and docs only. No engine code changed. Run from the repo root unless noted; `cd engine` for cargo is fine too, then use `../schema/...`.

| # | What | Command | Expected |
|---|---|---|---|
| S1 | Ordinary pairs now compare the **serialized** results (`serde_json::to_string`, in memory, so no CRLF dependence), not `Value`s. Raw-version checks, version handling, `schema_violation`-only mask, four exception pins and the unpaired-fixture failure are unchanged | `cargo test -q -p fluid-engine --test contract_v4` | 24 passed (23 before + new `byte_comparison_tells_negative_zero_from_zero`) |
| S2 | -0.0 vs 0.0 fails the assertion. Mutation (scratch, not committed): in `normalised`, before the final `serde_json::to_string`, add `v["zz"] = if want == 4 { json!(-0.0) } else { json!(0.0) };` | `cargo test -q -p fluid-engine --test contract_v4 every_v3_fixture_has` | FAILS: `v3/valid/ac5-parallel-coils.json and its v4 counterpart differ`. The developer ran it; reverted. (No current result contains an exact zero, so the mutation injects one; `Value` equality accepts that pair, see S3) |
| S3 | Value equality cannot tell the zeros apart; bytes can | `cargo test -q -p fluid-engine --test contract_v4 byte_comparison` | 1 passed |
| S4 | Relabel mutation still fails: `sed -i 's/"version": 4/"version": 3/' schema/examples/v4/invalid/air-side-bad-configuration.json`, run S2's test, then `git checkout -- schema/examples/v4/invalid/air-side-bad-configuration.json` | `cargo test -q -p fluid-engine --test contract_v4 every_v3_fixture_has` | FAILS: `v4/invalid/air-side-bad-configuration.json: raw result version` left 3, right 4. The developer ran it; restored |
| S5 | R2 paths fixed (it ran `cd engine` with repo-root paths); now `../schema/examples/...` | read the R2 row | consistent |
| S6 | OWNER_GUIDE: "60 `3 → 4` pairs plus the unchanged version-2 control". PR body: same, `before,.` fixed, "70.4.4 Air side exceptions" | `gh pr view 105 --json body -q .body \| grep -n "70.4.4\|before,\."` | one "70.4.4 Air side exceptions"; no `before,.` |
| S7 | Full suite | `cargo test -q --workspace` | 673 passed, 0 failed; `cargo fmt --check` and `cargo clippy --all-targets` clean |

**Cross-platform note:** the compared bytes come from the shared engine and serde_json's float printing (shortest round-trip), run on both sides in the same process, so both sides use the same platform arithmetic. A platform difference would hit both sides equally; it cannot cause a false mismatch, and nothing here is loosened. The goldens' own cross-platform float behaviour is unchanged and covered elsewhere (`portability (windows)`).
