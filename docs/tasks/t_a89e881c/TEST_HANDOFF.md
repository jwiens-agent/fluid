# Test handoff: P3-T5 Canvas: connector markers

Branch `feat/p3-t5-connector-markers` (worktree branch `wt/t_a89e881c`). Spec: SPEC R11, PLAN section 26 and task P3-T5.

## Setup
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean, `Tests 1386 passed (1386)` (1367 existing + 19 new in `src/canvas/nodes/markers.test.tsx`), build succeeds.

## Unit cases (markers.test.tsx)
| What | Expected | Criterion |
|---|---|---|
| Default layout literal points | `in` = `4,20 -4,25 -4,15`; `out` = `84,20 76,25 76,15` | P3-3 geometry |
| top-bottom literal points | `in` = `40,4 35,-4 45,-4`; `out` = `40,44 35,36 45,36` | P3-3 |
| All 6 sides x switched (12 layouts), computed independently | points equal; `in` points into the box, `out` out | P3-3 |
| No `-0` in any points string | pass | robustness |
| Canvas renders 12 components | each has exactly 2 `.port-dot` polygons, `data-port` in/out, `aria-label` in/out | P3-3 |
| Colour | node has `--component-color`; polygon fill `var(--component-color, var(--node-outline))`, stroke `var(--canvas-bg)` | R11 |
| Ghost | boiler ghost shows default markers; junction ghost has none | P3-3 ghost |

Existing `results.test.tsx` "node markup keeps its two port dots" must still pass unedited.

## Real-browser checks (tester; headless Chromium)
Run `npm run dev` in `ui/`, or `npm run build && npm run preview`.
1. Open fixture `all-layouts.json` (Open file; find it with `git ls-files | grep all-layouts`; if absent, build a doc with the 12 layouts via the JSON view). Screenshot in light and dark theme at zoom 0.5, 1, 2. Expect triangles centred on grid-point spots on the border, `in` pointing into the box, `out` pointing out, visible against fill and border.
2. Same with components coloured with at least 3 swatches: triangle takes the component colour (default: outline colour); a 1 px canvas-colour edge separates it from pipes.
3. With a pipe attached to a port: marker still visible over the pipe end.
4. Palette -> Boiler, move pointer over canvas: ghost shows two default-layout markers (in left pointing right, out right pointing right). Junction ghost has none.
5. Click on a marker still selects the component (SVG is `pointer-events: none`).
Store scripts and screenshots under `docs/tasks/t_a89e881c/tester/`.

## Edge cases
- Markers sit at the box's outer edge: SVG is offset -2px to cancel the 2px border; check at zoom 2 that the anchor is on the border centre line.
- Phase 2 layouts (no `connectors`) look as before apart from triangle shape.

## CI
Final head needs green `ci` and `portability (windows)`; ignore `portability (macos)`.
