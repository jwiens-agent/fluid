# Test handoff: P3.1-T1 Result text: constant 10 pt on screen (card t_2f777a3a)

Branch `feat/p3-1-t1-result-text-size`. Spec: SPEC "Phase 3.1" (R14), PLAN §36, task P3.1-T1.

## Setup
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean; **73 test files, 1512 tests pass** (1500 existing, unedited, plus 12 new in `src/canvas/resultText.test.tsx`); build succeeds (chunk-size warning is normal).

Dev server for the browser checks: `cd ui && npm run dev`, open the printed URL in Chromium.

## Unit cases (all in `resultText.test.tsx`; AC1, AC2)
1. `resultScale(z) * z` = 1 within 1e-12 for z = 0.5, 0.75, 1, 1.5, 2. `resultScale` is 1 for 0, -1, NaN, Infinity.
2. `bindResultScale` with a fake store writes `String(1/z)` at bind and on each zoom change, writes nothing on a pan-only change, and nothing after unsubscribe.
3. Mounted `Canvas`: `[data-testid=canvas]` has `--result-scale` = `1`.
4. `canvas.css`: `.node-result` has `transform: translateX(-50%) scale(var(--result-scale, 1));`, `transform-origin: 50% 0;`, `font-size: 10pt;`, `margin-top: 6px;`, no `font-size: 10px`. `.pipe-label` has `font-size: calc(10pt * var(--result-scale, 1));` and `stroke-width: calc(3px * var(--result-scale, 1));`.
5. `labelPlacement`: horizontal → (x, y-9, middle, text-after-edge); vertical → (x+9, y, start, central); null = horizontal.
6. AC5 on the real Canvas with `AC5_RESULT`: label count = pipe count, card count = node results, every label's x, y, text-anchor and dominant-baseline equal `labelPlacement(arrowSpot(...))`.

## Regression (AC3)
Existing tests must pass unedited: `canvas/nodes/markers.test.tsx` (card margins 6 px / junction 4 px), `canvas/pipeRendering.test.tsx`, `canvas/canvas.test.tsx` ("result labels"), `results/results.test.tsx`.

## Real browser (AC5, tester; Chromium)
1. Open `schema/examples/v2/connectors/valid/ac5-layouts.json` with Open file…, press Calculate.
2. For zoom 0.5 (wheel out until it stops), 1 (fresh load), 2 (wheel in until it stops), in light and dark themes, measure every card and label (PLAN 36.4):
   - card `.node-result`: `parseFloat(getComputedStyle(el).fontSize) * el.getBoundingClientRect().height / el.offsetHeight`
   - label `text.pipe-label`: `parseFloat(getComputedStyle(el).fontSize) * el.getBoundingClientRect().height / el.getBBox().height`
   Expected 13.33 ± 0.5 px for each. Record zoom, theme, id, px in `TEST_REPORT.md`.
3. After wheel zoom and middle-button pan, cards remain centred under their component/junction and labels stay beside their pipes.
4. At each zoom no card covers a bottom connector marker (boiler B1 is `top-bottom`), and no label touches its own arrow or pipe stroke.
5. Text is sharp. If card text is blurry, report it: the pre-approved fallback (PLAN 36.2, font-size/padding calc instead of `scale()`) is then applied.
6. Screenshots at 3 zooms × 2 themes under `docs/tasks/t_2f777a3a/tester/`.

## Edge cases
- Pan only does not change the card size.
- Before Calculate nothing is shown; labels with no arrow use the horizontal placement.
- Vertical pipe segments: label starts 9 flow px right of the axis.

## CI
`ci` and `portability (windows)` green on the exact head; `portability (macos)` ignored.
