# P2-T9 TEST_REPORT (tester)

Head under test: `08d4f68` (developer). PR #27. Tester adds only this report and the browser harness copies (no application code, no vitest files, so the 38 files / 950 tests counts are unchanged).

## Commands run
```
cd ui && npm ci && npm run lint && npm run typecheck && npm test && npm run build
npx vite --port 15173 --strictPort --host 127.0.0.1        # dev server
cd /tmp/pw && node run.js && node run2.js                  # Playwright (playwright-core + headless Chromium 1255, installed in /tmp / /opt, not in repo)
```
Harness copies: `docs/tasks/t_a272af06/browser-harness/run.js`, `run2.js` (waits for the dev server before the first request; ports fixed with `--strictPort`).

## Full suite
lint clean, typecheck clean, `Test Files 38 passed (38)`, `Tests 950 passed (950)`, build OK. Matches the handoff counts.

## Real-browser cases (34 in run.js + 6 in run2.js, 40/40 pass)
| Case | Result |
|---|---|
| B1 ac5-bent / ac5-parallel-coils / ac5-backwards: 6 nodes + 8 pipes rendered, every route coordinate a multiple of 20 px, grid background present | PASS (x3 each) |
| B2 component click selects it, Inspector shows it; pipe click (hit path) halos exactly that whole pipe; Ctrl adds; Shift removes; empty-canvas click clears | PASS |
| B3 left-drag on empty canvas does not pan; middle-drag pans by exactly the pointer delta (80,70); wheel up/down zooms; zoom is about the pointer | PASS |
| B4 left-drag on component: no move, storage unchanged; drag from a port: no connection line, no edit; no `.react-flow__handle` exists; box-drag from empty pane: no RF selection box, no selection; Delete/Backspace/arrows: no change | PASS |
| B5 colours: outlines B1 #e5484d, C1 #0090ff, C2 #30a46c, C3 #f76b15; P1 #0090ff, P5 #8e4ec6, uncoloured pipes `#1f1f1f` | PASS |
| B6 dark: default pipe `rgb(255,255,255)`, junction dot white, `.react-flow` has class `dark`; light default `#1f1f1f` | PASS |
| C1 P2-8c: stored string byte-identical after load; after an Inspector edit storage equals the JSON view's compact form; reload leaves it unchanged and shows the same drawing | PASS |
| D1 JSON view is the pretty JSON of exactly the doc (`version: 2`), updates at once after a palette add and an Inspector edit | PASS |
| Inspector invalid value (`abc`) is not committed (storage unchanged) | PASS |
| B7 Calculate posts the v2 doc (`version: 2`, 8 pipes) to `/api/v1/calculate` (engine mocked in the browser) | PASS (mock) |

## NOT run: B7 real engine (Calculate on ac5-bent numbers)
The tester sandbox is a Linux docker container. The Rust toolchain under `/Users/jwiens/hermes-workspace/.rt` is not mounted there, there is no `cargo`/`rustc`, and `target/debug/fluid-api` is a macOS Mach-O binary that cannot run. Installers must not be run, so the real-engine numbers (B1 8,151, C1 2,995, C2 2,662, C3 2,495 lb/hr) and `ac5-backwards` were **not verified**. With no engine the UI correctly shows "Engine not reachable — start it with `cargo run -p fluid-api`". Not counted as a defect; please run B7 on the host if the owner wants the number check.

## Acceptance criteria coverage
AC1 store (`store.test.ts`), AC2 canvas (`canvas.test.tsx`, `results.test.tsx` + browser B1 to B6), AC3 P2-8c (`persistence.test.tsx` + browser C1), AC4 JSON view (`JsonView.test.tsx` + browser D1), AC5 interim gaps (`stubs.test.tsx` + browser B4). All covered; none uncovered except the real-engine B7 numbers above.

## Handoff notes (unclear or imprecise, not defects)
- B4 says nothing is selected after a left-drag on a component. Actual: a press on a component or on a pipe end selects it immediately (select-on-press, `defaultClick` in `gestures.ts`), even if the pointer then moves. Nothing moves, no connection, no RF selection. Fine for the interim; P2-T10 replaces it.
- The handoff's `feat/p2-t9-switch-over` branch name note is correct; branch is `wt/t_a272af06`.
- The JSON view panel text starts with a "Copy" button label before the JSON.

## CI
See verdict (checked on the pushed head: `ci`, `portability (windows)`; macOS ignored).
