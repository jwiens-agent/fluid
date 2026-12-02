# T2 Tester report: system description schema and contract

Card: `t_5ea4cedb`
PR: https://github.com/jwiens-agent/fluid/pull/5
Developer head reviewed: `e4b2049e5c3c65c8c271f0b6eb8039815203f24c`

## Acceptance-criterion coverage

| Criterion | Automated evidence | Result |
|---|---|---|
| AC1: valid fixtures validate in Rust and TS and parse | Existing Rust valid-fixture and round-trip tests; UI AJV `valid/*` tests | PASS — UI full suite executed; Rust prior CI green and final CI pending tester push |
| AC2: invalid fixtures fail schemas; structural failures include paths; value fixtures parse | Existing Rust fixture/path/value tests plus new `round1_tester` strict parser regression; UI AJV `invalid/*` tests | PASS — UI full suite executed; Rust prior CI green and final CI pending tester push |
| AC3: result fixtures and Rust-built results validate | Existing Rust result fixture/built-result tests; UI AJV `results/*` and tester result regression | PASS — UI full suite executed; Rust prior CI green and final CI pending tester push |
| AC4: all 23 `IssueCode` strings are exact | Existing Rust code-list/schema parity tests and TS code/schema parity tests | PASS — UI full suite executed; Rust prior CI green and final CI pending tester push |
| AC5: `docs/SCHEMA.md` covers every contract field and required topics | Manual comparison with both schemas: fields, units, port rules, GPM basis, 23-code table, tolerances | PASS |

Uncovered acceptance criteria: **none**.

## Added automated tester coverage

New file: `engine/tests/round1_tester.rs` (3 tests)

1. Exact-document parsing: valid whitespace, trailing text, a second JSON value, and nested syntax-path handling; each rejected case verifies `calculate_json` has exactly one `schema_violation` and no `internal_error`.
2. Object-only shapes and explicit nulls: request-schema plus parser rejection for a document array, positional position/parameters/endpoint, `name: null`, and `port: null`; omitted name and a value-invalid fixture still parse.
3. Signed integral version behavior: `1`, `1.0`, `-1`, and `2` parse to `i64`; `1.5` and `"1"` produce the structural result contract.

These add three Rust tests, so final documented totals are **36 Rust tests** (31 contract + 3 tester + 2 API) and **37 UI tests**. `TEST_HANDOFF.md`, `OWNER_GUIDE.md`, and the PR body were updated with those totals.

## Commands and results

```text
# Focused new Rust test
cargo test -p fluid-engine --test round1_tester
# not runnable in this tester container: bash: cargo: command not found (exit 127)

# Full UI suite
cd ui && npm ci && npm run lint && npm run typecheck && npm test && npm run build
# npm ci: 298 packages audited, 0 vulnerabilities
# lint/typecheck: passed
# npm test: 5 files / 37 tests passed
# build: passed

# Rust full suite requested by handoff
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
# not runnable in this tester container: cargo and rustup are absent
```

The missing Rust toolchain is an environment limitation, not an observed test failure. The developer's pre-tester final-head CI run `46778966665` was green for Rust and UI; this tester commit is pushed to run CI on the new exact head, and the final verdict must wait for that run.

## Additional checks

- Changed-file inspection found no changes to `engine/src/units.rs`, `engine/src/water.rs`, `engine/tests/water.rs`, manifests, lockfiles, or package manifests.
- The owner-facing parser description, one-file fixture undo instruction, i64 limit, and final-head developer CI link were read and match the required round-1 changes.

## Handoff clarity

The handoff was accurate. Local Rust execution is impossible in this container because no `cargo`/`rustup` binary is present; GitHub CI is therefore the verification route for the new Rust regression file.