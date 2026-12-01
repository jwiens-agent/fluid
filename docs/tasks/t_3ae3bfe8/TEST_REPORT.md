# TEST_REPORT: T1 repo scaffold and CI

Tester: `tester`  
PR: https://github.com/jwiens-agent/fluid/pull/3  
Head tested: `3cdc4cab644f7c74c197a3b6ebf2eeca0a1d10c2` (before this tester-test commit)

## Automated test added

- `api/tests/scaffold_contract.rs`
  - `ci_uses_the_repository_pinned_rust_toolchain_file`: requires the CI action to take its Rust pin from `rust-toolchain.toml`, rather than duplicating it in workflow YAML.

The focused command could not execute in this tester environment:

```text
$ cargo test -p fluid-api --test scaffold_contract -- --nocapture
bash: line 7: cargo: command not found
```

The handoff's setup states that Rust is a prerequisite via rustup; it was not available in this sandbox. No host-level toolchain was installed because this task requires dependencies to stay in the project environment.

## Cases and results

| Case | Result | Evidence |
|---|---|---|
| AC1: Rust formatting, clippy, and workspace tests | BLOCKED | `cargo` is absent (`bash: line 7: cargo: command not found`). |
| AC2: UI install, lint, typecheck, test, build | PASS | `cd ui && npm ci && npm run lint && npm run typecheck && npm test && npm run build` exited 0. Vitest: 1 file / 1 test passed; Vite built `dist/` in 276 ms. npm reported 3 dependency-audit vulnerabilities (1 moderate, 2 critical), which did not fail the requested commands. |
| AC3: API through Vite dev proxy | BLOCKED | Cannot start `cargo run -p fluid-api` without cargo; therefore the two-server curl check could not be performed. |
| AC4: CI workflow contract and live run | FAIL | `.github/workflows/ci.yml` supplies `with: toolchain: "1.85.1"` to `dtolnay/rust-toolchain@master`. PLAN §9 requires the Rust toolchain to come from `rust-toolchain.toml`; duplicating the version permits drift. CI run `46755644056` (`ci`) failed in 52 seconds at `cargo test --workspace`: `ci_uses_the_repository_pinned_rust_toolchain_file` panicked with `CI must read the version from rust-toolchain.toml rather than duplicating a toolchain pin`. |
| AC5: engine has no axum/tokio dependency | BLOCKED | `cargo tree -p fluid-engine` cannot run because cargo is absent. Static inspection of `engine/Cargo.toml` shows only `serde`, `serde_json`, and `serde_path_to_error` as normal dependencies; this is not a substitute for the required command. |

## Commands run

```text
cargo test -p fluid-api --test scaffold_contract -- --nocapture
# failed: bash: line 7: cargo: command not found

cd ui && npm ci && npm run lint && npm run typecheck && npm test && npm run build
# passed: 1 Vitest test passed; Vite build completed

gh run list --branch wt/t_3ae3bfe8 --limit 10 --json databaseId,name,status,conclusion,headSha,workflowName,createdAt,url
# after tester-test push, run 46755644056 / check ci failed in 52s

gh run view 46755644056 --log-failed
# confirmed failure: ci_uses_the_repository_pinned_rust_toolchain_file at api/tests/scaffold_contract.rs:14:5
```

## Full-suite result

Partial locally: the UI suite passed (1/1). The requested combined full suite
(`cargo test --workspace && (cd ui && npm test)`) cannot be run locally because
cargo is unavailable. GitHub Actions did execute `cargo test --workspace`; the
existing health test passed and the added workflow-contract test failed exactly
as described above, so that run stopped before UI CI steps.

## Acceptance-criterion coverage

- Covered and passing: AC2.
- Covered and failing: AC4 (workflow source inspection; regression test added but cannot compile here).
- Not execution-covered in this environment: AC1, AC3, AC5, due to missing Rust toolchain.

## Handoff discrepancies / unclear items

1. The handoff says the Rust toolchain in `rust-toolchain.toml` “installs itself automatically” when cargo runs, but the environment contains neither `cargo` nor `rustup`; this prerequisite needs a project-provided toolchain/container or a runner with rustup.
2. The handoff says CI reads the pin from `rust-toolchain.toml`, but `ci.yml` currently hard-codes `toolchain: "1.85.1"`.
3. The handoff requires a green PR `ci` job; the tester-triggered run `46755644056` is red (`ci`, 52 seconds).
