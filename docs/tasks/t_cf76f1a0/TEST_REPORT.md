# TEST_REPORT: P3.2-T5 Canvas text (card t_cf76f1a0, PR #60)

Tested developer commit d247531 in real Chromium (Playwright) against the real `fluid-api` (`target/debug/fluid-api`, :8080) and the Vite dev UI (:5301, proxying /api). Drawing: `schema/examples/v2/valid/ac5-parallel-coils.json`, Calculate pressed (6 result cards, 8 pipe labels, 4 components). The first component was renamed to "Extremely long component name that cannot fit" so the ellipsis is exercised. Preferences were set through the real Preferences dialog.

## Commands
```
cd ui && npm run lint && npx tsc -b && npm test && npm run build     # lint clean, tsc clean, 85 files / 1737 tests pass, build ok
npx vitest run src/canvas/prefsText.test.tsx src/canvas/resultText.test.tsx   # 2 files, 18 tests pass
cargo build -p fluid-api && ./target/debug/fluid-api
cd ui && npx vite --port 5301
NODE_PATH=/tmp/pw/node_modules node docs/tasks/t_cf76f1a0/tester/ac5-measure.js   # rows 10, failures 0
```
The browser test is `docs/tasks/t_cf76f1a0/tester/ac5-measure.js`; raw data `tester/ac5-results.json`; screenshots `tester/*.png`.

## Criteria 1-4 (developer unit tests, re-run by tester)
`prefsText.test.tsx` covers criteria 1 (CSS rules), 2 (label markup) and 3 (Show results, references, no drawing write, Ctrl+Z). All pass; the full suite passes unedited (criterion 4 locally). CI result is in the card verdict.

## AC5 table
Apparent px = computed font-size x rendered/layout size ratio (section 36.4). Expected = pt x 4/3, tolerance 0.5. Result text and label sizes were varied together in three pairs (8/8, 10/12, 16/16), so every required value was tested at every zoom. Zoom is read from the React Flow viewport transform. Light theme: full table; Dark theme: zoom 1 re-check.

| Theme | Zoom | Result pt (exp px) | Cards min–max (n) | Pipe labels min–max (n) | Label pt (exp px) | Labels min–max (n) | Result | Label | Name ellipsis in box |
|---|---|---|---|---|---|---|---|---|---|
| Light | 1 | 8 (10.67) | 10.51–10.77 (6) | 10.67–10.67 (8) | 8 (10.67) | 10.50–10.50 (4) | PASS | PASS | PASS |
| Light | 1 | 10 (13.33) | 13.32–13.32 (6) | 13.33–13.33 (8) | 12 (16.00) | 16.16–16.16 (4) | PASS | PASS | PASS |
| Light | 1 | 16 (21.33) | 21.27–21.41 (6) | 21.33–21.33 (8) | 16 (21.33) | 21.41–21.41 (4) | PASS | PASS | PASS |
| Light | 0.5 | 8 (10.67) | 10.51–10.77 (6) | 10.67–10.67 (8) | 8 (10.67) | 10.50–10.50 (4) | PASS | PASS | PASS |
| Light | 0.5 | 10 (13.33) | 13.32–13.32 (6) | 13.33–13.33 (8) | 12 (16.00) | 16.16–16.16 (4) | PASS | PASS | PASS |
| Light | 0.5 | 16 (21.33) | 21.27–21.41 (6) | 21.33–21.33 (8) | 16 (21.33) | 21.41–21.41 (4) | PASS | PASS | PASS |
| Light | 2 | 8 (10.67) | 10.51–10.77 (6) | 10.67–10.67 (8) | 8 (10.67) | 10.50–10.50 (4) | PASS | PASS | PASS |
| Light | 2 | 10 (13.33) | 13.32–13.32 (6) | 13.33–13.33 (8) | 12 (16.00) | 16.16–16.16 (4) | PASS | PASS | PASS |
| Light | 2 | 16 (21.33) | 21.27–21.41 (6) | 21.33–21.33 (8) | 16 (21.33) | 21.41–21.41 (4) | PASS | PASS | PASS |
| Dark | 1 | 10 (13.33) | 13.32–13.32 (6) | 13.33–13.33 (8) | 12 (16.00) | 16.16–16.16 (4) | PASS | PASS | PASS |

Show results and persistence (Light):
- PASS: results visible initially (6 cards, 8 pipe labels, 8 arrows)
- PASS: toolbar button hides all result text (0 cards, 0 labels), 8 arrows kept
- PASS: hidden state persists after reload (dialog checkbox unchecked)
- PASS: dialog checkbox turns results back on
- PASS: dialog checkbox hides all result text (0/0, arrows kept)
- PASS: hidden after reload and recalculate
- PASS: toolbar shows results again
- PASS: shown state persists after reload
- PASS: sizes persist after reload (result 16, label 16)

## Names and ellipsis
At every row the long name was cut (`scrollWidth > clientWidth`, `text-overflow: ellipsis`) and every `.node-name` stayed inside the box horizontally. Vertically a two-line label is taller than the 40 px box at larger sizes; PLAN 46.2 / Q-P3.2-10 accepts this (see `light-zoom0.5-r16-l16.png`).

## Uncovered criteria
None. Criteria 1-3 by unit tests, 4 by suite and CI, 5 by the table above.

## Handoff notes
- Handoff steps worked. `localhost` (not 127.0.0.1) reaches Vite, which binds IPv6.
- The handoff does not name the toolbar button label; it is "Show results".
