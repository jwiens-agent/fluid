# Owner guide: P2-T2 Engine accepts v2

Kanban card: t_e5aa2506

## What changed and why

The calculation engine now understands the new version 2 drawing format (pipes with two interchangeable ends `a` and `b`, grid coordinates, routes, colours). An old version 1 drawing is converted on the way in (`from` becomes `a`, `to` becomes `b`, geometry is dropped), so everything that worked before still works. Every answer now says `"version": 2` and each pipe result carries a `direction` field.

This is the "front door" step only. The engine does not yet work out flow direction by itself (that is P2-T3). Until then it is an interim bridge: a pipe with an open end is reported as `pipe_open_end`, and otherwise end `a` is treated as the upstream end, exactly like v1. So a v2 drawing whose pipes are drawn "backwards" is still refused for now. The list of error codes grows from 20 to 23 (`pipe_open_end`, `junction_dead_end`, `direction_conflict`); the last two are only defined here and start being produced in P2-T3.

## Run it on the Mac

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_e5aa2506
cargo test --workspace            # expect 224 passed, 0 failed
FLUID_ADDR=127.0.0.1:18080 cargo run -p fluid-api    # leave running in one terminal
```

## Manual checks (second terminal)

1. `curl -s localhost:18080/api/v1/health` gives `{"status":"ok","engine_version":"0.1.0","schema_version":2}`.
2. `curl -s --data-binary @schema/examples/valid/ac5-parallel-coils.json localhost:18080/api/v1/calculate` (an old v1 file): `"version":2`, `"status":"ok"`, boiler flow about 8153.8 lb/hr, every pipe `"direction":"a_to_b"`.
3. Same with `schema/examples/v2/valid/ac5-parallel-coils.json`: identical numbers.
4. `schema/examples/v2/engine-invalid/open-end.json`: `"status":"invalid"` and one error `pipe_open_end` on pipe `P2`, field `b`.
5. `schema/examples/v2/invalid/null-end.json`: HTTP 422 with a message naming `pipes[1].b`.
6. `schema/examples/v2/valid/ac5-backwards.json`: `invalid` with `invalid_port`. This is expected now and gets fixed by P2-T3.

Stop the server with Ctrl-C.

## Files worth reading, in order

1. `engine/src/model.rs`: the new v2 types at the top; `pub mod v1` at the bottom holds the old types and the v1 to v2 conversion.
2. `engine/src/lib.rs`: `parse_system` (reads `version` first and picks v1 or v2) and the interim `calculate` bridge.
3. `engine/src/result.rs`: 26 issue codes, `Direction`, `PipeResult.direction`, results always version 2.
4. `api/src/lib.rs`: one line, health reports `schema_version` 2.
5. `engine/tests/contract.rs`: the new tests at the bottom (v2 fixtures against the schema, version handling, code list, result schema).
6. `api/tests/http.rs`: v1 and v2 requests through the real HTTP router.
7. `engine/src/validate.rs`, `engine/src/solve.rs`: only import paths changed (and solve.rs sets `direction`). The numerics are untouched.

## Known limits and not tested

- No direction solving yet (P2-T3). Backwards-drawn v2 pipes, `direction_conflict` and `junction_dead_end` are not produced yet; the other engine-invalid fixtures just come back `invalid` with v1-style codes.
- Messages for some v1-core errors still use v1 wording apart from the end names (`a`/`b` instead of `from`/`to`).
- Running the old `release/v1` UI against this API was reasoned from its source (it ignores the result `version` and the new field), not run in a browser by me; the tester does this.
- The JSON path for a bad value inside a component is `components[0]` (not deeper), as in v1.
- I touched a few files beyond the card's list, all mechanical: `validate.rs`, `solve.rs` (imports), `README.md` and `docs/SCHEMA.md` (health value, status text), and the v1 import path in older engine tests.

## Round 1 fix
The version check now reads only the first JSON value, so a valid v1 document followed by extra text is still treated as v1 and reports "trailing input at `.`" instead of a misleading "unknown field `from`" error. Tests now check this through the public API for v1 and v2. Earlier wording about the browser v1 check and "no CI" is historical: the reviewer ran the browser case, and CI is judged on the final head. Suite is now 224 tests.
