# Test handoff: P3.2-T8 Default connector layout for new components

Branch `feat/p3-2-t8-default-layout` (local worktree branch `wt/t_e9edbfee`), from main 51cbeac. Spec: SPEC R17.8, PLAN 47.1 and the ghost part of 46.2.

## Setup (exactly as typed)

```
cd ui
npm ci
npm run lint
npx tsc -b
npm test
npm run build
```

Expected: lint and tsc print no errors; `npm test` ends `Test Files 90 passed (90)`, `Tests 1812 passed (1812)` (1812 = 1803 existing + 9 new in `defaultLayout.test.tsx`); build prints `built in`.

For the browser (two terminals, both from the repo root):

```
# terminal 1: engine API on http://127.0.0.1:8080
cargo run -p fluid-api
# terminal 2: UI on http://localhost:5173
cd ui && npm run dev
```

Use Chromium on <http://localhost:5173>.

## What changed

- `addObject(doc, object, at, layout?)` in `ui/src/model/ops.ts` stores `canonicalConnectors(layout)` for a component. Default layout or no layout gives no `connectors` key. Junctions ignore it.
- Store `addObject(object, at, layout?)` passes it through.
- `placeTool.ts` passes `usePrefs.getState().defaultLayout`.
- `GhostLayer.tsx` draws `ConnectorMarkers` with the preferred layout (subscribed) and wraps the type text in `.node-label`.

## Automated cases (`ui/src/canvas/place/defaultLayout.test.tsx`)

1. All 12 layouts: `addObject(doc,'coil',at,L).connectors` equals `canonicalConnectors(L)`. (AC 1)
2. Default or no layout: no `connectors` key and `JSON.stringify` equals today's. (AC 1)
3. Junction ignores layout. (AC 1)
4. Edge control and refusal: ±1,000,000 accepted, one past refused, same for every layout. Note: `parseDrawing` checks positions only, not port spots, so no point exists where only the layout is refused; the plan's "otherwise" branch applies. (AC 1)
5. With `defaultLayout` `{top, switched:true}`, boiler, chiller, coil are placed with it, each one undo step. (AC 2)
6. Default preference: no `connectors` key on a placed component.
7. Ghost markers equal `markerPoints(L, port)`, ghost has one `.node-label`, ghost follows a later preference change. (AC 2)
8. Paste keeps own layout: default stays keyless, `right` stays `{sides:'right'}`, whatever the preference. (AC 2)
9. Changing or resetting the preference leaves `doc` identical. (AC 2)

## Browser cases (Chromium)

Save evidence (screenshots, saved JSON) under `docs/tasks/t_e9edbfee/tester/`.

1. Open Preferences, set default layout to e.g. `top` (switched). Choose Boiler in the palette and move over the canvas. Expected: the ghost's two triangles are at the top, matching the picker; the ghost shows its type text centred.
2. Click to place. Expected: the placed boiler's triangles are in the same spots as the ghost. Repeat for Chiller and Coil with two other layouts (three different defaults in total). Each placement is one Undo (Ctrl/Cmd+Z removes exactly that component).
3. Draw a pipe to a new component. Expected: it attaches at the new spots.
4. Components placed before the change keep their old layout. Select one, copy, paste: the pasted copy has the original's layout, not the preference.
5. Change the preference again: existing components do not change.
6. Preferences > Reset to defaults. Place a boiler. Expected: today's layout (in on left, out on right).
7. Set a non-default layout, reload the page. Expected: the setting is still there; a new component and ghost use it.
8. Save to file. Expected: `connectors` appears only on components with a non-default layout; default-layout components have no `connectors` key.

Failure paths: Esc cancels the ghost and places nothing; a refused placement near ±1,000,000 shows the "no room" notice and keeps the ghost.

## Full suite

`cd ui && npm test` → 90 files, 1812 tests, all passing (before this card: 89 files, 1803 tests; the new file adds 9).
CI: `ci` and `portability (windows)` must be green on the final head. `portability (macos)` is ignored (owner decision).
