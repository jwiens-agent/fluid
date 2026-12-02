# T2 Owner guide: system description schema and contract

Card t_5ea4cedb. Branch `wt/t_5ea4cedb`. Approval needed before merge: this task fixes the contract between the UI and the engine.

## What changed and why

T2 defines the one document the UI sends to the engine (the *system description*) and the one document the engine sends back (the *calculation result*), and makes both sides prove they agree.

- Two JSON Schema files in `schema/` are the contract. They are language-neutral and readable.
- Fifteen example files in `schema/examples/` (6 valid systems, 9 invalid ones) plus 3 example results. Both the Rust engine tests and the TypeScript UI tests run every one, so if either side drifts from the schema a test fails.
- Rust types in the engine (`model.rs` for the request, `result.rs` for the response and the 23 issue codes) and matching TypeScript types in the UI.
- `parse_system` and `calculate_json` now work. A structurally broken document gives one `schema_violation` error that names the JSON path (or the document root `.`). Structural means: not JSON; anything after the document other than whitespace (trailing text, a second JSON value); a JSON array where an object is required (for example `position: [100, 200]`); an explicit `null` for `name` or `port` (leave them out instead); a missing, mistyped or unknown field; an unknown component type; a non-integral `version` such as `1.5` or `"1"`. `version` is read as a signed 64-bit integer: `1.0` counts as 1, and `2` or `-1` parse and are left for validation (T4) to report as `unsupported_version`. `calculate` is still a placeholder that answers "The solver is not implemented yet." until task T6.
- `docs/SCHEMA.md` is the plain description of every field, unit, port rule, result field, GPM basis, issue code and tolerance.

Decisions worth your eye (all follow `docs/PLAN.md` section 2, and none changes SPEC):

1. The schema is slightly *stricter* than the parser. For example a coil with `dt_f: 0` fails the schema but parses, so the engine can report it as a per-object error later (this is what the PLAN specifies for "value" errors).
2. `from.port` may only be `out` and `to.port` may only be `in` in the schema. That is how `pipe-from-in-port.json` is rejected by the schema while still parsing in the engine.
3. `name` is allowed on components, junctions and pipes (PLAN says "optional display label"; I applied it to all three).
4. `components`, `nodes` and `pipes` are all required (an empty `nodes` list is fine).
5. In the result schema, `errors[].code` accepts only the 20 error codes and `warnings[].code` only the 3 warning codes. `status: ok` forces empty `errors`, and `invalid` forces empty `results` and at least one error.

## Run it on the Mac

```bash
git fetch origin && git checkout wt/t_5ea4cedb && git pull
cd ui && npm ci && cd ..
cargo test --workspace            # expect 38 tests pass (32 contract + 3 round-1 tester + 1 round-2 tester + 2 api)
cd ui && npm test && cd ..        # expect 37 tests pass
```

For the full CI-equivalent check: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings`, then in `ui/`: `npm run lint && npm run typecheck && npm run build`.

## Manual checks

1. Run `cargo test -p fluid-engine --test contract -- --nocapture`. Expect `32 passed`.
2. Open `schema/examples/results/ac5.result.json`. Expect boiler B1 at 8151.102 lb/hr, 16.7734 GPM, return 164.6938 F, load 125000. Those are the independent IAPWS-95 numbers from PLAN section 5 (I regenerated them with the Appendix A script, `iapws` 1.5.5).
3. In `schema/examples/valid/ac5-parallel-coils.json` change one coil `"dt_f"` to `0`, then run `cargo test -p fluid-engine --test contract`. Expect `every_valid_fixture_passes_schema_and_parses` to fail. Undo with `git checkout schema/examples/valid/ac5-parallel-coils.json` (only that one file).
4. Open `docs/SCHEMA.md` section 3 and compare the 23-row code table with PLAN section 2.5. They should match.
5. Optional: try a broken document. Take the document `{"version":1,"components":[{"id":"B1","type":"valve","position":{"x":0,"y":0},"parameters":{}}],"nodes":[],"pipes":[]}` and pass it to `fluid_engine::parse_system` in a scratch test. Expect `schema_violation` with "unknown variant `valve`".
6. Parser strictness: run `cargo test -p fluid-engine --test contract`. Expect `32 passed`, including `end_of_input_*`, `syntax_errors_carry_a_path`, `arrays_are_not_accepted_for_object_shaped_types`, `enum_fields_accept_only_strings`, `explicit_null_is_not_the_same_as_omission` and `version_*`. Trailing text or a second JSON value, an array for an object, `name: null` and `version` 1.5 or "1" are all rejected with one `schema_violation`; `version` 1.0, -1 and 2 parse.
7. String-only enums (round 2): run `cargo test -p fluid-engine --test contract enum_fields_accept_only_strings`. Expect `1 passed`. A port written as `{"out":null}` or `0`, or a coil mode written as `{"heating":null}`, is rejected with one `schema_violation`, the same as the schema does.

## Files worth reading in the diff, in order

1. `docs/SCHEMA.md`: the contract in plain language. Start here.
2. `schema/system-description.v1.schema.json`: the request schema.
3. `schema/calculation-result.v1.schema.json`: the response schema (issue code lists, status rules).
4. `schema/examples/valid/ac5-parallel-coils.json` and `schema/examples/results/ac5.result.json`: the acceptance case, input and expected output.
5. `engine/src/model.rs`: the request types. Note how component `type` is an internally tagged enum so unknown fields are still rejected.
6. `engine/src/result.rs`: `IssueCode` (23 codes), `Issue`, `CalculationResult` and its two constructors.
7. `engine/src/lib.rs`: `parse_system`, the `calculate` stub, `calculate_json`.
8. `engine/tests/contract.rs`: fixtures × schema × parser, round trip, issue code list.
9. `ui/src/model/schema.ts` and `ui/src/model/schema.test.ts`: TS mirror types and the ajv test over the same fixtures.

## Known limits, and what was not tested

- The JSON path for an unknown field inside `parameters` points at the component (for example `components[0]`), not `components[0].parameters`. The message still names the field (`unknown field flow_gpm`). This comes from how serde decodes internally tagged enums. Documented in `docs/SCHEMA.md`.
- The schema cannot check that ids are unique across the three arrays, or that a pipe's endpoint exists. Those are engine validation (task T4: `duplicate_id`, `unknown_reference`).
- `calculate` returns only the placeholder error until T6. The result fixtures show the intended shape, but nothing in T2 computes them. The `ac5.result.json` numbers come from the independent reference script, not from the engine.
- The README is not updated: it is outside T2's allowed file list, and nothing a user runs has changed. T13 owns the final README.
- No new dependencies were added (`Cargo.toml`, `Cargo.lock`, `package.json` untouched).
- `version` is read as a double (as in JavaScript and Ajv), so a spelling that rounds to an integer is that integer (`1.0000000000000001` is `1`). The `i64` range check applies after rounding: `9223372036854775807.0` is a `schema_violation`, `-9223372036854775809` rounds to `i64::MIN` and later gives `unsupported_version`.
- Not tested: HTTP behaviour (task T7) and any UI drawing behaviour (T8 onwards).
- Environment note: I built with Rust 1.100.1 (the pinned toolchain) on Linux/arm64 in a container. I did not run on macOS; CI runs on ubuntu-latest.
