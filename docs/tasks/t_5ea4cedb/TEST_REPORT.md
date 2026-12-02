# T2 Tester report: system description schema and contract

Card: `t_5ea4cedb`  
PR: https://github.com/jwiens-agent/fluid/pull/5  
Reviewed head before tester commit: `8197b6ef3e0d18a90a42d1099dcff13a3b04787d`

## Acceptance-criterion coverage

| Criterion | Automated evidence | Result |
|---|---|---|
| AC1: every valid fixture validates in Rust and TS and parses | `every_valid_fixture_passes_schema_and_parses`, serde round-trip test, and parameterized `valid/*` AJV tests | PASS (Rust evidenced by PR CI; TS executed locally) |
| AC2: every invalid fixture fails both schemas; structural parse failures include paths; value fixtures parse | Rust invalid-fixture, structural-path, and value-parse tests; parameterized `invalid/*` AJV tests | PASS (Rust evidenced by PR CI; TS executed locally) |
| AC3: result fixtures and Rust-built result validate | Rust result fixture / built-result tests; TS `results/*` AJV tests; tester regression for missing pipe `temp_f` and extra issue property | PASS (Rust evidenced by PR CI; TS executed locally) |
| AC4: all 23 `IssueCode` strings are exact snake case | Rust all-code list and schema/severity parity tests; TS code-array/schema-enum parity tests | PASS (Rust evidenced by PR CI; TS executed locally) |
| AC5: `docs/SCHEMA.md` documents every contract field and required topics | Manual comparison of both schemas with `docs/SCHEMA.md`: request/result fields, units, port rules, GPM basis, 23-code table, and tolerance table | PASS |

Uncovered acceptance criteria: **none**.

## Added tester regression

- `ui/src/model/schema.tester.test.ts` verifies Ajv rejects a pipe result missing required `temp_f` and an error issue with an undeclared property. It passed as a focused test and in the UI suite.

## Commands and results

```text
cd ui && npm ci
npx vitest run src/model/schema.tester.test.ts       # 1 passed
npm run lint                                         # passed
npm run typecheck                                    # passed
npm test                                              # 5 files / 37 tests passed
npm run build                                         # passed
```

The exact full-suite command from the handoff was attempted at the worktree root:

```text
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

It could not run in this tester container because `cargo` and `rustup` are absent (`bash: cargo: command not found`, exit 127). This is an environment limitation, not a test failure. The developer's pre-tester GitHub `ci` run on the reviewed head was green and includes the Rust suite; the tester commit will trigger and wait for a new full CI run before final verdict.

## Additional checks

- `git diff --check ea63b44...HEAD` passed.
- Changed-file inspection found no changes to T3-owned `engine/src/units.rs`, `engine/src/water.rs`, or `engine/tests/water.rs`, and no manifest/lockfile changes.
- Optional mutation check was not run: the terminal guard rejected the temporary heredoc-based mutation command in this headless review environment. Existing contract mutation coverage remains exercised by the normal schema tests.

## Handoff clarity

The handoff was otherwise accurate and reproducible. It stated 36 UI tests; adding the tester regression changes the final total to 37, and both `TEST_HANDOFF.md` and `OWNER_GUIDE.md` were updated in the same tester commit. The PR body must likewise report 37 UI tests at the final head.
