# TEST_REPORT: T1 repo scaffold and CI

Tester: `tester`  
PR: https://github.com/jwiens-agent/fluid/pull/3  
Head before tester test/report commit: `595c6d716105aced640103769bb969ba10f07d5a`

## Status

Round 1 rework (developer) supersedes the stale counts and the "CI pending"
statements below, which described the earlier head `595c6d7`. Current
evidence: Rust 1.100.1 (`rust-toolchain.toml`); `cargo fmt --all --check`,
`cargo clippy --workspace --all-targets -- -D warnings` and
`cargo test --workspace` pass (**2 Rust tests**); in `ui/`, Vitest 5.1.2:
lint, typecheck, build pass and `npm test` reports **6 tests in 2 files**;
`npm audit` reports 0 vulnerabilities. The live proxy check
(`curl http://localhost:5173/api/v1/health` through Vite to the Rust API)
returned `{"status":"ok"}`, HTTP 200. `cargo tree --locked -p fluid-engine
-e all` shows no axum or tokio. CI (`ci`) result for the final head is
recorded on the PR; the tester re-verifies it. Docs-only PRs are skipped by
`paths-ignore`, and CI does not run the proxy check or `cargo tree`.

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
| AC1: Rust formatting, clippy, and workspace tests | PASS (round 1, Rust 1.100.1) | fmt, clippy `-D warnings` and `cargo test --workspace` exit 0; 2 Rust tests pass. (Original tester run: blocked, no cargo in that sandbox.) |
| AC2: UI install, lint, typecheck, test, build | PASS (round 1) | `npm ci`, lint, typecheck, `npm test` (2 files, 6 tests) and build exit 0; `npm audit` 0 vulnerabilities. |
| AC3: API through Vite dev proxy | PASS (round 1, live) | Config test passes; developer ran API and Vite and `curl http://localhost:5173/api/v1/health` returned `{"status":"ok"}` (HTTP 200). |
| AC4: workflow shape and live CI run | PASS by static inspection; final-head `ci` result recorded on the PR | The workflow has the required triggers, paths-ignore, concurrency, permissions, single 10-minute `ci` job, ordered commands, cache config, and no `toolchain:` override. |
| AC5: engine has no axum/tokio dependency | PASS (round 1) | `cargo tree --locked -p fluid-engine -e all` has no axum or tokio (manual check; CI does not run it). |

## Commands run

```text
cd ui && npm test -- --run src/scaffold.contract.test.ts
# PASS: 1 file, 3 tests passed

cd ui && npm run lint && npm run typecheck && npm test && npm run build
# PASS (round 1): lint exit 0; typecheck exit 0; Vitest 5.1.2, 2 files /
# 6 tests passed; Vite build ok; npm audit: found 0 vulnerabilities.

cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
# PASS (round 1, Rust 1.100.1): 2 Rust tests passed.
```

## Full-suite result

Round 1: `cargo test --workspace && (cd ui && npm test)` reports **8 passed,
0 failed** (2 Rust + 6 UI). The final GitHub Actions `ci` job must be green
on the exact final PR head before approval; its result is on the PR.

## Acceptance-criterion coverage

- AC1: passed locally on Rust 1.100.1 and covered by the CI commands.
- AC2: covered and passed locally.
- AC3: proxy configuration test passes and the live proxy check returned
  `{"status":"ok"}`.
- AC4: all YAML bullets checked statically; final-head `ci` result is on
  the PR.
- AC5: `cargo tree` checked manually (CI does not run it).

No acceptance criterion is unrepresented.

## Handoff discrepancies / unclear items (original round, resolved)

1. The handoff said Cargo auto-installs the pinned toolchain; the original
   tester sandbox had neither `cargo` nor `rustup`. Resolved by running the
   Rust steps with Rust 1.100.1 installed from the official distribution.
2. The handoff's expected test total was stale; it now lists 2 Rust and 6
   UI tests.
3. Developer head `595c6d7` had no Actions run because it used `[skip ci]`.
   Round 1 pushes do not use `[skip ci]`.
