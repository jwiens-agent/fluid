# fluid

A web-based hydronic system design tool: draw a chiller/boiler/coil system on
a snapping grid, and a Rust calculation engine computes flow rates and
temperatures. See [SPEC.md](SPEC.md) for the product spec and
[docs/PLAN.md](docs/PLAN.md) for the implementation plan.

## Quickstart

Prerequisites: Rust via [rustup](https://rustup.rs) (the pinned toolchain in
`rust-toolchain.toml` installs automatically), Node 24 LTS with npm.

```bash
# terminal 1: engine API on http://127.0.0.1:8080
cargo run -p fluid-api            # FLUID_ADDR=127.0.0.1:9000 to change

# terminal 2: UI on http://localhost:5173 (proxies /api to the engine)
cd ui && npm ci && npm run dev    # FLUID_API_URL=http://127.0.0.1:9000 if the API port changed
```

## Tests and lint (same as CI)

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
cd ui && npm run lint && npm run typecheck && npm test && npm run build
```

## Status

This is the T1 repo scaffold: workspace layout, module stubs, CI, and a
placeholder UI shell. See `docs/PLAN.md` section 11 for the full task list.