# Test report: P3.1-T1 (card t_2f777a3a), PR #53

Developer head 62309d3. Tester files only under `docs/tasks/t_2f777a3a/tester/` and this report. No application code changed.

## Commands run (in `ui/`)
- `npm ci`, `npm run lint` (clean), `npm run typecheck` (clean), `npm run build` (ok, chunk warning only)
- `npm test`: **73 files, 1512 tests passed** (1500 existing unedited + 12 new in `resultText.test.tsx`). Handoff unit cases 1-6 and the AC3 regression are covered by these.
- Browser: `cargo run -p fluid-api` (port 8080) + `npm run dev -- --port 5199`; headless Chromium (Playwright, chromium-1255) drove the UI. Scripts: `tester/measure-font-size.js`, `tester/measure-geometry.js`. Raw data: `tester/font-size-results.json`.
  Flow: open `ac5-layouts.json` via the file input (replace-confirm accepted), Calculate, wheel to zoom 1, 0.5 (min), 2 (max), Light and Dark.

## Browser case 2: rendered font size (13.33 +/- 0.5 px) - PASS
Handoff formulas. 6 cards (B1, C1, C2, C3, J1, J2) and 8 pipe labels per row.

| Theme | Zoom | viewport transform | --result-scale | cards | card px | labels | label px |
|---|---|---|---|---|---|---|---|
| Light | 1 | `translate(0px, 0px) scale(1)` | 1 | 6 | 13.32 | 8 | 13.33 |
| Light | 0.5 | `translate(238px, 213px) scale(0.5)` | 2 | 6 | 13.32 | 8 | 13.33 |
| Light | 2 | `translate(-476px, -426px) scale(2)` | 0.5 | 6 | 13.32 | 8 | 13.33 |
| Dark | 1 | `translate(0px, 0px) scale(1)` | 1 | 6 | 13.32 | 8 | 13.33 |
| Dark | 0.5 | `translate(238px, 213px) scale(0.5)` | 2 | 6 | 13.32 | 8 | 13.33 |
| Dark | 2 | `translate(-476px, -426px) scale(2)` | 0.5 | 6 | 13.32 | 8 | 13.33 |

All 84 measurements are 13.32-13.33 px. Per-element values are in `font-size-results.json`.

## Browser case 3: anchoring and pan - PASS
Each card's horizontal centre equals its node's centre (dx = 0.00) at all 3 zooms; card top is 6 flow px (components) / 4 flow px (junctions) below the node (3/2 screen px at 0.5, 12/8 at 2). After a middle-button pan at zoom 2 the card font size and height are unchanged and offsets unchanged.

## Browser case 4: clearance - PASS (with notes)
- No card box overlaps any connector marker of its own node at 0.5, 1, 2 (B1 is top-bottom).
- No pipe label box overlaps its own pipe's arrow (8/8 clear at each zoom).
- Notes, not failures: with constant-size text in this dense example, at 0.5 (and partly at 1) cards and labels overlap each other, and the boiler/J1 cards sit over the vertical pipe leaving the bottom, which is the documented Phase 3 limit. Labels on the long top pipe overlap each other at zoom 1 (zoom1-light.png).

## Browser case 5: sharpness - PASS
Card and label text is crisp at 0.5, 1 and 2 (zoom2-dark.png inspected). No blur, so the H-fallback is not needed.

## Browser case 6: screenshots
`tester/zoom{0.5,1,2}-{light,dark}.png` (6 files).

## Acceptance criteria coverage
AC1/AC2 (scale math, binding, CSS): `resultText.test.tsx` cases 1-4 plus browser case 2. AC3 (existing tests unchanged): full suite. AC5 (real Canvas, label placement, browser size): `resultText.test.tsx` AC5 case plus browser cases 2-5. No criterion uncovered. The card body has no numbered criteria; I mapped to the handoff's AC labels.

## Handoff notes
- Not stated: Open file shows a replace-confirm dialog that must be accepted, and Calculate needs the engine running (`cargo run -p fluid-api`). Otherwise it was followable.
- Card header branch (wt/t_2f777a3a) differs from the real branch, as the developer noted.
