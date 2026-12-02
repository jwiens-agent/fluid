# P2-T9 UI switch-over: test handoff

Card `t_a272af06`. Branch `wt/t_a272af06` (the card text names `feat/p2-t9-switch-over`, which does not exist; the work is on the card's own branch, based on main `6353091`).

Scope (PLAN section 20, P2-T9): the editor store (16.2), the viewport-only canvas shell (16.1), the click-selection dispatcher, every stub module of section 17, and the consumers (Inspector, JSON view, Calculate, Issues, New drawing, persistence) moved to the v2 `doc`. `ui/src/model/**` is untouched except two deletions (`serialize.ts`, `connections.ts`) with their tests. No new dependency.

## Setup

```
cd ui
npm ci
```

## Full suite (run before and after any test you add)

```
cd ui
npm run lint
npm run typecheck
npm test
npm run build
```

Expected: lint and typecheck clean, `Test Files  38 passed (38)`, `Tests  950 passed (950)`, build succeeds (the 500 kB chunk warning is expected and not an error).

Counts of the files this card owns: `store.test.ts` 54, `canvas/canvas.test.tsx` 40, `canvas/stubs.test.tsx` 8, `inspector/Inspector.test.tsx` 21, `inspector/tester.integration.test.tsx` 3, `json/JsonView.test.tsx` 5, `results/results.test.tsx` 25, `storage/persistence.test.tsx` 25, `storage/persistence.fixtures.tester.test.tsx` 22, `api/client.test.ts` 12.

Removed with their code: `model/serialize.test.ts`, `model/connections.test.ts`, `store.tester.test.ts`, `canvas/canvas.tester.test.tsx` (every case tested React Flow connect/drag or the old `nodes`/`edges` store, which no longer exist). `canvas/edges/PipeEdge.tsx` is deleted (it had its tests inside `canvas.test.tsx` and `results.test.tsx`, which were rewritten).

CI: confirm `ci` and `portability (windows)` are green on the exact head. `portability (macos)` is ignored (owner decision). If a check is missing only because of GitHub problems, block with kind `transient`.

## Acceptance criteria and where they are covered

| AC | Automated | Real browser (tester) |
|---|---|---|
| 1 store | `store.test.ts` | none |
| 2 canvas | `canvas.test.tsx`, `results.test.tsx` | cases B1 to B8 below |
| 3 P2-8c storage | `persistence.test.tsx` ("P2-8c" block) | case C1 |
| 4 JSON view | `JsonView.test.tsx`, `inspector/tester.integration.test.tsx` | case D1 |
| 5 interim gaps only | `stubs.test.tsx`, "other tools" and "stub keyboard" cases in `canvas.test.tsx` | case E1 |

## A. Store (AC1), all in `store.test.ts`

1. Each of 11 document actions (`addObject`, `deleteSelection`, `updateParameters`, `rename`, `setColor`, `moveSelection`, `dragSegment`, `cut`, `paste`, `loadDocument`, `clearDrawing`) adds exactly one history entry whose `past` snapshot is the previous `doc`, sets `result` to null, clears `future`.
2. Finishing a pipe (`pipeClick` then `pipeEscape` with a segment) is one entry; earlier clicks are none.
3. No-ops add no entry and keep `result` and `revision`: delete with empty selection, same value, invalid value (`dt_f: 0`, refused by the model), unknown id, same name, same colour, colour on a junction, move with empty selection, move beyond ±1,000,000 (refused), cut with no component, paste with empty clipboard, `pipeClick` with the pipe tool off, undo/redo with nothing to do, `clearDrawing` on an empty drawing.
4. Undo and redo restore `doc` by reference and by JSON, bump `revision` by 1 each, clear `result`, drop vanished ids from `selection`, cancel a gesture and drop a pipe draft.
5. Coalescing: same key merges into one step; `endCoalesce` or another key starts a new step.
6. Selection, tool, gesture, pointer, notice, field validity, calc state, result and copy add no history entry and (except `setResult`) keep `result`.
7. `addObject` outside ±1,000,000 returns `''`, changes nothing and sets the notice "Not enough room here: the drawing area ends at ±1,000,000." Same for paste (R-VALID ruling item 4).
8. `selectShownDoc` applies a move or segment gesture from the original `doc`, is memoized, and never changes `doc`.

## B. Canvas (AC2). Automated in `canvas.test.tsx`; real-browser steps for the tester

Automated: node px from grid (C1 at (22,11) → translate(400px,200px); J1 at (13,10) → (250px,190px); B1 (7,11) → (100px,200px); negative coordinates); one `path.pipe-path` per pipe whose `d` is the route in px; pipe colour applied, uncoloured pipes use `var(--pipe-default)`; component colour on outline and type label; selected halos; move gesture drawn from `shownDoc`; no `.react-flow__handle`, no `.react-flow__edge`, nodes not `draggable`/`selectable`/`connectable`; `colorMode` follows the theme; click selection (plain, Ctrl, Cmd, Shift, pane click, drag on pane, middle button); every segment has a hit path; notice shows and clears after 4 s.

Real browser. Use Playwright with headless Chromium installed in `/tmp` (never in the repo), the Vite dev server and, where noted, the real engine from the Rust toolchain under `/Users/jwiens/hermes-workspace/.rt` (do not run installers). Make the harness race-free: retry on a busy port, wait for the server before the first request.

Start (two terminals; pick free ports and pass `FLUID_ADDR` and `FLUID_API_URL`):

```
FLUID_ADDR=127.0.0.1:18080 cargo run -p fluid-api
cd ui && FLUID_API_URL=http://127.0.0.1:18080 npm run dev -- --port 15173
```

Load a fixture: open the app once, then set `localStorage['fluid.drawing.v2']` to the compact JSON string of `schema/examples/v2/valid/ac5-bent.json` and reload. (Loading never rewrites storage, so check the stored string stays as you set it until you edit.)

- **B1 Rendering.** Load `ac5-bent`. Expected: B1 at screen px (grid 7,11), C1/C2/C3 in a column at x=22, junctions J1 (13,10) and J2 (13,20), eight pipes, bent routes with right-angle corners exactly on grid lines (the background grid is 20 px). Every pipe end touches a port dot or junction. Do the same for `ac5-parallel-coils` and `ac5-backwards`.
- **B2 Click selection.** Click a component, a junction, a pipe segment. Expected: only that object gets the blue two-tone halo; the Inspector tab shows it; a click on a pipe highlights the whole pipe. Ctrl/Cmd+click adds, Shift+click removes, click on empty canvas clears.
- **B3 Pan and zoom.** Middle-button drag pans (drawing follows the pointer). Wheel zooms around the pointer. Left-drag on empty canvas does **not** pan.
- **B4 No React Flow behaviour.** Left-drag a component: it does not move and nothing is selected by React Flow itself (only our click selection). Drag from a port dot: no connection line appears. Left-drag a box over several objects: no React Flow selection box and no selection change. Press Delete, Backspace and the arrow keys with a selection and focus on the canvas: nothing happens (they arrive in P2-T10, see E1).
- **B5 Colours.** In `ac5-bent` B1, C1, C2, C3 have red, blue, green, orange outlines and type labels (fill stays the theme's); pipes P1.. show their own colours; uncoloured pipes use the default.
- **B6 Dark mode.** Switch the toolbar to Dark. Expected: uncoloured pipes and junction dots are white (`#ffffff`), and the React Flow container has the class `dark`. Light: `#1f1f1f`.
- **B7 Calculate on `ac5-bent` (real engine).** Press Calculate. Expected: status "Calculated", labels on the pipes and result blocks under the nodes. Numbers equal the v1 AC5 values within 0.5%: B1 8,151 lb/hr, C1 2,995, C2 2,662, C3 2,495 lb/hr. `ac5-bent` is drawn with `a` upstream on every pipe, so the interim bridge (which reads `a`/`b` as `from`/`to`) solves it. **Report the result.** `ac5-backwards` (every pipe reversed) needs the real direction solve of P2-T3, which is not merged: if it fails only for that reason (for example `reverse_flow`), note it and do not count it as a defect. Do not work around it in the UI.
- **B8 Resize.** Resize the window: the drawing does not jump (React Flow tracks the container).

## C. P2-8c byte-identical reload (AC3)

- **C1 (browser).** Put the compact JSON of `ac5-bent` into `localStorage['fluid.drawing.v2']`, reload, read the string back from storage: identical. Then make an edit in the Inspector (for example change C1's Load), wait 600 ms, read storage: it equals the JSON view's compact form. Reload again: the app shows the same drawing and the stored string is unchanged.
- **C2 (jsdom).** `persistence.test.tsx`, "P2-8c": stored string → load → `JSON.stringify(doc)` identical, and edit → autosave → reload identical.

## D. JSON view (AC4)

- **D1.** Open the JSON tab. Expected: pretty JSON of exactly the current `doc` (`version: 2`, `components`, `nodes`, `pipes` with `route` points). Add a component with the palette, change a parameter, undo (not bound to a key yet; use the store in the test, not the browser): the text updates at once.

## E. Interim gaps (AC5)

- **E1.** These do not work in this task and are not defects (PR section "main not owner-usable until wave 5"): dragging objects, arrow-key nudging, keyboard shortcuts (undo, redo, copy, cut, paste, Delete, Esc), the Pipe tool and pipe drawing, pointer placement and the palette Pipe button, segment dragging, box selection, and, from P2-T15/T16, the colour row, file open/save and the `fluid.drawing.v1` fallback. Palette buttons still add at the viewport centre. The Inspector Delete button and `New drawing` still work.

## Edge cases and failure paths

- Corrupted storage (not JSON, schema-invalid, bad geometry, a dangling pipe end, a fractional position) starts empty, shows the red notice, and leaves the stored value untouched until the first edit (`persistence.test.tsx`).
- Invalid Inspector values (`0`, negative, `abc`, `Infinity`, 300 °F) show the inline message, are not committed, disable Calculate, and the document and history are unchanged (R-VALID item 5, `Inspector.test.tsx`).
- The stub keyboard handler never calls `preventDefault` (`stubs.test.tsx`).
- A result arriving after an edit is dropped (`results.test.tsx`).

## Notes for the tester

- `src/test/setup.ts` gained a `PointerEvent` stand-in (jsdom has none, so button, coordinates and modifiers were lost). It is test infrastructure only.
- Pipe hit paths (12 px transparent strokes in `PipeLayer.tsx`) and a default click selection for pipes and nodes live in T9 so that left-click selection can be checked now. P2-T10 and P2-T13 replace them through the stub modules.
