# TEST_HANDOFF: V2.1-T10 Airside canvas: rooms, coil air ports, ducts

Branch `feat/v2-1-t10-airside-canvas` (from main 387f7a8). Card t_142de9c2. UI only (`ui/`).

## Setup
```
cd ui
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```
Expected: lint and typecheck clean; build succeeds; all tests pass: the count `npm test` prints on main, plus 16 earlier new tests (`airsideNodes` 12, `ductStyle` 4), plus 14 round-1 tests in `canvas/ductRendering.test.tsx` (final total on this head: 2124 passed in 106 files).

## Two decisions the reviewer and architect must check (approved by the orchestrator on this card)
1. **Existing T9 tests: fixture-only edits.** AC3 (the pipe tool refuses a Direct load coil in the Airside view) contradicts four T9 tests that drew a duct from or to a Direct load coil. The four duct tests now use a full Air side coil (`coil_type: 'air_side'` plus mode, leaving_air_temp_f, nominal, configuration, r_nominal, n_w, n_a). No test name or assertion changed.
   - `ui/src/store.views.test.tsx`: `base()` and `withDuct()` take a `coilType` argument defaulting to the ORIGINAL `direct_load` coil (constants `DIRECT_LOAD`, `AIR_SIDE`). Three call sites pass `'air_side'`: the `beforeEach` of "editing in the Airside view" (covers "draws a duct D1 from a coil's out to a room's in" and "a bent duct keeps its route"), and "cancels a pending placement, a pipe draft and a gesture".
   - The test "renames, recolours and edits a room and a coil's parameters" is byte-identical and keeps a **Direct load** coil (`updateParameters('C1', {load_btu_hr: 4000})`).
   - `ui/src/canvas/viewSwitch.test.tsx`: the `coil` fixture line (22) is the Air side coil (the "draws a duct with the Duct tool" test).
   Check with `git diff origin/main -- ui/src/store.views.test.tsx ui/src/canvas/viewSwitch.test.tsx`: only fixture/helper lines change; no `it(`/`expect(` line changes.
2. **Colours.** `--duct-edge`, `--duct-fill` and `--fill-room` are defined in `canvas.css` for both themes with `color-mix()` of existing theme variables, no hex, no `index.css` edit (`colors.test.ts` forbids hex in canvas.css).

## Test cases
| # | What | How | Expected | AC |
|---|------|-----|----------|----|
| 1 | Room node | `npx vitest run src/canvas/airsideNodes.test.tsx -t "room shows"` | Room has type "Room", its name, 2 markers | AC1 |
| 2 | Air side coil | `-t "Air side coil shows"` | 2 markers at the `airside.connectors` (top-bottom) spots; no "Direct load" text | AC1 |
| 3 | Direct load coil | `-t "Direct load coil is"` | class `coil-direct-airside`, text "Direct load", 0 markers | AC1 |
| 4 | Water view unchanged | `-t "Water view every coil"` | both coil types: 2 markers, type text "coil", no dim class | AC1 |
| 5 | Duct strokes | `npx vitest run src/canvas/ductStyle.test.tsx` | every duct group has two `path.duct` (casing, core); pipe has one path, none `duct`; duct junction has `duct-junction`, water junction not; canvas.css rules for both themes | AC2 |
| 6 | Port rule | `-t "Pipe tool port rule"` | `classify` refuses both ports of a Direct load coil in Airside (notice "A Direct load coil has no air connectors"), accepts Air side coil and room; clicking one with the Duct tool leaves draft and doc unchanged; Air side to room makes D1; Water view still allows it | AC3 |
| 7 | Preferences | `-t "Preferences apply"` | label size writes `--label-font`; grid toggles background; default layout applies to a new room; nudge step 10 moves a room 10 | AC4 |
| 8 | No regression | full suite | all pass; only the fixture edits above | AC5 |

## Round 1 test cases (architect's required changes)
| # | What | How | Expected | Item |
|---|------|-----|----------|------|
| 9 | Duct break | `npx vitest run src/canvas/ductRendering.test.tsx -t "crossing break"` | gapped casing/core path is `M..4 L..(y-10) M..(y+10) L..14`; `.duct` and halo rules are butt-capped; arrow clearance uses 20 px; strokePath default stays 12; Water pipe break is 12 and `.pipe-path` is square-capped | 1 |
| 10 | Duct halos | `-t "selection halos"` | box-selected duct (via `boxSelect` then `setSelection(ids, [])`) has `duct-halo-outer` (14) and `duct-halo` (12), each at least 2 px a side beyond the 8 px casing, same path as the casing (break kept), drawn before it; a selected segment has `duct-halo-active` (16), wider than the whole halo, no inline width; Water halos keep class names and 8/6/10 px | 2 |
| 11 | Port markers | `-t "attached duct ends"` | visible casing/core/halo paths end at least 6 px from the coil `out` and room `in` anchors; the `pipe-hit` path still ends on the anchor; the junction end is not trimmed; the Water pipe reaches the anchor | 3 |
| 12 | Demo fixture | `-t "airside demo fixture"` | `airside-demo.json` passes `parseDrawing`, has the documented parts, one crossing, Direct load `in` at (6, 17) | 4 |

Existing tests are unedited in round 1: `git diff 425726f..HEAD --stat` shows only PipeLayer.tsx, canvas.css, ductRendering.test.tsx and docs/tasks/t_142de9c2/**.

## AC6 (tester, real browser; see OWNER_GUIDE.md for the steps)
Start API and UI from this branch. Save under `docs/tasks/t_142de9c2/`:
- Airside screenshots in light and dark (rooms, both coil types, ducts beside a duct junction);
- a duct vs pipe check at zoom 0.5, 1 and 2 (duct: wide casing plus lighter core, square junction; pipe: single thin line);
- the Direct load connect refusal (Duct tool on a Direct load coil: nothing starts, a notice shows).

## Edge cases
- Direct load coil can still be selected, moved, renamed and deleted in the Airside view.
- A duct with a custom colour keeps the casing in `--duct-edge` and the core in the custom colour.
- Switching Water to Airside and back never changes the document.

## Full suite
`cd ui && npm test` expects every test to pass (2110 expected, 105 files; 2094 before this card + 16 new).
CI: the final head needs green `ci` and `portability (windows)`; ignore macOS.

## Files outside the PLAN 62.1 list
None edited except the two test fixtures above.


## Round 1 browser evidence (tester)
Open `airside-demo.json` as in OWNER_GUIDE step 0. In both themes at zoom 0.5, 1 and 2 save crops under `docs/tasks/t_142de9c2/`: (a) X1/X2 crossing with no junction: the break is visible and the ducts look unconnected; (b) X2 box-selected: halos visible outside the casing; (c) C1 `out`, R1 `in` and R2 `in` with a straight approach: marker triangles visible. Also replace TEST_REPORT's "CI: see final section" with the exact-head run links and align the baseline count.
