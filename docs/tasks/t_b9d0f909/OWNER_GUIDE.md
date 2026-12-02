# T7: Engine HTTP API (owner guide)

## What changed and why
The engine now has its HTTP door. `POST /api/v1/calculate` takes a system description as the request body, hands the text to the engine's `calculate_json`, and returns the result as JSON. Whatever goes wrong, the body has the same shape (`CalculationResult`), so the UI needs one code path:

| Situation | Status |
|---|---|
| Valid or domain-invalid system (e.g. dT = 0, wrong version) | 200, `status` ok or invalid |
| Not JSON, unknown field, wrong type | 422, one `schema_violation` naming the JSON path |
| Body larger than 1 MB | 413, one `schema_violation` |

`GET /api/v1/health` now returns real JSON: `{"status":"ok","engine_version":"0.1.0","schema_version":1}`. The server address comes from `FLUID_ADDR` (default `127.0.0.1:8080`) and is printed at startup. There is no calculation code in `api/`. The solver is still a stub (T6), so valid systems currently come back as `invalid` with an `internal_error`; the API simply relays that.

## Run it on the Mac
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_b9d0f909
cargo run -p fluid-api                         # prints: fluid-api listening on 127.0.0.1:8080
FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api
```
## Manual checks
1. Start the server, open http://127.0.0.1:8080/api/v1/health in a browser. Expect the JSON above.
2. `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api`: startup line shows port 9000 and health answers there.
3. POST a fixture: `curl -i -X POST --data-binary @schema/examples/valid/single-loop.json http://127.0.0.1:8080/api/v1/calculate`. Expect 200 and a JSON body (an `internal_error` until T6).
4. POST garbage: `curl -i -X POST -d '{oops' http://127.0.0.1:8080/api/v1/calculate`. Expect 422 and a message containing ``at `.` `` (never `?`). Nested: `{"components":[{oops` reports `components[0]`.
5. Tests: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`. Expect 64 passed (api 11, engine 53).

## Files to read, in order
1. `api/src/lib.rs`: the whole feature (router, handler, status mapping, 1 MB limit).
2. `api/tests/http.rs`: the 8 tests covering acceptance criteria 1-3.
3. `api/Cargo.toml` / `Cargo.lock`: one dev-dependency added (see below).

## Known limits
- The live-binary check (AC4) is complete: the tester and reviewer ran the real binary (default `127.0.0.1:8080`, `FLUID_ADDR` override, invalid address). Default bind was verified manually; the override and invalid-address cases are automated.
- `serde_json` was added as a dev-dependency of `fluid-api` (tests only; already in the lockfile) because the health test must parse JSON. This bends the "no new dependencies, edit only api/src and api/tests/http.rs" instruction; flagged for the reviewer.
- `engine_version` reports the api crate's version, which equals the engine's (0.1.0) but is not read from the engine crate.
- A body that cannot be read for another reason gets 400 with the same shape (not in the plan's table).

Kanban card: t_b9d0f909
