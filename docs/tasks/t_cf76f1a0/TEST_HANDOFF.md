# TEST_HANDOFF: P3.2-T5 Canvas text (card t_cf76f1a0)

Branch `feat/p3-2-t5-canvas-text`, based on main 55d9f1c. Ignore `portability (macos)`; the final head needs green `ci` and `portability (windows)`.

## Setup (exactly as typed)
```
cd ui
npm ci
npm run lint
npx tsc -b
npm test
npm run build
```
Expected: lint clean, tsc clean, `Test Files 85 passed (85)`, `Tests 1737 passed (1737)`, build ok.

Real-browser setup, two terminals from the repo root:
```
cargo run -p fluid-api          # engine on http://127.0.0.1:8080
cd ui && npm run dev            # UI on http://localhost:5173
```
Open the UI, File > Open `schema/examples/v2/valid/ac5-parallel-coils.json` (or the AC5 file used for P3.1), click Calculate.

## Unit cases (`ui/src/canvas/prefsText.test.tsx`, `resultText.test.tsx`)
1. CSS rules (AC1): `.node-result` = `font-size: var(--result-font, 10pt);`; `.pipe-label` = `calc(var(--result-font, 10pt) * var(--result-scale, 1))`; `.node-label` has the §46.2 declarations; `.component-node .node-name` has `max-width: calc(72px / var(--result-scale, 1));`. Other resultText assertions unedited (only the two font-size lines changed).
2. Label markup (AC2): every component has one `.node-label` holding `.node-type` then `.node-name` with the old text.
3. Show results (AC3): off -> 0 `.node-result`, 0 `text.pipe-label`, same `pipe-arrow-*` count and issue classes; on -> same cards and labels return; `result`, `doc`, `history` keep references; `fluid.drawing.v2` not written; rename, toggle, Ctrl+Z undoes the rename and leaves the toggle.

## AC5 (tester, real Chromium, real fluid-api, AC5 calculated)
Set values in Preferences (gear in toolbar). Measure by the §36.4 formulas: expected px = pt x 4/3, tolerance 0.5.
- Result text 8, 10, 16 pt (so 10.67, 13.33, 21.33 px) x zoom 0.5, 1, 2: every `.node-result` and `text.pipe-label`.
- Component labels 8, 12, 16 pt (10.67, 16, 21.33 px) x zoom 0.5, 1, 2: every `.node-label` (HTML formula).
- Full table in one theme, then zoom 1 re-check in the other theme. Table goes in TEST_REPORT.md; screenshots under `docs/tasks/t_cf76f1a0/tester/`.
- Show results from the toolbar button and from the dialog hides and shows all result text; reload keeps the setting.
- Long names are cut with an ellipsis inside the 80x40 box at every zoom (`.node-name` scrollWidth > clientWidth with text-overflow ellipsis, box edge not crossed).

## Edge cases
- Zoom 0.5 with 2-line label overlaps connector markers: accepted (Q-P3.2-10).
- Clicking on label text that spills outside the box does not hit the node (`pointer-events: none`).
- Results hidden: Issues panel, Inspector Results, Calculate status, pipe arrows, outlines unchanged.
