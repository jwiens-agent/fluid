# TEST_HANDOFF: P2-T2 Engine accepts v2 (card t_e5aa2506)

Branch `feat/p2-t2-engine-v2` (worktree branch `wt/t_e5aa2506`), based on main `bb4fe83`.
Scope: Rust only (`engine/`, `api/`). Nothing under `ui/` is touched. The direction solve is P2-T3, not this task.

## Setup (exact commands)

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid   # or your own checkout of the branch
git fetch origin && git checkout <branch head you were given>
rustup show            # must show the toolchain pinned in rust-toolchain.toml
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt and clippy print nothing and exit 0. `cargo test --workspace` ends with **224 tests passed, 0 failed**
(per binary: engine `contract` 48, `validation` 39, `flow` 28, `topology` 19, `validation_tester` 12, `unittests src/lib.rs` 11,
`water` 10, `acceptance` 7, `validation_gating_tester` 7, `water_tester` 6, `mixing` 5, `round1_tester` 3, `flow_round1_tester` 2,
`flow_tester` 2, `round2_tester` 1; api `http` 12, `live_binary_tester` 2, `v2_live_binary_tester` 8, `scaffold_contract` 1).
If you add tests, update this count in the same push.

## Start the real API binary

```bash
cargo build -p fluid-api
FLUID_ADDR=127.0.0.1:18080 ./target/debug/fluid-api &     # stop later with: pkill -f target/debug/fluid-api
```

## Test cases

Acceptance criteria (AC) are from `docs/PLAN.md` task P2-T2.

| # | What | Input / command | Exact expected result | AC |
|---|---|---|---|---|
| 1 | Health | `curl -s localhost:18080/api/v1/health` | `{"status":"ok","engine_version":"0.1.0","schema_version":2}` | 6 |
| 2 | v1 request still works | `curl -s -w '\n%{http_code}\n' --data-binary @schema/examples/valid/ac5-parallel-coils.json localhost:18080/api/v1/calculate` | HTTP 200, body starts `{"version":2,"status":"ok"`, B1 `mass_flow_lb_hr` about 8153.8 (section 5 value 8151.102 within 0.5%), every pipe has `"direction":"a_to_b"` | 2, 3, 6 |
| 3 | v2 request accepted | same, with `schema/examples/v2/valid/ac5-parallel-coils.json` | HTTP 200, `"version":2`, `"status":"ok"`, same numbers as test 2, pipes `a_to_b` | 1, 2 |
| 4 | v2 bent routes + colours | `schema/examples/v2/valid/ac5-bent.json` | HTTP 200, `status` `ok`, same numbers as test 2 | 1, 2 |
| 5 | Open end | `schema/examples/v2/engine-invalid/open-end.json` | HTTP 200, `status` `invalid`, `results` `{}`, exactly one error: `code` `pipe_open_end`, `object_id` `P2`, `field` `b`, message "Pipe P2 has an open end; connect it to a connector, a junction or another pipe, or delete it." | 5 |
| 6 | Other engine-invalid fixtures | each of `two-out-ports`, `junction-only-receives`, `junction-dead-end`, `parallel-sources-header`, `no-source` in `schema/examples/v2/engine-invalid/` | HTTP 200, `status` `invalid`, `results` `{}`, at least one error. The exact codes come with P2-T3; do NOT expect `direction_conflict`, `junction_dead_end` etc. yet (the interim bridge gives v1 codes such as `invalid_port`, `port_unconnected`, `node_no_inlet`) | 5 |
| 7 | Structural v2 failures | each of `fractional-position`, `null-end`, `v1-from-field`, `unknown-field`, `color-on-junction`, `bad-version-string` in `schema/examples/v2/invalid/` | HTTP 422, exactly one error, `code` `schema_violation`, `object_id` null, message contains a JSON path in backticks (for example `` `pipes[1].b` `` for `null-end`, `` `components[0]` `` for `fractional-position`) | 1 |
| 8 | UI-only defects | `route-one-point.json`, `bad-color.json` in `v2/invalid/` | HTTP 200 (engine ignores routes and colours; it may calculate). Not an error that these give `ok` | 1 |
| 9 | Unsupported version | take `v2/valid/single-loop.json`, change `"version": 2` to `3` | HTTP 200, `invalid`, first error `unsupported_version`, message contains "versions 1 and 2" | 1, 4 |
| 10 | v1 doc must follow v1 rules | take a v1 fixture, change `"version": 1` to `2` | HTTP 422 `schema_violation` (v1 `from`/`to` are unknown fields in v2) | 1 |
| 11 | Interim: backwards v2 | `schema/examples/v2/valid/ac5-backwards.json` | HTTP 200, `status` `invalid` (`invalid_port` with `field` `a` or `b`). This is expected until P2-T3 and is asserted by a unit test | n/a |
| 12 | Every v1 fixture | each file in `schema/examples/valid/` | HTTP 200 `ok`; numbers identical to the v1 pipeline (unit test `v1_fixtures_calculate_to_the_same_numbers_as_the_v1_pipeline`) | 2 |
| 13 | Result schema | all engine outputs for all fixture directories | validate against `schema/calculation-result.v2.schema.json` (unit test `every_engine_output_validates_against_the_v2_result_schema`) | 3 |
| 14 | Issue codes | `cargo test -p fluid-engine --test contract issue_code` | 2 tests pass: exactly 26 strings in the SCHEMA.md section 3 order, 23 error codes + 3 warnings, equal to the result schema enums | 4 |
| 15 | v1 UI against this API | run `origin/release/v1` UI (`npm run dev` there, proxy to this API on port 8080) and calculate the boiler + three coils example | The UI shows results as before. By reading the source, release/v1's UI never checks the result `version` and ignores the new `direction` field; please verify in a browser | 6 |

## Edge cases and failure paths

- Coordinates: `3.0` parses as 3; `3.5` or `0.25` in a position or route point is `schema_violation` (unit test `coordinates_use_the_integral_rule`).
- `version`: `1.0` is accepted as 1 (converted); `1.5`, `"1"`, `null` give `schema_violation`.
- `"a": null` is `schema_violation` (omit the end instead).
- Both ends open: two issues, fields `a` then `b`.
- An open end wins over other issues (only `pipe_open_end` issues are returned).
- Request over 1 MB: 413; not UTF-8: 422 (unchanged from v1).

## Notes for the tester

- The path for a bad value inside a component is `components[0]`, not `components[0].position.x`. serde loses deeper paths inside internally tagged enums; this is the same as in v1 and still names the component.
- Files outside the card's Files list that I had to touch (mechanical): `engine/src/validate.rs` and `engine/src/solve.rs` (import path `model::v1`; solve.rs also sets `direction: AToB` on pipe results), `README.md` and `docs/SCHEMA.md` (health value and engine status text), `engine/tests/*.rs` (v1 import path). Flagged on the card.
- CI: head must have green `ci`, `portability (macos)`, `portability (windows)`. If macOS is cancelled with "runner not acquired" that is GitHub capacity; block the card with kind `transient`.

## Round 1 fix: trailing input after a valid document
- Reproduction: POST the v1 AC5 fixture (`schema/examples/valid/ac5-parallel-coils.json`) followed by ` {}` to `/api/v1/calculate`. Expected: HTTP 422, one `schema_violation` whose message contains "at `.`" and does NOT mention `from` or "unknown field". Same for the v2 AC5 fixture plus ` {}`.
- Automated: `trailing_input_after_a_valid_document_is_a_root_path_422_for_both_versions` (api/tests/http.rs), `end_of_input_rejects_trailing_text_and_a_second_value` and `syntax_errors_carry_a_path` (engine/tests/contract.rs, now through public `parse_system`, v1 and v2).
- Full suite: 224 passed, 0 failed (223 plus the one new API test). CI to confirm: `ci` and `portability (windows)`; macOS is ignored by owner decision.
