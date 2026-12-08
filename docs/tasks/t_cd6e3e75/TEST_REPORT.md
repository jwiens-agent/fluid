# TEST_REPORT: V2.1-T14 Engine id pattern check (PR #78)

Tested developer head `c48e240` (branch `feat/v2-1-t14-id-check`, from main d860c57; origin/main still d860c57). Tester added only `api/tests/id_pattern_matrix.rs` and this report.

## Commands and results

```
cargo fmt --check                                    -> clean
cargo clippy --workspace --all-targets -- -D warnings -> clean
cargo test --workspace                               -> 440 passed, 0 failed
                                                       (436 developer + 4 new tester tests)
git diff --name-only origin/main                     -> only the 7 files the handoff lists
git diff origin/main --diff-filter=M --name-only -- engine/tests api/tests schema   -> empty
git diff --stat origin/main -- engine/tests/golden schema                           -> empty
```
Golden diff is empty, no existing test or schema edited, `FLUID_UPDATE_GOLDEN` never set.

## Acceptance criteria

| AC | Covered by | Result |
|---|---|---|
| 1 six schemas' `$defs.id.pattern` == ID_PATTERN | dev `id_pattern_equals_every_schema`; tester `six_schemas_carry_the_same_id_pattern` | pass |
| 2 fixed table | dev `fixed_table_agrees_for_helper_parser_and_schema` | pass |
| 3, 4 seeded corpus, results schema-valid | dev `parser_agrees_with_schema_on_seeded_corpus_and_results_are_schema_valid`, `corpus_base_ids_exist` | pass |
| 5 refusal shape per version/position | dev `v1/v2/v3_bad_id_in_every_place`; tester `bad_ids_in_every_position_and_version` (over HTTP, 4 bad ids x every position x v1/v2/v3) | pass |
| 6 first bad id only | dev `only_the_first_bad_id_is_named` | pass |
| 7 long ids | dev `long_ids_are_cut_to_64_characters`, `a_64_character_id_calculates_and_its_result_key_validates`; tester `a_64_character_id_is_accepted` | pass |
| 8 version 4, controls, non-string | dev `version_four_...`, `control_ids_...`, `a_non_string_id_...`; tester `version_four_bodies_with_a_bad_id_get_the_v2_envelope` | pass |
| 9 HTTP | dev `id_pattern_http.rs` (2); tester matrix | pass |
| 10 no other change | commands above | pass |

All 15 developer tests and 4 tester tests pass. No criterion is uncovered.

## Live HTTP run (API binary, `FLUID_ADDR=127.0.0.1:18081`, POST /api/v1/calculate)

84 requests via /tmp/live.py. Bases: v1 and v2 `ac5-parallel-coils.json`, v3 `rc-s.json`, and v2/v3-shaped bodies with `"version": 4`. Every bad-id request returned exactly one `schema_violation`, `object_id` null. Message form for all of them:

`The system description is not valid at `<path>`: invalid id "<shown>": an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens at line L column C. Fix that field and try again.`

Example (v2, component `1X`): ``... at `components[0]`: invalid id "1X": an id must start with ... at line 1 column 151. Fix that field and try again.``
65-character id: shown as the first 64 characters then `... (65 characters)`. Newline id shown as `"B1\n"` (backslash n; the doubled backslash below is a Python repr artifact). Non-ASCII shown as `"É1"`.

Full per-case results (status, envelope version, path and shown id):

| Case | HTTP | status | envelope | detail |
|---|---|---|---|---|
| v1 control (unmodified) | 200 | ok | 2 | no errors |
| v1 component 1X | 422 | invalid | 2 | path `components[0]`, shown id "1X" |
| v1 component 65char | 422 | invalid | 2 | path `components[0]`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v1 component newline | 422 | invalid | 2 | path `components[0]`, shown id "B1\\n" |
| v1 component non-ascii | 422 | invalid | 2 | path `components[0]`, shown id "É1" |
| v1 node 1X | 422 | invalid | 2 | path `nodes[0].id`, shown id "1X" |
| v1 node 65char | 422 | invalid | 2 | path `nodes[0].id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v1 node newline | 422 | invalid | 2 | path `nodes[0].id`, shown id "B1\\n" |
| v1 node non-ascii | 422 | invalid | 2 | path `nodes[0].id`, shown id "É1" |
| v1 pipe-end 1X | 422 | invalid | 2 | path `pipes[0].from.id`, shown id "1X" |
| v1 pipe-end 65char | 422 | invalid | 2 | path `pipes[0].from.id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v1 pipe-end newline | 422 | invalid | 2 | path `pipes[0].from.id`, shown id "B1\\n" |
| v1 pipe-end non-ascii | 422 | invalid | 2 | path `pipes[0].from.id`, shown id "É1" |
| v1 64char component (control; refs dangling) | 200 | invalid | 2 | unknown_reference (first of several) |
| v2 control (unmodified) | 200 | ok | 2 | no errors |
| v2 component 1X | 422 | invalid | 2 | path `components[0]`, shown id "1X" |
| v2 component 65char | 422 | invalid | 2 | path `components[0]`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v2 component newline | 422 | invalid | 2 | path `components[0]`, shown id "B1\\n" |
| v2 component non-ascii | 422 | invalid | 2 | path `components[0]`, shown id "É1" |
| v2 node 1X | 422 | invalid | 2 | path `nodes[0].id`, shown id "1X" |
| v2 node 65char | 422 | invalid | 2 | path `nodes[0].id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v2 node newline | 422 | invalid | 2 | path `nodes[0].id`, shown id "B1\\n" |
| v2 node non-ascii | 422 | invalid | 2 | path `nodes[0].id`, shown id "É1" |
| v2 pipe-end 1X | 422 | invalid | 2 | path `pipes[0].a.id`, shown id "1X" |
| v2 pipe-end 65char | 422 | invalid | 2 | path `pipes[0].a.id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v2 pipe-end newline | 422 | invalid | 2 | path `pipes[0].a.id`, shown id "B1\\n" |
| v2 pipe-end non-ascii | 422 | invalid | 2 | path `pipes[0].a.id`, shown id "É1" |
| v2 64char component (control; refs dangling) | 200 | invalid | 2 | unknown_reference (first of several) |
| v3 control (unmodified) | 200 | invalid | 3 | invalid_parameter (first of several) |
| v3 component 1X | 422 | invalid | 3 | path `components[0]`, shown id "1X" |
| v3 component 65char | 422 | invalid | 3 | path `components[0]`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v3 component newline | 422 | invalid | 3 | path `components[0]`, shown id "B1\\n" |
| v3 component non-ascii | 422 | invalid | 3 | path `components[0]`, shown id "É1" |
| v3 node 1X | 422 | invalid | 3 | path `nodes[0].id`, shown id "1X" |
| v3 node 65char | 422 | invalid | 3 | path `nodes[0].id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v3 node newline | 422 | invalid | 3 | path `nodes[0].id`, shown id "B1\\n" |
| v3 node non-ascii | 422 | invalid | 3 | path `nodes[0].id`, shown id "É1" |
| v3 pipe-end 1X | 422 | invalid | 3 | path `pipes[0].a.id`, shown id "1X" |
| v3 pipe-end 65char | 422 | invalid | 3 | path `pipes[0].a.id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v3 pipe-end newline | 422 | invalid | 3 | path `pipes[0].a.id`, shown id "B1\\n" |
| v3 pipe-end non-ascii | 422 | invalid | 3 | path `pipes[0].a.id`, shown id "É1" |
| v3 room 1X | 422 | invalid | 3 | path `rooms[0].id`, shown id "1X" |
| v3 room 65char | 422 | invalid | 3 | path `rooms[0].id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v3 room newline | 422 | invalid | 3 | path `rooms[0].id`, shown id "B1\\n" |
| v3 room non-ascii | 422 | invalid | 3 | path `rooms[0].id`, shown id "É1" |
| v3 duct-end 1X | 422 | invalid | 3 | path `ducts[0].b.id`, shown id "1X" |
| v3 duct-end 65char | 422 | invalid | 3 | path `ducts[0].b.id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| v3 duct-end newline | 422 | invalid | 3 | path `ducts[0].b.id`, shown id "B1\\n" |
| v3 duct-end non-ascii | 422 | invalid | 3 | path `ducts[0].b.id`, shown id "É1" |
| v3 64char component (control; refs dangling) | 200 | invalid | 3 | invalid_parameter (first of several) |
| version4(v2-shaped) control | 200 | invalid | 2 | unsupported_version |
| version4(v2-shaped) component 1X | 422 | invalid | 2 | path `components[0]`, shown id "1X" |
| version4(v2-shaped) component 65char | 422 | invalid | 2 | path `components[0]`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| version4(v2-shaped) component newline | 422 | invalid | 2 | path `components[0]`, shown id "B1\\n" |
| version4(v2-shaped) component non-ascii | 422 | invalid | 2 | path `components[0]`, shown id "É1" |
| version4(v2-shaped) node 1X | 422 | invalid | 2 | path `nodes[0].id`, shown id "1X" |
| version4(v2-shaped) node 65char | 422 | invalid | 2 | path `nodes[0].id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| version4(v2-shaped) node newline | 422 | invalid | 2 | path `nodes[0].id`, shown id "B1\\n" |
| version4(v2-shaped) node non-ascii | 422 | invalid | 2 | path `nodes[0].id`, shown id "É1" |
| version4(v2-shaped) pipe-end 1X | 422 | invalid | 2 | path `pipes[0].a.id`, shown id "1X" |
| version4(v2-shaped) pipe-end 65char | 422 | invalid | 2 | path `pipes[0].a.id`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| version4(v2-shaped) pipe-end newline | 422 | invalid | 2 | path `pipes[0].a.id`, shown id "B1\\n" |
| version4(v2-shaped) pipe-end non-ascii | 422 | invalid | 2 | path `pipes[0].a.id`, shown id "É1" |
| version4(v3-shaped) control | 200 | invalid | 3 | unsupported_version |
| version4(v3-shaped) component 1X | 422 | invalid | 2 | path `components[0]`, shown id "1X" |
| version4(v3-shaped) component 65char | 422 | invalid | 2 | path `components[0]`, shown id "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"... (65 characters) |
| version4(v3-shaped) component newline | 422 | invalid | 2 | path `components[0]`, shown id "B1\\n" |
| version4(v3-shaped) component non-ascii | 422 | invalid | 2 | path `components[0]`, shown id "É1" |
| version4(v3-shaped) node 1X | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) node 65char | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) node newline | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) node non-ascii | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) pipe-end 1X | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) pipe-end 65char | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) pipe-end newline | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) pipe-end non-ascii | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) room 1X | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) room 65char | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) room newline | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) room non-ascii | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) duct-end 1X | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) duct-end 65char | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) duct-end newline | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |
| version4(v3-shaped) duct-end non-ascii | 422 | invalid | 2 | schema_violation The system description is not valid at `components[1]`: unknown field `airside`, expected one of `id`, `name`, `color`, `connectors` |

## Observations (not failures)

- v3-shaped body labelled `version: 4` with a bad id in any position after `components[0]` is refused with HTTP 422, envelope 2, but the message names `components[1]: unknown field airside` rather than the bad id. It is still one `schema_violation` in the v2 envelope as SCHEMA 8.4 now documents (version 4 bad id gets the v2 envelope). The same body with valid ids gets the v3 envelope `unsupported_version`. Pre-existing v2-first parse order; a note, not a defect.
- Controls: unmodified v1/v2 fixtures 200 `ok`; v3 `rc-s.json` 200 `invalid` with the interim airside error (unchanged by this task, as the handoff says); a 64-character component id is accepted (further errors only from dangling references in my rename test, and in `a_64_character_id_is_accepted` the full rename gives `ok`).
- Handoff accurate. Its v3 `rc-s.json` control is described correctly. The PLAN's V2.1-T6 is not merged yet; branch has no T6 changes, so T6 fixture ids are not in this run (T6 reviewer found them pattern-valid).

## CI

(see addendum below)
