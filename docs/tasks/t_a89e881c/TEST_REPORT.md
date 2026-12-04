# Test report: P3-T5 Canvas: connector markers (PR #45)

Developer commit d300217. Tester adds only test files and docs.

## Commands run (in `ui/`)
- `npm ci`, `npm run lint` (clean), `npm run typecheck` (clean), `npm run build` (ok)
- `npm test`: **66 files, 1401 tests passed, 0 failed** (1386 developer + 15 tester). Existing tests are unedited.
- Real browser: `npx vite --port 15199` plus headless Chromium (`/opt/playwright/chromium-1255`) driven by `docs/tasks/t_a89e881c/tester/shots.py` and `click.py`.

## Automated cases: `ui/src/canvas/nodes/markers.tester.test.tsx` (15 tests, all pass)
Expected points are hand-computed from PLAN 26 and typed as literals.
| Case | Result |
|---|---|
| All 12 layouts (6 sides x switched): exact `in` and `out` polygon points (12 cases) | PASS |
| No `-0` in any points string | PASS |
| Default layout, `port-dot in/out` class, `aria-label`, `connector-markers` class | PASS |
| Fill `var(--component-color, var(--node-outline))`, stroke `var(--canvas-bg)` | PASS |

## Real-browser checks (screenshots in `docs/tasks/t_a89e881c/tester/`)
| Check | Result |
|---|---|
| All 12 layouts of `all-layouts.json`, light and dark, plain and with 4 swatch colours: `*-layoutNN.png`, `*-all12-montage.png`, `*-fit.png`. The triangle centre sits on the box edge at the expected spot, and `in` points into the box and `out` out of it, in every layout. No page errors. | PASS |
| Computed styles in the browser: plain fill = theme outline (`rgb(51,68,85)` light); coloured fill = component colour; stroke = canvas colour (`rgb(255,255,255)` light, `rgb(22,23,29)` dark), width 1px; SVG `pointer-events: none` | PASS |
| Ghost: Boiler ghost shows two default markers (in left pointing right, out right pointing right), light and dark (`*-ghost-boiler.png`). Junction ghost has none. | PASS |
| Marker over an attached pipe end stays visible (see the light and dark montages) | PASS |
| Click 3px inside the box over the `in` triangle selects the component (no pipes attached). With a pipe attached, the pipe hit-area is on top, which is the existing Phase 2 behaviour. | PASS |

Zoom 0.5 and 2 were not separately screenshotted. The nodes are scaled by React Flow and the SVG is in node-local px, so the geometry scales with them. I measured at the default zoom only.

## Full suite and CI
Full suite above. CI: see the final section (filled in after the push).

## Acceptance criteria coverage
R11 / P3-3 (triangle on every component connector, `in` points in and `out` points out, follows layout, 8+ layouts, both themes, any colour, placement ghost, Phase 2 hooks kept): all covered by the unit tests and the browser checks. None uncovered.

## Handoff notes
- The handoff says the SVG offset of -2px puts the anchor on the "border centre line". In the browser the triangle centre lands on the outer edge of the box (the node element is 80 wide including border), which matches the PLAN anchor A. Not a defect. Only the wording is imprecise.
- `all-layouts.json` has 12 layouts, not 8 (6 sides x switched). All 12 were checked.

---

# Round 1 re-check (head 77b352a, developer fix for the architect decision)

Environment: headless Chromium via Playwright against `npx vite --port 15199`; script `tester/recheck.py`, raw numbers `tester/r1-results.json`, screenshots `tester/r1-*.png`. Calculate used `schema/examples/v2/results/ac5.result.json` as the controlled `/api/v1/calculate` response. Files were loaded with **Open file…** (confirm dialog accepted).

| Case | Result |
|---|---|
| `.node-result` margin-top is 6px, `.junction-result` still 4px (diff inspected; `markers.test.tsx` regression test passes) | PASS |
| ac5-layouts.json, Calculate, B1 bottom `in` marker, light, zoom ~1 | PASS: card top is 2.04 screen px below the marker polygon bottom; marker pixels identical before and after results |
| Same, dark | PASS (same numbers; `r1-ac5-dark-after.png` shows the full triangle) |
| Reflected fixture (y -> 34-y, top/bottom swapped, switched inverted for top-bottom/left/right, P1 route per decision), B1 bottom `out` marker, light | PASS: gap 2.04 px; pixels before = after |
| Reflected fixture, dark | PASS |
| all-layouts.json via Open file…, light and dark, zoom 0.5 / 1 / 2 | PASS: 12 components, 24 marker polygons at each zoom, no page errors; screenshots `r1-all-{light,dark}-z{0.5,1.0,2.0}.png` |

Notes: measured zooms were 0.517, 1.007 and 1.905 (wheel zoom, so only approximately 0.5, 1, 2). The decision's reflection rule inverts `switched` for `left`, `right` and `top-bottom`; `left-right` must not be inverted (doing so makes P4's route fail validation: "route does not end at its connector"). TEST_HANDOFF step 6 does not say this; minor.

Commands (in `ui/`): `npm ci && npm run lint && npm run typecheck && npm test && npm run build` gave lint and typecheck clean, `Test Files 66 passed`, `Tests 1402 passed (1402)`, build ok. Then `python3 docs/tasks/t_a89e881c/tester/recheck.py`.

Uncovered criteria: none. CI: reported in the card handoff (exact-head runs).
