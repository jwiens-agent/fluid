# T2 Tester handoff: system description schema and contract

Card: t_5ea4cedb. Branch: `wt/t_5ea4cedb`. Plan section: `docs/PLAN.md` section 11, T2. Contract described in `docs/SCHEMA.md`.

Expected totals at the final head: **Rust 38 tests** (32 in `engine/tests/contract.rs`, 3 independent tester regressions in `engine/tests/round1_tester.rs`, 1 independent round-2 tester regression in `engine/tests/round2_tester.rs`, + 2 pre-existing api tests), **UI 37 tests** (29 in `ui/src/model/schema.test.ts`, 1 tester regression in `ui/src/model/schema.tester.test.ts`, + 7 pre-existing in 3 files). Zero failures, lint clean.

## Setup (exactly as typed)

```bash
git fetch origin && git checkout wt/t_5ea4cedb && git pull
cd ui && npm ci && cd ..
```

Rust toolchain 1.100.1 installs itself from `rust-toolchain.toml`.

## Full suite

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd ui && npm run lint && npm run typecheck && npm test && npm run build && cd ..
```

Expected: fmt and clippy print nothing and exit 0. `cargo test --workspace`: `32 passed` for `tests/contract.rs`, `3 passed` for `tests/round1_tester.rs`, `1 passed` for `tests/round2_tester.rs`, `1 passed` for `api/tests/http.rs`, `1 passed` for `api/tests/scaffold_contract.rs`, 0 failed anywhere. `npm test`: `Test Files 5 passed (5)`, `Tests 37 passed (37)`. (Clippy prints a cargo warning "unused dependency `fluid-engine`" for the api crate: it comes from T1, exits 0, and T7 removes it.)

Only these files may differ from main (check `git diff --stat origin/main...HEAD`): `schema/**`, `engine/src/{model,result,lib}.rs`, `engine/tests/contract.rs`, `engine/tests/round1_tester.rs`, `engine/tests/round2_tester.rs`, `ui/src/model/schema.ts`, `ui/src/model/schema.test.ts`, `docs/SCHEMA.md`, `docs/tasks/t_5ea4cedb/*`. Nothing in `engine/src/units.rs`, `water.rs`, `engine/tests/water.rs`, any `Cargo.toml`/`Cargo.lock`, or `package*.json` (acceptance: no new dependencies).

## Test cases

### AC1: valid fixtures pass both schemas and parse
- Run: `cargo test -p fluid-engine --test contract every_valid_fixture_passes_schema_and_parses` and `cd ui && npx vitest run src/model/schema.test.ts -t "request fixtures > valid/"`.
- Expected: Rust 1 passed. Vitest: 6 tests named `valid/<fixture>.json passes the request schema` pass (6 tests) (single-loop, ac5-parallel-coils, chiller-parallel, series-coils, two-loops, boiler-chiller-series).
- Also `serde_round_trip_of_every_valid_fixture_is_lossless` passes (parse then serialize equals the fixture; `100` and `100.0` count as equal numbers).

### AC2: invalid fixtures fail both schemas; structural ones give `schema_violation` with a path; value ones parse
- Run: `cargo test -p fluid-engine --test contract invalid` (6 tests match the filter, all pass) and `npx vitest run src/model/schema.test.ts -t "request fixtures > invalid/"`.
- Expected: all 9 fixtures in `schema/examples/invalid/` fail ajv (9 vitest tests named `invalid/<name> fails the request schema` pass) and Rust `every_invalid_fixture_fails_the_request_schema` passes.
- `structural_invalid_fixtures_give_schema_violation_with_a_json_path` passes. By hand, the messages are:
  - `missing-parameters.json`: contains `` `components[1]` `` and "missing field `parameters`"
  - `unknown-field.json`: contains `` `components[0]` `` and "unknown field `flow_gpm`"
  - `unknown-type.json`: contains `` `components[0].type` `` and "unknown variant `valve`"
- `value_invalid_fixtures_still_parse` passes: `dt-zero`, `negative-load`, `supply-temp-too-high`, `bad-version`, `pipe-from-in-port`, `pipe-to-out-port` all parse with `parse_system`.
- `engine_never_returns_ok_for_an_invalid_fixture` passes (the `calculate` stub returns `invalid`).

### AC3: result fixtures and Rust-built results pass the result schema
- Run: `cargo test -p fluid-engine --test contract result` and `npx vitest run src/model/schema.test.ts -t "result fixtures > results/"`.
- Expected: `ac5.result.json`, `ok-with-warnings.result.json`, `invalid.result.json` pass on both sides. `a_result_built_in_rust_passes_the_result_schema` (all five `kind`s, a warning, and an invalid result) and `engine_output_validates_against_the_result_schema` pass.
- Spot check numbers: open `schema/examples/results/ac5.result.json`; B1 `mass_flow_lb_hr` 8151.102, `gpm` 16.7734, `inlet_temp_f` 164.6938, `load_btu_hr` 125000; C1 2994.925 / 6.163; C2 2661.556; C3 2494.621 (PLAN section 5).

### AC4: `IssueCode` strings
- Run: `cargo test -p fluid-engine --test contract issue_code`.
- Expected: `issue_code_serializes_to_exactly_the_section_2_5_strings` and `issue_codes_match_the_result_schema_enums_and_severity` pass. The test lists all 23 strings. Compare the list to PLAN section 2.5 yourself (20 errors, 3 warnings: `mode_conflict`, `source_load_reversed`, `series_dt_adjusted`). Vitest `issue codes` (3 tests) checks the TS lists against the same schema enums.

### AC5: `docs/SCHEMA.md` covers every field
- Open both schema files and `docs/SCHEMA.md`. For each property name in `system-description.v1.schema.json` (`version`, `components`, `nodes`, `pipes`, `id`, `type`, `name`, `position`, `x`, `y`, `parameters`, `supply_temp_f`, `load_btu_hr`, `dt_f`, `mode`, `from`, `to`, `port`) and in `calculation-result.v1.schema.json` (`version`, `status`, `results`, `errors`, `warnings`, `kind`, `mass_flow_lb_hr`, `gpm`, `inlet_temp_f`, `outlet_temp_f`, `load_btu_hr`, `temp_f`, `code`, `message`, `object_id`, `field`, `related_ids`), confirm it is documented. Also confirm SCHEMA.md has: units, port rules, GPM basis, the 23-code table, the tolerance table.

## Edge cases and failure paths

Parser strictness (round 1 fix). Tests: `cargo test -p fluid-engine --test contract` names below; each rejected case must give `parse_system` an `Err` with code `schema_violation` and `calculate_json` `status: "invalid"` with exactly one error, `schema_violation`, never `internal_error`.

| Input | Expected | Test |
|---|---|---|
| `single-loop.json` followed by `\n`, or by spaces/tabs/CRLF | Ok; `calculate_json` reaches the stub (`internal_error`) | `end_of_input_accepts_a_complete_document_and_trailing_whitespace` |
| `single-loop.json` followed by `garbage`, `x`, `,`, `{}`, `\n[1]` or a second copy of the document | one `schema_violation`, message contains "at `.`" | `end_of_input_rejects_trailing_text_and_a_second_value` |
| `"x":100` replaced by `"x":,` (nested syntax error); `""`, `not json`, `{`, `{"version":` | one `schema_violation`, message "not valid JSON at `<path>`": path starts `components[0]` for the nested case, `.` for `not json` | `syntax_errors_carry_a_path` |
| `[1,[],[],[]]` as the document; array for `position`, source `parameters`, coil `parameters`, a junction, a pipe, a component, `from`, `to` | each fails the Rust JSON Schema validator and `parse_system` | `arrays_are_not_accepted_for_object_shaped_types` |
| `from.port` `{"out":null}`, `to.port` `{"in":null}`, coil `mode` `{"heating":null}`, `port` `0`, `"left"`, mode `"warming"` | each fails schema and parser (one `schema_violation`); strings `"in"`/`"out"`/`"heating"`/`"cooling"` and an omitted port still parse | `enum_fields_accept_only_strings` |
| `name: null` (source, coil, pipe, junction), `port: null` (`from`, `to`); the same documents with the key omitted | null: fails schema and parser. Omitted: parses | `explicit_null_is_not_the_same_as_omission` |
| the six value-invalid fixtures (`dt-zero`, `negative-load`, `pipe-from-in-port`, `pipe-to-out-port`, `supply-temp-too-high`, `bad-version`) | still parse | `value_invalid_fixtures_parse_with_the_strict_parser` |
| `version`: `1`, `1.0`, `1e0`, `-1`, `2`, `0`, `-0.0`, `i64::MAX`, `i64::MIN` | parse; field is 1, 1, 1, -1, 2, 0, 0, `i64::MAX`, `i64::MIN` | `version_accepts_integral_numbers_that_fit_i64` |
| `version`: `1.5`, `"1"`, `null`, `true`, `[1]`, `9223372036854775808`, `-9223372036854777856`, `1e30`, `18446744073709551616` | one `schema_violation` | `version_rejects_fractions_strings_and_values_outside_i64` |

Known limit (documented in `docs/SCHEMA.md` 1.7): `version` is read as a double, so `1.0000000000000001` is `1` and `-9223372036854775809` rounds to `i64::MIN` (parses, later `unsupported_version`); `9223372036854775807.0` rounds to 2^63 and is a `schema_violation`. Not defects to report.

Earlier edge cases:

| Input | Expected |
|---|---|
| `parse_system("")`, `"not json"`, `"{"`, `"null"`, `"[1,2,3]"` | `Err(Issue)` with `code` `schema_violation`, `object_id` null, non-empty message. For `"not json"` the message contains "not valid JSON". Test: `parse_system_rejects_non_json_with_a_system_level_issue`. |
| Extra top-level / position / pipe / endpoint field, missing `nodes`, `version` as `"1"`, string load, `mode: "warming"`, port `"left"`, missing `type` | each `schema_violation`. Test: `parse_system_rejects_mistyped_and_unknown_fields_everywhere`. |
| Supply 31.9 and 250.1, load 0, id `1B`, 65-char name, `version: 2` | fail the request schema; supply 32 and 250 pass. Tests: `request_schema_rejects_what_the_engine_reports_per_object` and the vitest "rejects value-range violations". |
| Result with `ok` and a non-empty `errors`; `invalid` with no errors; `invalid` with results; an error code in `warnings`; unknown code; unknown `kind`; missing `temp_f` | all fail the result schema. Tests: `result_schema_enforces_status_rules_and_closed_codes` and the vitest "enforces the status rules". |
| `calculate_json` of any valid fixture | `status: "invalid"`, one `internal_error` "The solver is not implemented yet." (stub until T6). |

## Mutation checks (optional but recommended)

1. In `schema/examples/valid/ac5-parallel-coils.json` change a coil `dt_f` to `0`: `every_valid_fixture_passes_schema_and_parses` and the vitest `valid/ac5...` test must fail. Revert with `git checkout -- <the one file you edited>` (or run the mutation in a scratch copy of the repo), never the whole directory.
2. In `engine/src/result.rs` rename `NodeNoInlet`'s string in `as_str` (or its serde name): `issue_code_serializes_to_exactly_the_section_2_5_strings` must fail. Revert with `git checkout engine/src/result.rs`.
3. In `schema/calculation-result.v1.schema.json` delete `"mode_conflict"` from the warning enum: both `issue_codes_match_the_result_schema_enums_and_severity` and the vitest `TS warning codes` test must fail. Revert with `git checkout -- <the one file you edited>` (or run the mutation in a scratch copy of the repo), never the whole directory.

## Known notes for the tester

- The JSON path for an unknown field *inside* `parameters` is reported at the component (`components[0]`) rather than `components[0].parameters`, because serde buffers internally tagged enums. The message still names the field. Documented in `docs/SCHEMA.md` 1.7.
- CI: the final head must show a green `ci` run (this card never used `[skip ci]`).
