# fluid

A web-based hydronic system design tool: draw a boiler or chiller system with
coils on a snapping grid, press **Calculate**, and a Rust calculation engine
returns mass flow (lb/hr), GPM and temperatures for every component and pipe.
Water only, US units, runs entirely on your machine.

- [docs/OWNER_GUIDE.md](docs/OWNER_GUIDE.md): the full guide (install, the
  step-by-step AC5 example, reading results and errors, data and reset,
  troubleshooting, v1 limitations, SPEC traceability table). Start here.
- [SPEC.md](SPEC.md): the product spec.
- [docs/PLAN.md](docs/PLAN.md): architecture and implementation plan.
- [docs/SCHEMA.md](docs/SCHEMA.md): the JSON contract between the UI and the engine.

## Quickstart

Prerequisites: Git, Rust via [rustup](https://rustup.rs) (the toolchain pinned
in `rust-toolchain.toml` installs automatically on the first `cargo` run), and
Node 24 LTS with npm. Rust also needs a C linker:

- **macOS:** Xcode Command Line Tools: run `xcode-select --install` once.
- **Windows:** Visual Studio C++ Build Tools (MSVC): install "Build Tools for
  Visual Studio" and tick **Desktop development with C++**. Use PowerShell.
- **Linux:** a C compiler, e.g. `sudo apt install build-essential`.

Commands below are shell-neutral (one per line, no `&&`) unless a macOS/Linux
(bash/zsh) and a Windows (PowerShell) variant are shown.

**Windows PowerShell:** type `npm.cmd` wherever this README says `npm`
(`npm.cmd ci`, `npm.cmd run dev`, `npm.cmd test`, and so on). Bare `npm` runs
`npm.ps1`, which the default execution policy blocks. You do not need to change
the policy.

```
git clone https://github.com/jwiens-agent/fluid.git
cd fluid
cd ui
npm ci
cd ..
```

Then start the two halves, each in its own terminal, both opened in the
`fluid/` folder:

```
# terminal 1: engine API on http://127.0.0.1:8080
cargo run -p fluid-api
```

```
# terminal 2: UI on http://localhost:5173 (proxies /api to the engine)
cd ui
npm run dev
```

Check the connection. Plain `curl` is `Invoke-WebRequest` in Windows
PowerShell 5.1, so use `curl.exe` there:

```bash
# macOS / Linux (bash, zsh)
curl http://localhost:5173/api/v1/health
```

```powershell
# Windows (PowerShell)
curl.exe http://localhost:5173/api/v1/health
```

Expected: `{"status":"ok","engine_version":"0.1.0","schema_version":2}`. Then open
<http://localhost:5173>. The first `cargo run` compiles the
dependencies and takes a few minutes. The first calculation to try is the
boiler with three parallel coils in section 4 of the owner guide.

**Different engine port** (default 8080): set `FLUID_ADDR` for the engine and
`FLUID_API_URL` for the UI.

```bash
# macOS / Linux (bash, zsh)
FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api
# in the second terminal:
cd ui
FLUID_API_URL=http://127.0.0.1:9000 npm run dev
```

```powershell
# Windows (PowerShell)
$env:FLUID_ADDR="127.0.0.1:9000"; cargo run -p fluid-api
# in the second terminal:
cd ui
$env:FLUID_API_URL="http://127.0.0.1:9000"; npm.cmd run dev
```

In Windows `cmd`, put `set FLUID_ADDR=127.0.0.1:9000` on its own line first.

Your drawing is saved automatically in the browser (`localStorage`, key
`fluid.drawing.v2`). **New drawing** in the toolbar clears it. (Phase 2 work in
progress: `main` is not owner-usable until wave 5 of `docs/PLAN.md` lands. Keep
using `release/v1` until then.)

## Tests and lint (same as CI)

From the repo root:

```
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: 196 Rust tests pass.

```
cd ui
npm run lint
npm run typecheck
npm test
npm run build
cd ..
```

Expected: 296 UI tests pass (21 files). The last line returns to the repo root.

The `portability` workflow (`.github/workflows/portability.yml`) runs on every
code PR on real macOS and Windows runners. On both it runs `cargo test`,
`npm ci`, `npm test` and `npm run build` (`npm.cmd` in Windows PowerShell 5.1),
then starts the engine on a changed port (9000) and the UI against it and checks
the health endpoint. `cargo fmt`, `cargo clippy`, `npm run lint` and
`npm run typecheck` run only in the Linux `ci` job.

## Status

v1 is complete (tasks T1 to T13 in [docs/PLAN.md](docs/PLAN.md) section 11).
Known limits and the v1.1 ideas are listed in section 10 of the owner guide.
