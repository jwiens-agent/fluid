# V2.1-T14 test handoff

Branch `feat/v2-1-t14-id-check` (from origin/main d860c57). PLAN 66 and task V2.1-T14.

## Setup (as typed)

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_cd6e3e75
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
Expected: fmt and clippy clean; **436 passed, 0 failed** (421 before + 13 in `engine/tests/id_pattern.rs` + 2 in `api/tests/id_pattern_http.rs`).

API binary: `cargo build -p fluid-api`, then `FLUID_ADDR=127.0.0.1:18081 target/debug/fluid-api` in a second terminal.

## Acceptance criteria and where they are covered

| AC | Test (file `engine/tests/id_pattern.rs` unless noted) | Expected |
|---|---|---|
| 1 six schemas' `$defs.id.pattern` == `ID_PATTERN` | `id_pattern_equals_every_schema` | pass |
| 2 fixed table (helper, parser, schema agree) | `fixed_table_agrees_for_helper_parser_and_schema` (junction in v2, room in v3) | pass |
| 3 seeded corpus, 500 strings × objects × 3 base docs, `schema.is_valid == parse ok` | `parser_agrees_with_schema_on_seeded_corpus_and_results_are_schema_valid`, `corpus_base_ids_exist` | pass |
| 4 results of parseable corpus docs validate against result schema (v2 for v1/v2, v3 for v3) | same test | pass |
| 5 refusal shape and path per version/position | `v1_bad_id_in_every_place`, `v2_bad_id_in_every_place`, `v3_bad_id_in_every_place` | one `schema_violation`, object_id/field null, related_ids empty, envelope 2/2/3, exact message start/end |
| 6 first bad id only | `only_the_first_bad_id_is_named` | message has `1X`, not `2Y` |
| 7 long ids | `long_ids_are_cut_to_64_characters`, `a_64_character_id_calculates_and_its_result_key_validates` | `... (65 characters)`, `... (10000 characters)`, message < 400 chars; 64-char id → `ok` |
| 8 version 4, control, non-string | `version_four_with_a_bad_id_is_a_v2_envelope_schema_violation`, `control_ids_keep_todays_answers`, `a_non_string_id_keeps_the_invalid_type_message` | v2 envelope `schema_violation`; valid ids still `unsupported_version`; `invalid type: integer `5`, expected a string` |
| 9 HTTP | `api/tests/id_pattern_http.rs` (2 tests) | 422 with AC5 body (version 2, 3); valid → 200 `ok` |
| 10 no other change | see "Golden / no-edit checks" | empty |

## Golden / no-edit checks

```
git diff --name-only origin/main
git diff --stat origin/main -- engine/tests/golden schema
git diff origin/main --diff-filter=M --name-only -- engine/tests api/tests
```
Expected: the first lists only `api/tests/id_pattern_http.rs`, `docs/SCHEMA.md`, `docs/tasks/t_cd6e3e75/*`, `engine/src/drawing.rs`, `engine/src/model.rs`, `engine/tests/id_pattern.rs`; the second and third print nothing. Do NOT set `FLUID_UPDATE_GOLDEN`.

## Live HTTP cases to record (status, envelope version, exact message)

POST each to `/api/v1/calculate`. Bad ids: component, node (junction), pipe end, room, duct end, plus a 65-character id, a trailing-newline id (`"B1\n"`) and a non-ASCII id (`"É1"`). Use these bases: v1 `schema/examples/valid/ac5-parallel-coils.json`, v2 `schema/examples/v2/valid/ac5-parallel-coils.json`, v3 `schema/examples/v3/valid/rc-s.json` (rooms, duct nodes, ducts), and a v2 document with `"version": 4`.
Expected for every bad one: HTTP 422, `status: invalid`, one `schema_violation`, envelope `version` 2 (v1, v2, version 4) or 3 (v3), message `The system description is not valid at `<path>`: invalid id "<id>": an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens at line L column C. Fix that field and try again.` Example verified by the developer: v2 file with every `"id": "C1"` replaced by `"1C1"` → 422, version 2, path `components[1]`, `at line 30 column 4`.
Controls: unmodified v1/v2/v3 fixtures → 200 `ok` (v3 `rc-s.json` currently gives the interim airside error, unchanged by this task); a 64-character id → 200 `ok`.

## Edge cases

- `""`, `1B1`, `_B`, `B 1`, `B1\t`, `B\u0000`, `Ｂ1` all refused (table test).
- A non-string id (`5`) keeps the old "invalid type" message.
- Rename of an id must update every end naming it; the corpus test does this.

## Schemas

`$defs.id.pattern` in `schema/system-description.v1/v2/v3.schema.json` and `schema/calculation-result.v1/v2/v3.schema.json` equals `^[A-Za-z][A-Za-z0-9_-]{0,63}$` (test 1). No schema file is changed.

## CI

Before PASS: `headRefOid` equals your final local HEAD and `ci` and `portability (windows)` finished green on it. macOS is ignored.
