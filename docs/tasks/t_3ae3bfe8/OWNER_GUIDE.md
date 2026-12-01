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
- **CI** (`.github/workflows/ci.yml`) that runs on every pull request:
  Rust format/lint/test, then the UI's lint/typecheck/test/build.
- The dev-time plumbing: the UI's Vite dev server proxies `/api/*` requests
  to the Rust server so the browser never needs CORS.

Why this shape: every later task (T2–T13) edits files that already exist
here (see `docs/PLAN.md` section 7), so parallel tasks never collide by
both creating the same file.

## How to run it on the Mac

Prerequisites: Rust via [rustup](https://rustup.rs) (the pinned toolchain
in `rust-toolchain.toml`, version 1.85.1 with rustfmt+clippy, installs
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
italic grey placeholder text in the canvas area and the three side-panel
sections (Inspector / JSON view / Issues panel). That greyed-out,
unstyled look is expected — this task is plumbing, not the drawing tool.

## Step-by-step manual checks

1. **Health check through the proxy.** With both servers running (above),
   run `curl http://localhost:5173/api/v1/health`.
   **Expected:** `{"status":"ok"}` — this proves the browser-facing Vite
   server successfully proxied the request to the separate Rust process.
2. **UI shell renders.** Load `http://localhost:5173` in a browser.
   **Expected:** a one-line header "fluid" with a disabled Calculate
   button and a "Drawing menu placeholder (T11)" button; the main area
   shows "Palette placeholder (T9)" and "Canvas placeholder (T9)"; the
   right-hand panel shows "Inspector placeholder (T10)", "JSON view
   placeholder (T10)" and "Issues panel placeholder (T12)".
3. **Engine crate has no web dependency.** Run `cargo tree -p
   fluid-engine` in the repo root. **Expected:** the dependency tree
   lists only `serde`, `serde_json`, `serde_path_to_error` and their own
   sub-dependencies — no `axum`, no `tokio` anywhere.
4. **Full automated checks pass.** Run the commands under "Tests and
   lint" in `README.md`. **Expected:** every command exits 0, ending
   with `cargo test --workspace` reporting 1 passed test (the API health
   route) and `npm test` reporting 1 passed test (the App shell).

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
- CI was not run from this draft PR before handoff (Actions minutes are a
  limited budget); all five acceptance criteria were verified locally with
  the exact commands CI runs, plus a locally-run AC3 proxy check. The
  tester's own push will trigger the real CI run on this branch's head.
- `ui/package-lock.json` pulls fresh npm registry metadata at review time;
  if a transitive dependency publishes a breaking patch between now and
  the tester's `npm ci`, that is outside this task's control — flag it as
  a new finding rather than assuming this task is broken.
