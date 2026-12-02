# Owner guide: macOS and Windows startup instructions + portability check

## What changed and why
The docs said fluid works on macOS, Linux and Windows, but it had only been run on Linux. The docs now list what each OS needs (Xcode Command Line Tools on macOS, Visual Studio C++ Build Tools on Windows), avoid `&&` chains (they break in Windows PowerShell 5.1), show PowerShell variants for environment variables (`$env:FLUID_ADDR=...`) and `curl.exe`, and add troubleshooting rows. A new workflow, `.github/workflows/portability.yml`, now runs the documented commands on real macOS and Windows runners on every code PR, next to the existing Linux `ci`. No app code changed.

## How to look at it
- Read the "Quickstart" in `README.md` on GitHub.
- Open the PR's Checks tab: `ci`, `portability (macos)` and `portability (windows)` should all be green.
- Open the Windows job log and find the two steps that say PowerShell 5.1 and the line `attempt N: {"status":"ok",...}`.

## Manual checks
1. Mac: `cd fluid`, then `cd ui`, `npm ci`, `cd ..`, `cargo run -p fluid-api`. Expected: `fluid-api listening on 127.0.0.1:8080`.
2. Second terminal: `cd ui`, `npm run dev` (Windows PowerShell: `npm.cmd run dev`). Leave both servers running and open a third terminal; there run `curl http://localhost:5173/api/v1/health` (`curl.exe` in Windows PowerShell). Expected: `{"status":"ok",...}`.
3. Port change: `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api`, and `FLUID_API_URL=http://127.0.0.1:9000 npm run dev` in `ui`. Health check still says ok.
4. On a Windows machine (optional): same with the PowerShell lines from the README.

## Files worth reading, in order
1. `.github/workflows/portability.yml`: the new macOS and Windows jobs.
2. `README.md`: Quickstart and tests sections, per-OS prerequisites.
3. `docs/OWNER_GUIDE.md`: sections 1 to 3, 8, and the troubleshooting table.
4. `docs/PLAN.md`: section 8 prerequisites and the section 9 note about the portability workflow.

## Limits
- fmt, clippy and lint are not repeated on macOS and Windows (`ci` covers them).
- Only the PowerShell 5.1 and pwsh paths are verified on Windows; `cmd` instructions are documented but not run.
- Browser use on macOS/Windows is not tested; the check goes as far as the UI dev server proxy health check.
