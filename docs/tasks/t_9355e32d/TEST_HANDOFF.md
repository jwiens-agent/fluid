# Test handoff t_9355e32d: macOS/Windows docs + portability workflow

Branch `wt/t_9355e32d`. No app code changed. You have Linux only, so cases 1 and 2 are checked from the GitHub run logs.

## Setup
```
git fetch origin
git checkout wt/t_9355e32d
gh pr list --head wt/t_9355e32d
gh run list --branch wt/t_9355e32d --workflow portability
```
Use the run on the exact head commit (`git rev-parse HEAD`).

## Cases
1. **Portability green on both OSes (permanent-check criterion).** Run `gh run view <run-id>`. Expected: jobs `portability (macos)` and `portability (windows)` both succeeded, and `ci` succeeded on the same head. Per-job durations are in the PR body.
2. **Logs show the documented commands.** `gh run view <run-id> --log`.
   - macOS: steps `cargo test`, `ui install, test, build` (`npm ci`, `npm test`, `npm run build`), and the start step with lines `attempt N: {"status":"ok",...}`.
   - Windows: the two `shell: powershell` steps print `$PSVersionTable` with Major 5, Minor 1. The start step runs `$env:FLUID_ADDR="127.0.0.1:9000"; Start-Process cargo ...`, `$env:FLUID_API_URL=...`, `curl.exe -s http://localhost:5173/api/v1/health` and an `attempt N: {"status":"ok",...}` line.
3. **Docs match workflow.** Compare README "Quickstart" and "Different engine port" with `.github/workflows/portability.yml`. Each Windows command in the docs is run by the workflow in the same form (`$env:...; cargo run -p fluid-api`, `curl.exe`, one command per line). The bash form (`FLUID_ADDR=... cargo run -p fluid-api`, `FLUID_API_URL=... npm run dev`, `curl`) is run on macOS. Note: the workflow uses the 9000 port with the UI proxy, which is the documented port-change path.
4. **Docs scope.** `git diff main --stat` shows only README.md, docs/OWNER_GUIDE.md, docs/PLAN.md, the new workflow and docs/tasks/t_9355e32d/. `.github/workflows/ci.yml` unchanged. No `&&` left in command blocks of README.md or OWNER_GUIDE.md section 2, 3 and 8 (`grep -n '&&' README.md docs/OWNER_GUIDE.md` shows only prose, a troubleshooting row, and the nvm/preview rows).
5. **Bash path on fresh clone under $HOME.**
```
cd $HOME && rm -rf fluid-fresh && git clone -b wt/t_9355e32d https://github.com/jwiens-agent/fluid.git fluid-fresh
cd fluid-fresh
cd ui
npm ci
cd ..
cargo test --workspace
```
   Expected: 196 Rust tests pass. Then `cd ui`, `npm test` (296 pass, 21 files), `npm run build`. Start `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api` in one terminal and `cd ui` then `FLUID_API_URL=http://127.0.0.1:9000 npm run dev` in another; `curl http://localhost:5173/api/v1/health` returns `{"status":"ok","engine_version":"0.1.0","schema_version":1}`.

## Edge cases
- A Markdown-only PR must not trigger `portability` (paths-ignore, same as ci).
- `workflow_dispatch` is available for portability.
- PLAN section 9 still states ci.yml has one job, Linux only, and describes portability as a separate workflow.

Full suite: `cargo test --workspace` (196 pass) and `cd ui` then `npm test` (296 pass).

## Round 1 changes (architect decision on PR #16)
- Windows PowerShell 5.1 step in `portability.yml` now runs `npm.cmd ci`, `npm.cmd test`, `npm.cmd run build` (with `$LASTEXITCODE` checks). In the Windows job log confirm those three commands ran and passed (macOS still uses bare `npm`).
- README and docs/OWNER_GUIDE.md: a Windows PowerShell note to type `npm.cmd`; the PowerShell port-change blocks use `npm.cmd run dev`; new troubleshooting row for `npm.ps1 cannot be loaded`; 504 preview recovery and nvm rows split into one command per line with the Windows alternative.
- README "portability" paragraph states exactly what runs on macOS/Windows and that fmt/clippy/lint/typecheck run only in Linux `ci`.
- Helper script `bash tests/portability/check_docs_vs_workflow.sh` now has 25 checks; expected: all PASS, exit 0.
- Re-verify on the new exact head: `ci`, `portability (macos)`, `portability (windows)` all green; replace the final-head placeholder in TEST_REPORT.md with that evidence.
