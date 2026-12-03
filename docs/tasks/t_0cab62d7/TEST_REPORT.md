# TEST_REPORT: P2-T17 Owner guide, README, traceability (docs only)

Tester run on a fresh clone of `docs/p2-t17-owner-guide` (head db502c6), PR #35.
Sandbox: Linux arm64, Node 26, headless Chromium via Playwright (Python), **real Rust engine**
(rustup toolchain 1.100.1 from `rust-toolchain.toml`; `cargo run -p fluid-api` on 127.0.0.1:8080,
`npm run dev` on 5173, proxy `/api/v1/*`). Note: /tmp is mounted noexec in the sandbox, so
`npm ci` failed there (esbuild EACCES); the clone was copied to /root and run from there.

Automated walk-through added: `docs/tasks/t_0cab62d7/tester/owner_guide_ac5_walkthrough.py` (guide section 4
literally: place, set inputs, 8 pipes, Esc, JSON tab, Calculate, Save, reload, New, Open, Undo).

## Cases

| # | Case | Result |
|---|---|---|
| T1 | `bash tests/portability/check_docs_vs_workflow.sh`: all 27 lines PASS, exit 0. `grep -n '&&'` returns one prose line per file (README:28, guide:564), no command block uses `&&` | PASS |
| T2.1 | Section 4.1 placement at the stated offsets gives ids B1, J1, C1, C2, C3, J2 | PASS |
| T2.2 | 4.2 inputs set (60000/20, 40000/15, 25000/10); Calculate enabled | PASS |
| T2.3 | 4.3 eight pipes with the exact click lists: no refused-click notice, P1..P8 created (JSON tab, 8 pipes, topology as in handoff), Pipe stays pressed, Esc un-presses, Issues tab "No calculation yet" before Calculate and "No issues." after | PASS |
| T2.4 | Calculate (real engine): status `Calculated`; boiler 8,154 lb/hr 16.78 GPM, 164.7→180.0; C1 2,996/6.17, C2 2,662/5.48, C3 2,495/5.13; supply pipes 180.0 F, return 164.7 F; arrow on every pipe (screenshot checked) | PASS |
| T2.5 | Save to file: download `fluid-drawing.json`, content == JSON tab text + `\n` | PASS |
| T2.6 | Reload keeps the drawing (6 nodes); New drawing confirm; Open file… with the download asks `Replace the current drawing with fluid-drawing.json?`, JSON tab identical; one Ctrl+Z returns to empty | PASS |
| T3 | Open `schema/examples/v2/valid/ac5-parallel-coils.json`: dialog text as guide, B1,C1-3,J1,J2; Calculate gives the same numbers and 164.7 F / 180.0 F. `grep localStorage.setItem` in guide: none | PASS |
| T4-7.1 | Click selects, Ctrl+click adds, Shift+click removes, empty click clears, box drag selects | PASS |
| T4-7.2 | Junction selected: each arrow moves exactly one square (20 px), no page scroll | PASS |
| T4-7.3 | Ctrl+C / Ctrl+V pastes a copy (C4) at the pointer; Ctrl+Z removes it, Ctrl+Y restores; Delete on a selected junction removes it and its pipes, Ctrl+Z restores | PASS |
| T4-7.6 | Drag vertical piece of P8 two squares right (x 38→40 in both end points of the piece); one Ctrl+Z restores the exact route | PASS |
| T4-8 | System/Light/Dark switch (document theme light/dark); colour group has 8 swatches plus Default | PASS |
| T4-6 | Pipe from empty grid, Esc: Issues shows `Drawing` group with `Open end: connect it or delete the pipe` rows (both ends); hover title text matches | PASS |
| T4-9.2 | Non-JSON text file: message `notjson.txt is not a drawing file: it is not valid JSON.`, no confirm dialog, drawing unchanged | PASS |
| T4-9.3 | v1 value in `fluid.drawing.v1` with no v2 key: AC5 appears on load (6 nodes), v1 value unchanged | PASS |
| T4-4.3 notes | Crossing breaks visible in the shipped example render (pipes crossing without a dot); ends-on-pipe junction dots visible | PASS (visual) |
| T4-5 | `ac5-backwards.json` + Calculate: status Calculated, arrows on every pipe along the flow | PASS |
| T5 | `curl http://localhost:5173/api/v1/health` returns `{"status":"ok","engine_version":"0.1.0","schema_version":2}`. macOS/Windows commands: compared with portability.yml via T1 (PASS) | PASS |
| T6 | Section 14 has rows P2-1..P2-7, P2-8, P2-8a, P2-8b, P2-8c, P2-9..P2-12 (15 rows); every backticked path with a directory exists (66 unique paths; only `fluid-drawing.json` is a download name); table rows match PLAN section 21 (guide lists a superset of tasks in P2-6 and P2-8: adds P2-T12) | PASS |
| T7 | `cargo test --workspace`: 298 passed, 0 failed. `npm test` in ui: 54 files, 1159 tests passed. Guide section 12 contains the PR #34 known issue and the Q-P2-2/3/4 limitations (read) | PASS |

## Full suite
`cargo test --workspace`: 298 passed. `cd ui; npm test`: 54 files / 1159 tests passed. Nothing in
the test suites changed by this PR (Markdown only).

## Criteria coverage
All card criteria covered: guide followed on a fresh clone (T2, T3), AC5 drawn/calculated/saved
with the Pipe tool in a real browser with the real engine (T2), Linux commands run, Win/mac
checked vs portability.yml (T1, T5), traceability P2-1..P2-12 and referenced tests exist (T6),
PR #34 known issue present (T7), portability rules (T1). Uncovered: none.

## Handoff / guide observations (non-blocking)
- Handoff T6's "all exist except `fluid-drawing.json` and `.json`" matches: `.json` was a regex artefact only.
- Traceability row P2-9 says "Section 5: open `ac5-backwards.json`", but guide section 5 does not
  mention that file (the instruction in the row itself works). Cosmetic.
- The shipped `ac5-parallel-coils.json` routes pipes straight over component centres, so a click
  on a coil centre selects the pipe, not the coil (click the coil's edge/label area). Behaviour is
  consistent with "a pipe may pass over a component"; not a guide error.
- The handoff Setup says `cd ui`/`npm ci` on Linux; in sandboxes with a noexec /tmp, clone elsewhere.

## CI
This PR changes only Markdown (plus tester files under `docs/tasks`; the harness moved there from `tests/browser` in fix round 1);
the tester push touched a .py file, so CI did run on head 60c3817: `ci` pass (1m28s), `portability (macos)` pass (2m13s), `portability (windows)` pass (2m16s).

## Fix round 1 re-verification (head 086c6c7)

Fresh checkout of 086c6c7 in the sandbox, Vite dev server on 5199, headless Chromium. The engine was not needed.
Harness (kept under the task folder only): `docs/tasks/t_0cab62d7/tester/owner_guide_fix1_steps.py`.
The earlier walk-through stands for unchanged steps.

| # | Case | Result |
|---|---|---|
| F1 | `git diff --name-only origin/main...HEAD` touches only README.md, docs/OWNER_GUIDE.md, docs/tasks/t_0cab62d7/** (the moved harness is under `tester/`; nothing under tests/ or ui/) | PASS |
| F2 | `bash tests/portability/check_docs_vs_workflow.sh`: 0 FAIL lines, including "no app code changed" and "ci.yml unchanged vs main" | PASS |
| F3 | No stale reference to `tests/browser/owner_guide_ac5_walkthrough.py` (grep finds only the new path) | PASS |
| F4 | P2-8 row, as worded: Pipe tool, click two different empty grid points, Esc: Pipe stays pressed, Issues shows a `Drawing` group with two `Open end: connect it or delete the pipe` rows; second Esc turns the Pipe tool off | PASS |
| F5 | Section 9.4: removing `fluid.drawing.v2` and reloading while `fluid.drawing.v1` exists converts the v1 drawing again (6 nodes) | PASS |
| F6 | Section 9.4: New drawing clears the canvas (0 nodes), `fluid.drawing.v1` is untouched, and a reload does not convert it again (0 nodes) | PASS |
| F7 | README wording: v1 is converted only when no v2 drawing is saved. With a v2 entry already present, v1 was not converted (0 nodes) | PASS |
| F8 | Limitations bullet, P2-1 partial-coverage note and P2-9 row: text-only, read and checked against the code and the earlier walk-through | PASS |

Uncovered criteria: none. Handoff: clear.
