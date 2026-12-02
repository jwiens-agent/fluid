# P2-T9 UI switch-over: owner guide

Kanban card: t_a272af06

## What changed, in plain words

The editor now keeps the **v2 drawing itself** (whole-number grid positions, pipes with their full routes) as its single source of truth. Before, it kept React Flow's pixel nodes and edges and converted them on the way out. React Flow is now only the viewport: pan, zoom, the grid background and the component boxes. Pipes are drawn by our own SVG layer, so bent routes, colours and (later) open ends are first-class.

Every edit is one undo step in memory (200 steps), the JSON view shows exactly what is saved and sent to the engine, and autosave writes the v2 document under the browser key `fluid.drawing.v2`.

This is the largest Phase 2 card, but it is mostly wiring: the logic already existed in the model files from earlier cards. This card also creates empty, typed placeholder files for every later feature, so the next cards (selection and nudging, placement, pipe drawing, segment dragging, Inspector colours, files) each own their own files and do not collide.

## main not owner-usable until wave 5

After this merges, keep using `release/v1`. These things do **not** work yet, on purpose:

- dragging objects, arrow-key nudging, keyboard shortcuts (undo, redo, copy, cut, paste, Delete, Esc), box selection (P2-T10);
- placing objects with the pointer and the Pipe palette button (P2-T11);
- drawing pipes with the Pipe tool (P2-T12);
- dragging pipe segments (P2-T13);
- the colour row in the Inspector (P2-T15);
- Save to file, Open file, and reading an old `fluid.drawing.v1` drawing (P2-T16). Until then an old drawing is not picked up. It is not deleted.

What does work: loading a v2 drawing from browser storage, left-click selection (click, Ctrl/Cmd+click adds, Shift+click removes, click on empty canvas clears), middle-button pan, wheel zoom, the palette (adds at the centre of the view), the Inspector (name, parameters, Delete), the JSON tab, Calculate, the Issues tab, New drawing, the theme switch, and the engine results on the canvas.

Calculate goes through the engine's interim bridge, which reads each pipe's `a` end as upstream. The `ac5-bent` fixture is drawn that way, so it should give the v1 numbers. A drawing with pipes drawn "backwards" (`ac5-backwards`) needs the real direction solve (P2-T3, not merged yet) and will not match until then.

## Run it on the Mac

```
cd ui
npm ci
npm run dev
```

In another terminal, from the repo root, start the engine if you want to press Calculate: `cargo run -p fluid-api`. Open http://localhost:5173.

## Step-by-step manual checks

1. **Load a drawing.** In the browser dev tools console run (replace the text with the contents of `schema/examples/v2/valid/ac5-bent.json`): `localStorage.setItem('fluid.drawing.v2', JSON.stringify(<the parsed JSON>))`, then reload. Expected: a boiler, three coils, two junctions and eight pipes with bends, on the grid. B1, C1, C2, C3 have red, blue, green and orange outlines; the pipes have their own colours or the default.
2. **Click selection.** Click a coil, then a pipe segment, then empty canvas. Expected: a blue halo on what you clicked; the Inspector tab shows it; empty canvas clears it. Ctrl/Cmd+click adds, Shift+click removes.
3. **Pan and zoom.** Hold the middle mouse button and drag: the drawing pans. Scroll the wheel: it zooms. Dragging with the left button does nothing (selection box and moving arrive later).
4. **Dark mode.** Click Dark in the toolbar. Expected: uncoloured pipes and the junction dots turn white; coloured ones keep their colours.
5. **JSON tab.** Open it: it shows the current document with `version: 2` and every pipe's `route`. Add a boiler with the palette: the text updates at once.
6. **Calculate.** With the engine running press Calculate on the loaded drawing. Expected: "Calculated", lb/hr, GPM and temperature labels, and about 8,151 lb/hr at B1 (v1 AC5 values).
7. **Reload keeps it exactly.** Edit a value in the Inspector, wait a second, reload. Expected: the same drawing, and the JSON tab text is unchanged.
8. **Bad stored data.** Set `localStorage['fluid.drawing.v2']` to `{bad`, reload. Expected: an empty drawing and a red notice; the stored text stays until you make an edit.

## Files worth reading, in order

1. `ui/src/store.ts`: the editor store. Each action calls one model function and records one history entry.
2. `ui/src/store.test.ts`: executable description of the store rules.
3. `ui/src/canvas/Canvas.tsx`: React Flow as a viewport only (all its own interaction switched off).
4. `ui/src/canvas/nodes.ts`: grid units to pixel positions for the boxes.
5. `ui/src/canvas/PipeLayer.tsx`: pipes as SVG: route, colour, halo, labels, click targets.
6. `ui/src/canvas/gestures.ts` and `gestureTypes.ts`: the one place pointer and keyboard events are routed.
7. The placeholder files for later cards: `canvas/select/selectGestures.ts`, `select/segmentGestures.ts`, `select/BoxOverlay.tsx`, `keyboard.ts`, `place/placeTool.ts`, `place/GhostLayer.tsx`, `pipe/pipeGestures.ts`, `pipe/DraftLayer.tsx`.
8. `ui/src/storage/persistence.ts`: the v2 key and the load/autosave rules.
9. `ui/src/inspector/Inspector.tsx`, `json/JsonView.tsx`, `results/CalculateButton.tsx`: the consumers.

## Known limits and what is not tested

- I could not run a real browser here (no Chromium). Everything was tested in jsdom. Panning, zooming and "React Flow does not drag, connect or box-select by itself" need the tester's real-browser pass.
- I did not run the engine against `ac5-bent` from the UI; the engine's own tests cover the fixture, and the tester runs the end-to-end Calculate.
- Pipes can pass over components (no collision checks, by design, Q-P2-3).
- The pipe click targets and the default selection are simple versions; P2-T10 and P2-T13 replace them.
- Test totals: 38 test files, 950 tests, all passing; lint, typecheck and build clean.
