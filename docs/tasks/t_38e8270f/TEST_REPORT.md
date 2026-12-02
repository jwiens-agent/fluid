# TEST_REPORT: T13 Owner guide and final docs

PR #15, branch `wt/t_38e8270f`, head under test 611c66d (developer). Tester files: this report and `tester/guide-check.mjs`, `tester/guide-check2.mjs`.

## Case 1: SPEC AC9 fresh-clone walkthrough: PASS

Fresh clone into `$HOME/fluid-t13-check` (not /tmp), then `git checkout wt/t_38e8270f` (the only step not in the guide, as the handoff says). Commands, in the guide's order:

| Step | Command | Result |
|---|---|---|
| Install | `cd ui && npm ci && cd ..` | OK, 0 vulnerabilities (npm prints an `install-scripts` warning for esbuild; harmless, UI works) |
| Engine | `cargo run -p fluid-api` | **Deviation (environment):** the shared sandbox already had another task's engine on 8080, so it printed `failed to bind 127.0.0.1:8080: Address already in use`. This is exactly the guide's first troubleshooting row. |
| Engine, workaround | `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api` | `fluid-api listening on 127.0.0.1:9000` |
| UI | `cd ui && FLUID_API_URL=http://127.0.0.1:9000 npm run dev` | Vite ready on 5173 (the guide's troubleshooting form) |
| Health | `curl http://localhost:5173/api/v1/health` | `{"status":"ok","engine_version":"0.1.0","schema_version":1}`. Another task's Vite also sat on `0.0.0.0:5173`, so I used the IPv6 address `http://[::1]:5173` (my server) for the browser. Environment only. |

No documented command failed. The 8080 and 5173 conflicts came from other tasks sharing the sandbox, and the guide's troubleshooting rows handled both.

Real Chromium 1255 headless via Playwright in /tmp/pw (`tester/guide-check.mjs`), real engine on 9000:

- **Route A, hand-drawn**: palette clicks created ids B1, C1, C2, C3, J1, J2 in that order (matches the guide). I dragged the objects apart, set coil load and dT from the guide table, and drew all 8 pipes by dragging dot to dot (every drag added exactly one pipe). The JSON tab shows `B1.out>J1, J1>C1.in, J1>C2.in, J1>C3.in, C1.out>J2, C2.out>J2, C3.out>J2, J2>B1.in`. Calculate gave `Calculated`.
- **Route B, localStorage shortcut**: `localStorage.setItem('fluid.drawing.v1', <ac5 json>)`, reload, Calculate gave the same numbers.
- Results (identical on both routes): C1 2,996 lb/hr, 6.17 GPM, 180.0 to 160.0 F; C2 2,662, 5.48, 180.0 to 165.0; C3 2,495, 5.13, 180.0 to 170.0; boiler 8,154 lb/hr, 16.78 GPM, 164.7 to 180.0 F, load 125,000 BTU/hr in the Inspector. All within 0.5% of the oracle. J1 shows `8,154 lb/hr | 180.0 F` and J2 `8,154 lb/hr | 164.7 F`, with **no GPM**. 8 pipe labels, for example `8,154 lb/hr · 16.78 GPM · 180.0 F` and `8,154 lb/hr · 16.69 GPM · 164.7 F`. Script: 27/27 checks passed.

## Case 1b: sections 6, 7 and 9: PASS (`tester/guide-check2.mjs`, 9/9)

- Deleted one pipe at a coil: status `1 error — see the Issues tab`, only C2 outlined red, tooltip "Coil C2: the `out` port has no pipe. Connect a pipe to it, or delete the component.", the Issues line selects C2 on click.
- Reload after 1 s: drawing persists (6 nodes, 7 pipes). **New drawing** + OK: empty canvas, stored value `{"version":1,"components":[],"nodes":[],"pipes":[]}`. `localStorage.removeItem` + reload: empty.
- Engine killed (my own PID only): banner is exactly ``Engine not reachable — start it with `cargo run -p fluid-api` ``. After restart, Calculate gives `Calculated` and the banner is gone.
- Section 9: a second engine on a busy port prints `failed to bind 127.0.0.1:9000: Address already in use` (port 8080 hit the same message naturally). The `FLUID_ADDR` plus `FLUID_API_URL` pair works (the setup used above).
- Not run: the `npm run preview -- --port 4173` fallback, because 4173 was held by another task's preview server. Not a doc failure. `npm run build` itself passes.

## Case 2: traceability table: PASS

Every `*.rs/.ts/.tsx/.yml` path named in OWNER_GUIDE.md exists (checked with `[ -e ]`; none missing, including `.github/workflows/ci.yml`). AC1 to AC9 each have a row. Spot-checks: `npx vitest run src/storage/persistence.test.tsx` 14 passed; `cargo test -p fluid-engine --test mixing` 5 passed; `cargo test -p fluid-engine --test acceptance -- --nocapture` prints deviations of about 0.03%.

## Case 3: required content: PASS

Junction no-GPM sentence is in sections 5 and 10. PLAN 4.6 table has 10 rows. Out-of-scope list present. v1.1 design note present (clamped seed, series conflicts judged after convergence, 240 F boiler example).

## Case 4: ajv move: PASS

`git diff origin/main...HEAD -- ui/package.json`: `"ajv": "^8.17.1"` removed from devDependencies and added to dependencies, nothing else. Lock diff: the ajv spec moved plus five `"dev": true` removals; ajv stays at 8.20.0. `git diff --stat origin/main...HEAD -- ui` lists only package.json and package-lock.json. `npm ci --omit=dev && ls node_modules/ajv/package.json` succeeded; `npm ci` afterwards restored dev tools.

## Full suite

- `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`: clean, **196 passed, 0 failed**.
- `cd ui && npm run lint && npm run typecheck && npm test && npm run build`: clean, **296 passed (21 files)**, build OK.

## Acceptance criteria coverage

- Guide sections (prerequisites, install, start, AC5 step by step, results/errors, storage and reset, tests, troubleshooting, limitations): cases 1, 1b, 3.
- README quickstart: same commands as the guide; run in case 1 and the full suite.
- Traceability table AC1 to AC9: case 2.
- Required content (no GPM at junctions, PLAN 4.6, out-of-scope, v1.1 note): case 3.
- ajv scope exception, no other non-doc change: case 4.
- Tester AC9 fresh-clone check to a calculated AC5 drawing: case 1.
- Uncovered: none.

## Handoff notes (minor, not failures)

- The handoff says "return pipes 164.7 F". Only the pipe from J2 back to the boiler is 164.7 F; the coil-outlet pipes show 160.0, 165.0, 170.0 F. The guide's wording (singular return pipe) is correct.
- The T12 reference script kills engines with `pgrep -x fluid-api`, which would kill every engine in a shared sandbox. My script kills a given PID.
- Default ports can collide when several engines or Vite servers share a host; the troubleshooting rows cover it.
