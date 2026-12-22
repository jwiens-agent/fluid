# Tester handoff: V2.1.1-T8 Unplaced coils and the "Coils (n)" tab

Card t_ba1e2d6e, branch `feat/v2-1-1-t8`, from main `c92d139`. PLAN: section V2.1.1-T8, 70.1.3 to 70.1.6, 70.3, L87. Spec: R25.

## Setup

From the repo root:

```
cd ui
npm ci
```

For the manual and browser cases, from the repo root, in two terminals. Start the API first; Calculate needs it.

```
cargo run -p fluid-api
```

```
cd ui && npx vite --port 5271 --strictPort --host 127.0.0.1
```

## Full suite

```
cd ui
npm run typecheck
npm run lint
npm run build
npm test --silent
```

Expected: typecheck and lint print no errors, the build succeeds, and Vitest reports **157 files, 3003 tests, all passed**. (Baseline at `c92d139`: 154 files, 2958 tests.) If main is merged into the branch first, T7's tests add to these numbers.

## Automated cases

Run one file with `npx vitest run <file>` from `ui/`.

| # | File | What it checks | Expected | Criterion |
|---|---|---|---|---|
| A1 | `src/coils/coilsTab.test.tsx` | Drag from the tab in both views: ghost, grid snap, one undo step, lines connect; Escape, drop outside, lost pointer; label, empty message and count; row click, edit, Delete | 18 pass | 1, 3, 4 |
| A2 | `src/model/placement.test.ts` | One-view placement, the lens, placing, type switches from both views, edits, deletes, undo and redo, the owner's invariant | 23 pass | 2 |
| A3 | `src/coils/unplacedCalc.test.tsx` | Opens `v4/engine-invalid/air-coil-unplaced-airside.json` and `coil-unplaced-water.json`, presses Calculate, compares the posted drawing with the file, lists the errors | 2 pass | 5 |

The mocked responses in A3 are the API's full answers to those two files. To check them against the running API, from the repo root:

```
curl -s -H 'content-type: application/json' --data @schema/examples/v4/engine-invalid/air-coil-unplaced-airside.json http://127.0.0.1:5271/api/v1/calculate
curl -s -H 'content-type: application/json' --data @schema/examples/v4/engine-invalid/coil-unplaced-water.json http://127.0.0.1:5271/api/v1/calculate
```

Expected: the first gives `coil_no_air_flow` on C1 and on C2. The second gives `port_unconnected` four times: B1 `in` and `out`, C1 `in` and `out`.

## Real browser

`browser/run.cjs` drives Chromium through both views against the real API. It needs `playwright-core` in a scratch folder:

```
mkdir -p ~/scratch/<your-card-id>/pw && cd ~/scratch/<your-card-id>/pw && npm init -y && npm i playwright-core
```

Then, from the repo root with both servers running:

```
PW=~/scratch/<your-card-id>/pw CHROME=/opt/playwright/chromium-1255/chrome-linux-arm64/chrome node docs/tasks/t_ba1e2d6e/browser/run.cjs
```

Expected last line: `42 passed, 0 failed`. The run rewrites `browser/results.json` and the ten screenshots.

## Manual cases

Start each with **New drawing**.

| # | Steps | Expected | Criterion |
|---|---|---|---|
| M1 | Water view: Coil, click the canvas. Switch to Airside | No coil on the canvas; the tab says "Coils (1)" | 1 |
| M2 | Open the tab, drag row C1 onto the canvas, release | A ghost follows on the grid. C1 is placed there; "Coils (0)". Ctrl/Cmd+Z once: back to "Coils (1)" | 1 |
| M3 | Before M2, draw a duct that ends where C1's air connector will land, then place C1 there | The duct end connects, no open-end mark | 1 |
| M4 | M1 to M3 starting in Airside, finishing in Water with a pipe | The same, mirrored | 1 |
| M5 | C1 placed in both views with ducts. Set Coil type to Direct load | C1 leaves the Airside canvas and is not in the Airside tab; duct ends are open. One undo restores all | 2 |
| M6 | From M5 (Direct load), in Water set Coil type to Air side | Airside: "Coils (1)", not on the canvas. One undo makes it Direct load again | 2 |
| M7 | New drawing | "Coils (0)" in both views, with "Every coil is placed in this view." | 3 |
| M8 | One unplaced Air side coil and one Direct load coil placed in Water; go to Airside | "Coils (1)": the Direct load coil is not counted | 3 |
| M9 | Click a row, change a field, then press Delete | Fields show under the list; the coil stays unplaced after the edit; Delete removes it from both views. One undo restores it | 4 |
| M10 | C1 in Water only, unconnected. Calculate | Errors on C1: `port_unconnected` twice and `coil_no_air_flow` | 5 |

## Edge cases and failure paths

- Escape during a drag, then release over the canvas: nothing is placed, no undo step.
- Drop on the side panel, on the top bar, or outside the window: nothing is placed, and the next canvas click places nothing.
- A press that moves less than 4 px is a click (selects the row).
- A coil placed only in Airside and switched to Direct load is placed nowhere. It waits in the Water tab.
- Delete, undo and redo with an unplaced coil: no pipe or duct ever references a coil that is not placed in that view (owner decision, T4).
- Move, copy and cut do nothing to an unplaced coil.
- `coil-without-position.json` and `coil-unplaced-water.json` now open. `duplicate-id-across-networks.json` is still refused.

## Paste after this card

A coil pasted in the Water view is placed in Water only and waits in the Airside tab. In Airside, copy still takes rooms only, and pasting into the other view is still refused with the notice. The full rules are T13.

## Assertions changed under L87

All of these pinned the automatic second position (R20.3, interim 70.1.5) or the interim refusal. Each has a comment in the file.

| File | Change |
|---|---|
| `model/ops.test.ts`, `model/ops.v3.test.ts`, `model/coilDefault.test.ts` | A new coil has no `airside` |
| `model/views.test.ts` | A coil added in Airside has no water `position` |
| `canvas/place/airsideCoil.test.tsx`, `airsideCoil.tester.test.tsx` | The coil is in the other view's tab, not on its canvas |
| `store.views.test.tsx`, `t6.round1.test.ts` | A pasted coil is placed in Water only |
| `model/connect.compat.test.ts` | P1.b and P2.a of `coil-without-position.json` are open by design |
| `model/migrate.v4.test.ts`, `storage/fileio.round1.test.tsx` | The two files with a coil unplaced in Water open |

`App.test.tsx` and `side-panel.accessibility.test.tsx` changed because there is a fourth tab, not under L87.

## Files outside the 71.1 T8 list (flagged on the card)

`model/schema.ts`, `model/connect.ts`, `model/checkDrawing.ts`, `model/clipboard.ts`, `canvas/deleteGuard.ts`, `App.css`, `coils/coils.css` (new). `lens.ts` is in the list but needed no change.
