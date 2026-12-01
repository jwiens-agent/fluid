# TEST_HANDOFF: T1 repo scaffold and CI

Branch: `wt/t_3ae3bfe8`. Card: t_3ae3bfe8 ("T1: Repo scaffold and CI",
**OWNER APPROVAL BEFORE MERGE**).

## Setup (exactly as typed)

```bash
git clone <repo-url> fluid
cd fluid
git checkout wt/t_3ae3bfe8
```

Rust: install via [rustup](https://rustup.rs) if not already present —
the pinned toolchain (1.100.1, with rustfmt + clippy) in
`rust-toolchain.toml` installs itself automatically the first time you
run any `cargo` command in the repo.

Node: 24 LTS with npm (`ui/.nvmrc` pins the version; `nvm use` if you use
nvm — any reasonably recent Node that supports Vite 6/React 18 will also
work for local verification, CI itself pins Node from `.nvmrc`).

## Test cases

### 1. Rust fmt/clippy/test (AC1)

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

**Expected:** all three exit 0. `cargo test --workspace` prints `test
result: ok. 1 passed; 0 failed; ...` for `api/tests/http.rs`
(`health_route_returns_ok`) and 1 passed for `api/tests/scaffold_contract.rs`
(CI reads the toolchain from `rust-toolchain.toml`), and `0 passed` (no
failures) for the other binaries (`fluid_api` unit tests x2, `fluid_engine`
unit tests, doc-tests) — 0 tests there is correct, there is no logic yet to
test. `rustc --version` inside the repo must print `1.100.1`. Cargo prints
`unused_dependencies` manifest warnings for scaffold dependencies; they are
expected and are not clippy failures.
**Covers:** AC1.

### 2. UI lint/typecheck/test/build (AC2)

```bash
cd ui
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

**Expected:** all five exit 0. `npm test` output includes `Test Files  2
passed (2)` and `Tests  6 passed (6)` (`src/App.test.tsx` 3 tests:
three tabs render with Inspector selected, switching tabs shows one panel at
a time, default shell; `src/scaffold.contract.test.ts` 3 tests). `npm run
build` ends with `✓ built in <time>` and a `dist/` directory containing
`index.html` and `assets/*.js`/`*.css`. Also run `npm audit`: **Expected**
`found 0 vulnerabilities` (0 critical, 0 high). `npm ls vitest` shows
`vitest@5.1.2`.
**Covers:** AC2.

### 3. Dev proxy end to end (AC3)

In one terminal:
```bash
cargo run -p fluid-api
```
Wait for `fluid-api listening on 127.0.0.1:8080`. In a second terminal:
```bash
cd ui && npm run dev
```
Wait for `Local: http://localhost:5173/` (or `127.0.0.1:5173`). Then, in
a third terminal:
```bash
curl http://localhost:5173/api/v1/health
```
**Expected:** `{"status":"ok"}`.
**Covers:** AC3.

Stop both servers afterwards (Ctrl-C in each terminal, or `pkill -f
fluid-api` / `pkill -f vite`).

### 4. CI workflow shape (AC4)

Open `.github/workflows/ci.yml` and check against `docs/PLAN.md` section
9, item by item:
- Triggers are `pull_request` and `workflow_dispatch` only (no `push`, no
  `schedule`).
- `paths-ignore: ['**/*.md', 'docs/**']` is present under `pull_request`.
- `concurrency.group` is `ci-${{ github.event.pull_request.number ||
  github.ref }}` with `cancel-in-progress: true`.
- `permissions: contents: read` at the top level.
- Exactly one job, named `ci`, `runs-on: ubuntu-latest`, `timeout-minutes:
  10`. No matrix.
- Step order: checkout, Rust toolchain (reads the pin from
  `rust-toolchain.toml`), `Swatinem/rust-cache`, `actions/setup-node` with
  `node-version-file: ui/.nvmrc` and `cache-dependency-path:
  ui/package-lock.json`, then `cargo fmt --all --check`, `cargo clippy
  --workspace --all-targets -- -D warnings`, `cargo test --workspace`,
  then in `ui/`: `npm ci`, `npm run lint`, `npm run typecheck`, `npm
  test`, `npm run build`.
Then check the **Actions tab on the PR** (push to this branch to trigger
it, since `paths-ignore` skips doc-only changes but this branch has real
code changes): the `ci` job should be green and finish in well under 10
minutes.
**Covers:** AC4. (This criterion explicitly says "the tester checks each
bullet" — it's a by-hand review of the YAML plus one real green run.)

### 5. Engine has no web dependency (AC5)

```bash
cargo tree --locked -p fluid-engine
```
**Expected:** `serde`, `serde_json`, `serde_path_to_error` as normal
dependencies, plus a `[dev-dependencies]` section with `jsonschema`
(test-only), and their transitive dependencies. Grep for the negative case
(all edge kinds):
```bash
cargo tree --locked -p fluid-engine -e all | grep -iE "axum|tokio"
```
**Expected:** no output (no match), confirming no axum/tokio in the
engine crate's dependency graph.
**Covers:** AC5.

## Edge cases / failure paths to check

- **Wrong Rust version:** if `rustc --version` doesn't match
  `rust-toolchain.toml` (1.100.1), `cargo` should auto-install the pinned
  version via rustup rather than silently using whatever is on `PATH`.
- **Port already in use:** if 8080 or 5173 is taken, `fluid-api` panics
  with a clear "failed to bind" message, and Vite picks the next free
  port and prints it — either way nothing silently hangs.
- **`FLUID_ADDR` override:** `FLUID_ADDR=127.0.0.1:9000 cargo run -p
  fluid-api` should bind 9000 instead and print it in the startup log.
- **CI on a docs-only diff:** a PR touching only `*.md` or `docs/**`
  does not trigger the `ci` workflow (`paths-ignore`, by design, section
  9). Because this PR also changes code, CI does run on it. CI runs the
  Rust and UI commands only: the live proxy check and `cargo tree` are
  manual.
- **Tabs:** in the browser (or the tests), only one of the Inspector, JSON
  and Issues panels is mounted at a time; Inspector is the default.

## Full suite / expected pass count

```bash
cargo test --workspace && (cd ui && npm test)
```
Expected total: **8 passing tests**, 0 failing: **2 Rust**
(`health_route_returns_ok` and the `scaffold_contract` test in `fluid-api`)
and **6 UI** (2 files: `App.test.tsx` 3, `scaffold.contract.test.ts` 3).
Everything else in this task is lint/format/build/typecheck checks (no
additional unit tests expected at this stage — the engine and most UI
modules are intentionally unimplemented stubs for later tasks).
