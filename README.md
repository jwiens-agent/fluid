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
Node 24 LTS with npm.

```bash
git clone https://github.com/jwiens-agent/fluid.git
cd fluid
cd ui && npm ci && cd ..
```

Then start the two halves, each in its own terminal, both in the `fluid/`
folder:

```bash
# terminal 1: engine API on http://127.0.0.1:8080
cargo run -p fluid-api            # FLUID_ADDR=127.0.0.1:9000 to change
```

```bash
# terminal 2: UI on http://localhost:5173 (proxies /api to the engine)
cd ui && npm run dev              # FLUID_API_URL=http://127.0.0.1:9000 if the engine port changed
```

Check the connection with `curl http://localhost:5173/api/v1/health`
(expected: `{"status":"ok","engine_version":"0.1.0","schema_version":1}`),
then open <http://localhost:5173>. The first `cargo run` compiles the
dependencies and takes a few minutes. The first calculation to try is the
boiler with three parallel coils in section 4 of the owner guide.

Your drawing is saved automatically in the browser (`localStorage`, key
`fluid.drawing.v1`). **New drawing** in the toolbar clears it.

## Tests and lint (same as CI)

From the repo root:

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

Expected: 196 Rust tests pass.

```bash
cd ui && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: 296 UI tests pass (21 files). Run `cd ..` afterwards to return to the
repo root.

## Status

v1 is complete (tasks T1 to T13 in [docs/PLAN.md](docs/PLAN.md) section 11).
Known limits and the v1.1 ideas are listed in section 10 of the owner guide.
