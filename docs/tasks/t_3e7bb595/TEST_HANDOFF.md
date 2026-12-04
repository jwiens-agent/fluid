# P3-T2 test handoff: engine accepts and ignores `connectors`

Card t_3e7bb595. Branch `feat/p3-t2-engine-connectors`. Changed: `engine/src/model.rs`, new `engine/tests/connectors.rs`. Nothing in `api/` or `ui/`.

## Setup
```
cd <repo worktree>
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
Expected: fmt and clippy clean; 305 tests pass in total (298 before, plus 7 new in `connectors.rs`), 0 failed.
Run only the new file: `cargo test -p fluid-engine --test connectors` -> `7 passed`.

## Test cases
1. AC1 valid: `schema/examples/v2/connectors/valid/*` and `geometry-invalid/*` pass the v2 schema and parse (`valid_and_geometry_invalid_fixtures_pass_schema_and_parse`).
2. AC1 invalid: each of the 6 files in `connectors/invalid/` fails the schema and `calculate_json` returns one `schema_violation`. Expected paths: `components[1]` for bad-sides, null-connectors, unknown-connectors-field, switched-string; `nodes[0].connectors` for connectors-on-junction; `pipes[0].connectors` for connectors-on-pipe. The message names the cause (`diagonal`, `null`, `` `flip` ``, `expected a boolean`, `unknown field`). Note: for component fields the path stops at the component, as for the existing `unknown-field.json` case (internally tagged enum).
3. AC2: `ac5-layouts.json` result is `ok` and `serde_json::to_vec` of it equals that of `v2/valid/ac5-parallel-coils.json`.
4. AC3: each of the 8 `v2/valid` fixtures x 12 layouts (6 sides x switched false/true) on every component gives byte-identical results.
5. AC4: `all-layouts.json` gives `invalid`, exactly 24 errors, all `pipe_open_end`, no warnings.
6. Extra: `geometry-invalid/default-anchor-with-layout.json` calculates `ok`, identical to AC5; mixed layouts with `switched` omitted do not change AC5.
7. Real binary: start `cargo run -p fluid-api`, POST each file in `connectors/valid` and `geometry-invalid` to `/api/v1/calculate` (see API docs for port); ac5-layouts, the geometry-invalid file and `ac5-parallel-coils` must return equal bodies; all-layouts returns 24 `pipe_open_end`; each `invalid` file gives a 422 `schema_violation`.

## Edge cases
- `"connectors": null` -> `schema_violation` (case 2).
- Unknown key inside `connectors` -> `schema_violation`.
- v1 documents still parse (existing tests, unedited).
- Existing tests are unedited: `git diff main --stat` shows only model.rs, the new test file and docs/tasks.
