# TEST_REPORT: T12 UI-engine integration and results display

Card t_337da523, PR #14, tested head 067af9a (developer) plus this report and `tester/browser-check.mjs`.

## Suites (all run on 067af9a)

| Command | Result |
|---|---|
| `cd ui && npm ci && npm run lint && npm run typecheck` | clean |
| `cd ui && npm test` | **296 passed, 21 files** (matches handoff) |
| `cd ui && npm run build` | clean |
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | **196 passed, 0 failed** (matches handoff) |

I added no vitest tests: the developer's 44 new tests (`api/client.test.ts` 12, `results/format.test.ts` 7, `results/results.test.tsx` 25) already cover the PLAN T12 required tests (mocked-fetch client: ok/invalid/422/network; format; nodes/edges rendered from the AC5 fixture; IssuesPanel list + click-to-select). Counts are therefore unchanged.

## Real-browser tests (real engine + production build of the UI + headless Chromium)

Script: `docs/tasks/t_337da523/tester/browser-check.mjs` (Playwright in `/tmp/pw`, Chromium from `/opt/playwright`; nothing installed in the repo, not run by CI).

```bash
cargo build -p fluid-api && ./target/debug/fluid-api &            # :8080
cd ui && npm run build && npm run preview -- --port 4173 &        # proxies /api
cd /tmp/pw && CHROMIUM=/opt/playwright/chromium-1255/chrome-linux-arm64/chrome \
  node <repo>/docs/tasks/t_337da523/tester/browser-check.mjs
```
Result: **42/42 checks passed**.

| Case | Result | Evidence |
|---|---|---|
| TC1 (AC4) status `Calculated`, result block on all 6 objects, 8 pipe labels, no banner, Issues tab `No issues.`, Inspector Results section | PASS | pipe labels e.g. `8,154 lb/hr · 16.78 GPM · 180.0 F` |
| TC2 (AC5) values vs PLAN section 5 | PASS | all within 0.5% (see below); temps exact |
| TC3a unconnected coil port | PASS | status `1 error — see the Issues tab`; only `node-C4` has the red border; tooltip is the verbatim message; no result blocks; Issues tab lists it; clicking selects C4; Inspector shows C4 and an Issues section |
| TC3b parallel-boiler header | PASS | 4 errors (P1, P2, P5, P6), pipes outlined red, no node outlined, message `the flow here is not set by any coil...`, clicking an issue selects a pipe |
| TC3c dT 0 | PASS (UI side) | typing 0 disables Calculate with tooltip `Fix the invalid fields in the Inspector first`; re-enabled at 20. Engine side is covered by Rust tests and unit fixtures (not producible via UI, as handoff says) |
| TC4 engine down | PASS | banner exactly ``Engine not reachable — start it with `cargo run -p fluid-api` ``; old results cleared; button enabled; recovers after engine restart |
| TC5 edit clears | PASS | parameter edit, node move, add, delete each clear status, node blocks, pipe labels; Issues tab resets; selecting does not clear |
| TC6 button states / empty drawing | PASS | empty drawing gives system-level `The system has no components...`, no outlines |
| TC7 grid | PASS | JSON positions are multiples of 20 after move/add/delete |

AC5 deviations from the oracle, displayed vs oracle:

| Object | Displayed | Oracle | Deviation |
|---|---|---|---|
| C1 | 2,996 lb/hr, 6.17 GPM, 180.0 → 160.0 | 2994.925, 6.163 | 0.04%, 0.1% |
| C2 | 2,662, 5.48, 180.0 → 165.0 | 2661.556, 5.477 | 0.02%, 0.05% |
| C3 | 2,495, 5.13, 180.0 → 170.0 | 2494.621, 5.1334 | 0.02%, 0.07% |
| Boiler | 8,154, 16.78, 164.7 → 180.0 | 8151.102, 16.7734 | 0.04%, 0.04% |

## Notes and gaps

- **AC7 dT-0 case**: not shown as a red outline in the browser (cannot be produced from the UI or loaded from localStorage). Covered by the developer's fixture tests with `invalid.result.json` and the Rust engine tests. The other two AC7 cases are verified in the browser. This follows the handoff and the PLAN's own T10/T11 rules; I judge it acceptable.
- The AC5 drawing was loaded through the handoff's localStorage shortcut, not drawn by dragging; the drag-and-connect path is T9's tested behaviour.
- Warning (amber) path: `chiller-parallel.json` calculates with no warning, so amber was not exercised in the browser; it is covered by unit tests only.
- Handoff accuracy: all commands worked as written. Sandbox note: SVG pipe labels have no `innerText`; browser checks must use `textContent`.
- Uncovered acceptance criteria: none.

## CI

See the verdict on the card (checks watched with `gh pr checks`).
