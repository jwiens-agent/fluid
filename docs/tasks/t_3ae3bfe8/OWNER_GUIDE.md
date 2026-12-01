# OWNER_GUIDE: T1 repo scaffold and CI

## What changed and why

This is the very first task on the `fluid` repo (task T1 from `docs/PLAN.md`
section 11). It lays the foundation everyone else builds on:

- A Rust **Cargo workspace** with two crates: `fluid-engine` (a pure
  calculation library, no HTTP/UI knowledge) and `fluid-api` (a thin axum
  HTTP server wrapping it). Right now the engine only has stub files with
  doc comments — the real math lands in later tasks (T2–T6). The API only
  has a health-check route.
- A **Vite + React + TypeScript** single-page app in `ui/`, with a minimal
  shell (toolbar, canvas area, side panel) that mounts a labelled
  placeholder for every piece of UI the plan calls for (Canvas, Palette,
  Inspector, JSON view, Issues panel, etc.). Nothing draws or calculates
  yet — this task only proves the toolchain and wiring work.
- **CI** (`.github/workflows/ci.yml`) that runs on pull requests that change
  code: Rust format/lint/test, then the UI's install/lint/typecheck/test/build.
  Pull requests that change only Markdown files or `docs/**` are skipped
  (`paths-ignore`). CI does not run the live proxy check or `cargo tree`;
  those are manual checks below.
- The right-hand panel is a tab control, **Inspector | JSON | Issues**, with
  Inspector selected by default and one panel shown at a time.
- Toolchain: Rust **1.100.1** (the stable release current at scaffold time,
  PLAN D17) and Vitest **5.1.2** (`npm audit` in `ui/` reports 0
  vulnerabilities; the earlier Vitest 3 had two critical findings).
- The dev-time plumbing: the UI's Vite dev server proxies `/api/*` requests
  to the Rust server so the browser never needs CORS.

Why this shape: every later task (T2–T13) edits files that already exist
here (see `docs/PLAN.md` section 7), so parallel tasks never collide by
both creating the same file.

## How to run it on the Mac

Prerequisites: Rust via [rustup](https://rustup.rs) (the pinned toolchain
in `rust-toolchain.toml`, version 1.100.1 with rustfmt+clippy, installs
itself the first time you run `cargo` in the repo), and Node 24 LTS with
npm (`ui/.nvmrc` pins the version; use `nvm use` if you have nvm).

```bash
git clone <repo> && cd fluid
git checkout wt/t_3ae3bfe8   # this task's branch

# terminal 1: the Rust engine API
cargo run -p fluid-api
# → "fluid-api listening on 127.0.0.1:8080"

# terminal 2: the UI dev server
cd ui
npm ci
npm run dev
# → "Local: http://127.0.0.1:5173/"
```

Open `http://localhost:5173` in a browser. You'll see a plain page with a
toolbar saying "fluid", a disabled "Calculate" placeholder button, and
italic grey placeholder text in the canvas area, plus a side panel with
three tabs (Inspector / JSON / Issues). That greyed-out, mostly unstyled
look is expected — this task is plumbing, not the drawing tool.

## Step-by-step manual checks

1. **Health check through the proxy.** With both servers running (above),
   run `curl http://localhost:5173/api/v1/health`.
   **Expected:** `{"status":"ok"}` — this proves the browser-facing Vite
   server successfully proxied the request to the separate Rust process.
2. **UI shell renders.** Load `http://localhost:5173` in a browser.
   **Expected:** a one-line header "fluid" with a disabled Calculate
   button and the non-interactive text "Drawing menu placeholder (T11)"
   (a plain `div`, not a button); the main area shows "Palette
   placeholder (T9)" and "Canvas placeholder (T9)"; the right-hand panel
   shows the tabs Inspector, JSON, Issues with Inspector selected and
   "Inspector placeholder (T10)" below.
3. **Tabs switch.** Click **JSON**, then **Issues**, then **Inspector**.
   **Expected:** exactly one panel is visible each time: "JSON view
   placeholder (T10)", then "Issues panel placeholder (T12)", then
   "Inspector placeholder (T10)" again.
4. **Engine crate has no web dependency.** Run
   `cargo tree --locked -p fluid-engine` in the repo root. **Expected:** the
   normal tree lists only `serde`, `serde_json`, `serde_path_to_error`, and
   a `[dev-dependencies]` section with `jsonschema` (test-only) — no `axum`,
   no `tokio` anywhere. `cargo tree --locked -p fluid-engine -e all | grep -iE
   "axum|tokio"` prints nothing.
5. **Full automated checks pass.** Run the commands under "Tests and
   lint" in `README.md`. **Expected:** every command exits 0;
   `cargo test --workspace` reports 2 passed tests (the API health route
   and the CI toolchain contract test) and `npm test` reports 6 passed tests
   in 2 files (3 App shell/tab tests, 3 scaffold contract tests).
   `npm audit` in `ui/` reports `found 0 vulnerabilities`.

## Files worth reading, in order

1. `docs/PLAN.md` (already on `main`) — the full plan this task
   implements; section 7 (repo layout) and section 11 T1 (acceptance
   criteria) are the ones this task is graded against.
2. `Cargo.toml`, `rust-toolchain.toml` — the workspace definition and the
   pinned Rust version.
3. `engine/src/lib.rs` — the module declarations and the three public
   stub functions (`parse_system`, `calculate`, `calculate_json`) that
   later tasks fill in.
4. `engine/src/*.rs` (the other nine files) — one-paragraph doc-comment
   stubs, no logic yet.
5. `api/src/lib.rs`, `api/src/main.rs`, `api/tests/http.rs` — the health
   route, its test, and the `FLUID_ADDR`-configurable binary.
6. `ui/package.json`, `ui/vite.config.ts` — scripts, dependencies and the
   dev-server `/api` proxy + Vitest config.
7. `ui/src/App.tsx` — the shell layout and where every placeholder
   component is mounted.
8. `ui/src/App.test.tsx` — the smoke test asserting the shell renders.
9. The rest of `ui/src/**` — one small stub file per module named in
   `docs/PLAN.md` section 7 (canvas, inspector, json, storage, api,
   results, model, store). Each has a one-paragraph doc comment saying
   which later task implements it.
10. `.github/workflows/ci.yml` — the CI job.

## Known limits / not tested here

- No real drawing, calculation, persistence or validation exists yet —
  every placeholder literally says "placeholder (T<n>)" naming the task
  that will replace it. That is intentional for T1.
- No browser end-to-end (Playwright) tests run in CI, by design (plan
  section 9) — manual browser checks are the tester's job for canvas-heavy
  tasks later (T9, T12, T13), not this one.
- The final head of this round was pushed without `[skip ci]`, so the `ci`
  job runs on it; see the PR for the run result. The live proxy check
  (`curl` through Vite) and `cargo tree` are manual and are not part of CI;
  the developer ran both locally on Rust 1.100.1 (health returned
  `{"status":"ok"}`, HTTP 200; no axum/tokio in the engine tree).
- `npm ci` installs exactly the versions in `ui/package-lock.json`; it does
  not resolve newer transitive releases. Versions only change when someone
  regenerates the lockfile.
- Vitest 5 no longer pulls in Node type declarations implicitly, so
  `ui/tsconfig.app.json` now lists `"node"` in `types` (the contract test uses
  `node:fs`), and `ui/src/test/setup.ts` unmounts rendered trees after each
  test (needed because `globals: false` disables automatic cleanup).
- The `Cargo.lock` entries for `uuid` (now 1.29.3) and `idna_adapter` (now
  1.2.2, which brings in the ICU crates) were un-pinned from the old 1.85.1
  downgrades.
