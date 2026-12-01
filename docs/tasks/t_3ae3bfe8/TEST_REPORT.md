# TEST_REPORT: T1 repo scaffold and CI

Tester: `tester`  
PR: https://github.com/jwiens-agent/fluid/pull/3  
Head before tester test/report commit: `595c6d716105aced640103769bb969ba10f07d5a`

## Automated tests added

- `ui/src/scaffold.contract.test.ts`
  - checks the Vite `/api` proxy's `FLUID_API_URL` override, loopback default,
    and `changeOrigin` setting;
  - checks the Node 24 pin, all required UI verification scripts, and the
    jsdom/ResizeObserver/DOMMatrix test setup.
- Existing regression test retained: `api/tests/scaffold_contract.rs` checks
  that CI obtains the Rust toolchain from the repository pin without
  duplicating a version in workflow YAML.

## Cases and results

| Case | Result | Evidence |
|---|---|---|
| AC1: Rust formatting, clippy, and workspace tests | BLOCKED locally; CI pending | `cargo` and `rustup` are absent in this sandbox. The exact commands are covered by the PR CI job. |
| AC2: UI install, lint, typecheck, test, build | PASS | `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` all exited 0. Full Vitest suite: 2 files, 4 tests passed. |
| AC3: API through Vite dev proxy | COVERED by configuration test; BLOCKED for live execution locally | The added test checks the proxy configuration and passed. The two-server `curl` cannot run without Cargo to start the API. |
| AC4: workflow shape and live CI run | PASS by static inspection; live CI PENDING | The corrected workflow has the required triggers, paths-ignore, concurrency, permissions, single 10-minute `ci` job, ordered commands, cache config, and no `toolchain:` override. |
| AC5: engine has no axum/tokio dependency | STATIC PASS; command BLOCKED locally | `engine/Cargo.toml` has only serde/serde_json/serde_path_to_error normal dependencies. Definitive `cargo tree` awaits CI. |

## Commands run

```text
cd ui && npm test -- --run src/scaffold.contract.test.ts
# PASS: 1 file, 3 tests passed

cd ui && npm run lint && npm run typecheck && npm test && npm run build
# PASS: lint exit 0; typecheck exit 0; Vitest 2 files / 4 tests passed;
# Vite built dist/ in 251 ms.

command -v cargo; command -v rustup
# Neither command is available in this sandbox.
```

## Full-suite result

The locally runnable UI suite is green: **3 passed, 0 failed**. The requested
combined suite (`cargo test --workspace && (cd ui && npm test)`) cannot run
locally because no Cargo/Rustup toolchain exists in the sandbox. The final
GitHub Actions `ci` job must supply the Rust full-suite evidence and be green
on the exact final PR head before approval.

## Acceptance-criterion coverage

- AC1: covered by CI commands; not locally executable.
- AC2: covered and passed locally.
- AC3: proxy configuration is covered; live API-to-Vite proxy remains
  dependent on an available Rust toolchain/manual run.
- AC4: all YAML bullets checked statically; final-head CI pending.
- AC5: dependency manifest checked statically; definitive `cargo tree`
  remains dependent on CI.

No acceptance criterion is unrepresented; AC1, AC3, and AC5 require the
final CI/manual environment for complete execution evidence.

## Handoff discrepancies / unclear items

1. The handoff says Cargo will automatically install the pinned toolchain, but
   this sandbox has neither `cargo` nor `rustup`; its Rust and live-proxy steps
   cannot be followed locally without a project-provided toolchain runner.
2. The handoff's expected total of two tests is stale: this tester contract
   test raises the UI count to three total tests across the UI/API suites
   before CI's Rust count is considered.
3. Developer head `595c6d7` had no Actions run because it used `[skip ci]`.
   This tester push intentionally does **not** use `[skip ci]` and must produce
   the required green `ci` run on the final head.
