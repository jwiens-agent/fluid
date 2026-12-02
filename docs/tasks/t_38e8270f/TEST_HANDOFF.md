# TEST_HANDOFF: T13 Owner guide and final docs

Card: t_38e8270f. Branch: `wt/t_38e8270f`. PLAN section 11, T13. Base: main at 222d16b (T1 to T12).

## What changed

- `docs/OWNER_GUIDE.md` (new): prerequisites, install, start, AC5 step by step, results, errors, storage and reset, tests, troubleshooting, v1 limitations (PLAN 4.6 table, out-of-scope list, the architect's v1.1 seed note from PR #13), SPEC AC1-AC9 traceability table.
- `README.md`: final quickstart.
- `ui/package.json` + `ui/package-lock.json`: `ajv` moved from `devDependencies` to `dependencies`, same version `^8.17.1` (lock resolves 8.20.0 as before). The only non-doc change. Scope exception granted on the card. The lock diff is the move plus removal of `"dev": true` on ajv and its four sub-dependencies (fast-deep-equal, fast-uri, json-schema-traverse, require-from-string). No other package changed.
- This card's `OWNER_GUIDE.md` and this file.

Because `ui/` changed, CI runs on this PR. The `ci` run on the final head must be green.

## Test case 1: SPEC AC9 owner guide check on a fresh clone (the main check)

Follow the documents literally, with no other knowledge. Record every command and any deviation. Any command that does not run as written is a failure.

1. Clone into a new directory under `$HOME` (not /tmp). The guide's clone command fetches `main`, which has no T13 yet, so check out the branch right after cloning (this is the only step that is not in the guide, because the guide describes the merged state):

   ```bash
   cd $HOME && git clone https://github.com/jwiens-agent/fluid.git fluid-t13-check
   cd fluid-t13-check && git checkout wt/t_38e8270f
   ```

2. Open `README.md` and `docs/OWNER_GUIDE.md` and, from "Install" onward, run each command exactly as written, in order: `cd ui && npm ci && cd ..`; `cargo run -p fluid-api` (terminal 1); `cd ui && npm run dev` (terminal 2); `curl http://localhost:5173/api/v1/health`.
   - Expect the health JSON `{"status":"ok","engine_version":"0.1.0","schema_version":1}`.
   - If port 5173 or 8080 is busy on the test machine, use the guide's troubleshooting rows and note it as an environment deviation, not a doc failure. (Vite prints the port it picked.)
3. Reach a calculated AC5 drawing in headless Chromium (Playwright in /tmp, as on T12, against the real engine; `docs/tasks/t_337da523/tester/browser-check.mjs` is a reference script). Two routes, do both if you can:
   - **Route A, hand-drawn** (guide section 4.1 to 4.4): click the palette, set the inputs, drag the eight pipes, click Calculate. The guide's object ids (`B1`, `C1`..`C3`, `J1`, `J2`) must match what the app creates, in that creation order.
   - **Route B, the shortcut** (guide section 4, "Shortcut"): `localStorage.setItem('fluid.drawing.v1', String.raw\`...\`)` with the contents of `schema/examples/valid/ac5-parallel-coils.json`, reload, Calculate.
4. Expected on the calculated drawing (guide section 5; within 0.5% of the oracle, temperatures to 0.1 F): status `Calculated`; C1 about 2,995 lb/hr (real engine 2,996), 6.16 GPM (6.17), 180.0 → 160.0 F; C2 2,662, 5.48, 180.0 → 165.0; C3 2,495, 5.13, 180.0 → 170.0; boiler about 8,151 (real 8,154) lb/hr, 16.77 (16.78) GPM, 164.7 → 180.0 F, load 125,000 BTU/hr in the Inspector; pipe labels `180.0 F` on supply pipes and `164.7 F` on return pipes. **Junctions show mass flow and temperature only, no GPM.** Report your deviations.
5. Section 6 walkthrough: delete one pipe leaving a coil, Calculate. Expect status `1 error — see the Issues tab`, a red outline on that coil only, hover message, Issues tab line that selects the coil when clicked.
6. Section 6 banner: stop the engine, Calculate. Expect exactly ``Engine not reachable — start it with `cargo run -p fluid-api` ``. Restart the engine, Calculate: banner gone.
7. Section 7: reload the page after drawing (wait 1 s): drawing persists. **New drawing** + OK: canvas empty, `localStorage.getItem('fluid.drawing.v1')` is the empty document. `localStorage.removeItem('fluid.drawing.v1')` + reload: empty canvas.
8. Section 8 commands (below) run as written and give the stated counts.
9. Section 9: spot-check two troubleshooting rows: start a second engine while the first runs (expect `failed to bind 127.0.0.1:8080: Address already in use`); `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api` plus `FLUID_API_URL=http://127.0.0.1:9000 npm run dev` works.

Covers: SPEC AC9 (owner guide), PLAN T13 criteria "tester follows the guide on a fresh clone and reaches a calculated AC5 drawing" and "every command runs as written".

## Test case 2: traceability table covers AC1-AC9

Read guide section 11. Expect one row each for AC1 to AC9, each naming test files that exist (`ls` each path) and, where the criterion is visual, a manual step that exists in the guide. Spot-check three rows by running the named file: for example `cd ui && npx vitest run src/storage/persistence.test.tsx`, `cargo test -p fluid-engine --test mixing`, `cargo test -p fluid-engine --test acceptance -- --nocapture`.

## Test case 3: required content

Check `docs/OWNER_GUIDE.md` contains: the sentence that junctions show mass flow and mixed temperature only (no GPM) in sections 5 and 10; the PLAN 4.6 table (10 rows) in section 10; the out-of-scope list; the v1.1 design note (clamped seed, series conflicts judged after convergence, 240 F boiler example) in section 10.

## Test case 4: the ajv move

```bash
git diff origin/main...HEAD -- ui/package.json
```

Expect exactly: `"ajv": "^8.17.1"` removed from `devDependencies` and added to `dependencies`, no version change. In `ui/package-lock.json`, `packages["node_modules/ajv"]` has no `"dev": true`, and `git diff --stat origin/main...HEAD -- ui` lists only `package.json` and `package-lock.json`. `cd ui && npm ci --omit=dev && ls node_modules/ajv/package.json` succeeds (ajv is installed in a production install). Run `npm ci` again afterwards to get dev tools back.

## Full suite and expected counts

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace   # 196 passed, 0 failed
cd ui && npm run lint && npm run typecheck && npm test && npm run build                                      # 296 passed (21 files)
```

(Developer's run on this branch: both as above. No test was added; the change is docs plus a dependency-section move.)

## Edge cases

- The guide says `cd ui && npm ci && cd ..` once under Install; terminal 2 later runs `cd ui && npm run dev` from the repo root. Check no step starts from the wrong directory.
- localStorage is per address: a drawing made at `localhost:5173` is not visible at `localhost:4173`. The guide says so.
- The Vite `504 Outdated Optimize Dep` quirk may appear in a fresh headless Chromium. The guide's troubleshooting gives the preview-server fallback; using it is not a failure.
- Final head must have a green `ci` run (the PR touches `ui/`, so CI is not skipped). All commits on this branch are without `[skip ci]`.
