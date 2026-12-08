# Test handoff: V2.1-T4 Contract v3 (schemas, model, codes, interim)

Card: t_e22bcc23. Branch: `feat/v2-1-t4-contract-v3` (local worktree branch `wt/t_e22bcc23` is the same code). Base: origin/main 6b3bac2.
Read `docs/PLAN.md` section 59 and V2.1-T4 (acceptance criteria 1 to 7), and `docs/SCHEMA.md` section 8.

## Setup (exactly as typed)

```
cd <repo>
git checkout feat/v2-1-t4-contract-v3
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt clean, clippy clean, **361 tests passed, 0 failed** (sum of every `test result:` line; `engine/tests/contract_v3.rs` has 28, `engine/tests/golden.rs` 9, `api/tests/http.rs` 18, `engine/tests/contract.rs` 49). Never use [skip ci]. Ignore `portability (macos)`; the final head needs green `ci` and `portability (windows)`.

Unchanged and must stay green: `engine/tests/golden.rs` and `engine/tests/golden/**` (`git diff origin/main -- engine/tests/golden engine/tests/golden.rs` must be empty).

## Test cases

### AC1: schemas (`engine/tests/contract_v3.rs`)
| Case | Input | Expected |
|---|---|---|
| valid and engine-invalid fixtures pass the request schema and parse | every file in `schema/examples/v3/valid` and `v3/engine-invalid` | schema valid; `parse_drawing` ok; round trip lossless |
| invalid fixtures fail the schema | every file in `schema/examples/v3/invalid` | schema invalid; structural ones give one `schema_violation` with a JSON path; the 9 listed in `VALUE_INVALID` parse and are reported per object; the engine never returns `ok` |
| result fixtures | every file in `schema/examples/v3/results` | pass the v3 result schema and the Rust result types, round trip |
| `max_water_gpm` | `valid/rc-s.json` (absent) and `valid/rc-s-max-water.json` (20) | both pass; absent stays absent when serialized |
| `max_water_gpm` 0, -1, `null` | `invalid/max-water-gpm-{zero,negative,null}.json` | schema refuses all three; engine: 0 and -1 give `invalid_parameter` on C1 field `parameters.max_water_gpm`; `null` gives one `schema_violation` naming `parameters.max_water_gpm` |
| `max_water_gpm` below nominal | `engine-invalid/max-water-below-nominal.json` | `invalid_parameter` C1, message "Coil C1: its maximum water flow of 11.00 GPM is below its nominal water flow of 12.00 GPM. Enter at least the nominal flow, or clear the field to use 2 × nominal."; equal to nominal (12) and above (1000) give no max_water_gpm error |

### AC2: codes (`contract_v3.rs` and `contract.rs`)
- `IssueCode::ALL.len() == 32`; 29 errors, 3 warnings; the last six are `setpoint_wrong_side`, `room_dt_too_small`, `coil_capacity_exceeded`, `coil_water_temp_unusable`, `coil_no_air_flow`, `airside_coils_in_series`.
- The v3 result schema enums equal `ALL`; the v2 result schema enums equal `ALL` minus those six (23 errors, 3 warnings). A new code is accepted by the v3 schema and refused by the v2 schema, and cannot be a warning.

### AC3: compatibility
- `from_v2_changes_nothing_but_the_additions_of_59_5`: every v1/v2 request fixture that parses migrates with the same ids and order, `direct_load`, Airside position = water position, no air connectors, empty air arrays.
- `the_water_only_v3_path_gives_the_v2_result_bit_for_bit_in_a_version_3_envelope`: for every v1 and v2 fixture that parses (valid, invalid, engine-invalid, connectors), `calculate_drawing(from_v2)` equals `calculate` with `version` 3 instead of 2 (status, errors, warnings, every number), in memory and through JSON text.
- `the_water_only_v3_path_matches_the_golden_files_apart_from_the_version`: the v3 output text equals the golden file text with `"version": 3` changed back to 2.

### AC4: interim
| Case | Input | Expected |
|---|---|---|
| room | water-only drawing plus one room R1 | `invalid`, `version` 3, no results, exactly one error: `invalid_parameter` on R1 "Room R1: the Airside calculation is not available in this build yet. Remove the Airside objects to calculate the water side." |
| RC-S | `valid/rc-s.json` | one `invalid_parameter` on each of C1, C2, R1 to R3, DJ1, DJ2, D1 to D8; equals `results/interim-airside-not-available.result.json` |
| Air side coil only | RC-S with the three air arrays emptied | errors on C1 and C2 only |
| engine-invalid fixtures | `v3/engine-invalid/*.json` | each gives its documented issue (max below nominal; wrong-side water temp, field `parameters.nominal`; `duplicate_id` P1; `invalid_port` D1 field a; `invalid_port` P1 field b; `no_source`) |

### AC5: versions (`contract_v3.rs`, `contract.rs`, `orient.rs`, `validation.rs`, api tests)
- A v2-shaped document with `version: 4` gives one `unsupported_version`, message "This engine understands system description versions 1, 2 and 3, but the document says version 4. Set `version` to 3.", object_id null.
- `version: 3.0` dispatches to v3. A v3 structural error is one `schema_violation` in a `version: 3` envelope (HTTP 422).
- `GET /api/v1/health` returns `"schema_version":3` (`api/tests/http.rs`, `live_binary_tester.rs`, `v2_live_binary_tester.rs`).

### AC6: only the 59.6 test lines changed
`git diff origin/main --stat -- '*/tests/*'` should show only: `engine/tests/contract.rs` (code lists; the unsupported-version example is 4), `engine/tests/orient.rs`, `engine/tests/validation.rs` (version 4), `api/tests/http.rs` (health 3, plus `domain_errors_are_200_invalid` now uses version 4: **not listed in 59.6, but required because version 3 is now valid**, plus three new v3 tests appended), `api/tests/live_binary_tester.rs`, `api/tests/v2_live_binary_tester.rs` (health 3, unsupported example 4, message text), and the new `engine/tests/contract_v3.rs`. Also `engine/src/solve.rs` has one new match arm (not behaviour). Report anything else as a defect.

### AC7 (tester): live API check
1. `cargo build -p fluid-api` then run `./target/debug/fluid-api` (listens on 127.0.0.1:8080).
2. POST every `schema/examples/v2/{valid,engine-invalid,connectors/valid}/*.json` and `schema/examples/valid/*.json` to `/api/v1/calculate` and compare each body with `engine/tests/golden/<path with / as __>.json`: identical (the API returns compact JSON, golden is pretty; compare as JSON, or with `jq -S .`).
3. POST `schema/examples/v3/valid/water-only.json`: expect HTTP 200, `version` 3, `status` ok, equal to `schema/examples/v3/results/water-only.result.json` as JSON. Record the body.
4. POST `schema/examples/v3/valid/rc-s.json`: expect HTTP 200, `invalid`, 15 errors (C1, C2, R1 to R3, DJ1, DJ2, D1 to D8). Record it.
5. `GET /api/v1/health`: `{"status":"ok","engine_version":"0.1.0","schema_version":3}`. Record it.

### Independent schema validation (tester)
With any validator other than the Rust `jsonschema` crate (for example python `jsonschema` with Draft 2020-12): every `v3/valid` and `v3/engine-invalid` file passes `schema/system-description.v3.schema.json`; every `v3/invalid` file fails it; every `v3/results` file passes `schema/calculation-result.v3.schema.json`.

## Edge cases and failure paths to try by hand
- `max_water_gpm` as a string, as `true`, or as `[20]`: schema and engine refuse (`schema_violation`, 422).
- A coil with `parameters` as an array: `schema_violation`.
- `coil_type: "direct_load"` with `max_water_gpm` (see `invalid/direct-load-with-air-field.json`): refused (closed shape).
- A room with `connectors` `{"sides":"diagonal"}`: `schema_violation` naming `connectors.sides`.
- A v3 document with a duct end that names a water pipe id: `invalid_port` (interim).
- A v2 document with `"version": 3` (no air arrays): `schema_violation`, `version: 3` envelope (not silently migrated).

## Known gaps (not defects)
- The six new codes cannot be raised yet; their engine fixtures arrive with T6/T7.
- `results/air-kinds-shape.result.json` numbers are illustrative.
- The UI is not part of this card.
