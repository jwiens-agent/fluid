# Test report t_9355e32d: macOS/Windows docs + portability workflow

Tester environment: Linux only. Dev head under test: `109de42`. PR: https://github.com/jwiens-agent/fluid/pull/16

## Cases

| # | Case | Result |
|---|------|--------|
| 1 | Portability run 46864742787 on exact head 109de42: jobs `portability (macos)` and `portability (windows)` both success; `ci` success on same head (`gh pr view 16 --json statusCheckRollup`) | PASS |
| 2a | Logs, Windows: both `shell: powershell` steps print `$PSVersionTable` 5.1.26100.33822; `$env:FLUID_ADDR="127.0.0.1:9000"; Start-Process cargo ...`, `$env:FLUID_API_URL=...`, `curl.exe -s http://localhost:5173/api/v1/health` ran; `attempt 7: {"status":"ok","engine_version":"0.1.0","schema_version":1}`; UI 21 files passed, build ok | PASS |
| 2b | Logs, macOS: `cargo test`, UI 21 files passed, build ok, `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api` + `FLUID_API_URL=... npm run dev`, `attempt 9: {"status":"ok",...}` | PASS |
| 3 | Docs match workflow (bash and PowerShell forms identical, `curl.exe`, no `&&` chains); automated: `tests/portability/check_docs_vs_workflow.sh`, 22 checks | PASS (22/22) |
| 4 | Scope: only README, OWNER_GUIDE, PLAN, new workflow, docs/tasks; ci.yml unchanged; PLAN s9 note present | PASS |
| 5 | Fresh clone under $HOME (`/root/fluid-fresh-*`) at 109de42 following README: `npm ci` ok, `cargo test --workspace` 196 passed / 0 failed, `npm test` 21 files / 296 passed, `npm run build` ok; engine on `FLUID_ADDR=127.0.0.1:9000` + UI with `FLUID_API_URL`, health via the UI proxy returned `{"status":"ok","engine_version":"0.1.0","schema_version":1}` on first attempt | PASS |
| 6 | Edge: paths-ignore `**/*.md`, `docs/**` and `workflow_dispatch` present in workflow (static check only; a markdown-only push was not made) | PASS (static) |

## Commands
```
bash tests/portability/check_docs_vs_workflow.sh
gh run view 46864742787 --log   (grepped for attempt/PSVersion/test counts)
cargo test --workspace; cd ui; npm ci; npm test; npm run build   (fresh clone)
FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api + FLUID_API_URL=... npm run dev, GET /api/v1/health
```

## Full suite
Rust 196 passed, 0 failed. UI 296 passed (21 files). Both reproduced locally by the tester (the dev did not run them locally).

## CI
See the final section appended after the CI wait on the pushed head.

## Acceptance criteria
All covered by cases above. Uncovered: none. Not verifiable from Linux: that the Windows/macOS docs commands work in an interactive shell; evidence is the runner logs only (the workflow uses `Start-Process`, the docs use the foreground `cargo run`, which is plainly equivalent).

## Handoff notes
- The card body (one-off triggers) was overridden by the owner comment (permanent check); handoff and workflow follow the comment, which is fine.
- The tester's new script touches `tests/`, so this push re-triggers `portability` (not covered by paths-ignore). Expected.
- Environment note: `/tmp` in the sandbox is a 512M tmpfs and filled up; unrelated to the code.

## Round 1 re-verification (dev head 629ac86)
- PASS `bash tests/portability/check_docs_vs_workflow.sh`: 25/25 PASS (includes npm.cmd pwsh-step patterns, no bare `npm ci` in pwsh step, OWNER_GUIDE npm.cmd note, ci.yml unchanged vs main, no app code changed).
- PASS Diff 6eaeb39..629ac86 reviewed against required changes 1-6: npm.cmd note in README and OWNER_GUIDE and in PowerShell cells; workflow uses `npm.cmd ci/test/run build` with `$LASTEXITCODE` checks; 504 row and nvm row split (Windows alternative, nvm-windows does not read .nvmrc); README states exact portability scope and that fmt/clippy/lint/typecheck are Linux-only; task OWNER_GUIDE check 2 uses a third terminal; PR body has a Verification section with run ids/durations and labels 109de42 as earlier.
- PASS Windows PS 5.1 log (run 46869232965, job 143418671659): `npm.cmd ci` (added 298 packages), `npm.cmd test` (vitest 21 files, 296 passed), `npm.cmd run build` (built in 1.45s) ran; each followed by the `$LASTEXITCODE` check.
- CI on 629ac86 (dev head): ci 40s success; portability (macos) 1m49s success; portability (windows) 1m49s success.
- Full Rust/UI suites not rerun: the diff since the last full run touches only docs, portability.yml and the helper script (verified by the script's app-code check).

## Final head CI
See the checks listed below, filled in after the CI wait on the pushed head.

## Round 1 re-verification (dev head 629ac86)
- PASS `bash tests/portability/check_docs_vs_workflow.sh`: 25/25 PASS (npm.cmd pwsh-step patterns, no bare `npm ci` in pwsh step, OWNER_GUIDE npm.cmd note, ci.yml unchanged vs main, no app code changed).
- PASS Diff 6eaeb39..629ac86 checked against required changes 1-6: npm.cmd note and PowerShell cells in README and OWNER_GUIDE; workflow uses `npm.cmd ci/test/run build` with `$LASTEXITCODE` checks; 504 and nvm rows split (Windows alternative, nvm-windows does not read .nvmrc); README states exact portability scope and Linux-only fmt/clippy/lint/typecheck; task OWNER_GUIDE check 2 uses a third terminal; PR body has Verification section with run ids and durations, 109de42 labelled earlier.
- PASS Windows PS 5.1 log (run 46869232965, job 143418671659): `npm.cmd ci` (298 packages), `npm.cmd test` (vitest 21 files, 296 tests passed), `npm.cmd run build` (built in 1.45s), each followed by the `$LASTEXITCODE` check.
- CI on dev head 629ac86: ci 40s success; portability (macos) 1m49s success; portability (windows) 1m49s success.
- Full Rust/UI suites not rerun: the diff since the last full run touches only docs, portability.yml and the helper script.

## Final head CI
The tester push adds only this report; CI results for that head are in the verdict.
