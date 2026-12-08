# Owner guide: clicking inside a component box selects the component

## What changed and why
Pipes are drawn in their own SVG layer above the component boxes, so when a pipe ran through a box (for example P5 through C1 in `ac5-parallel-coils.json`), clicking the middle of the box picked the pipe. Now a press inside a boiler/chiller/coil box always picks that component, for click, Ctrl/Cmd-click, drag and the Inspector. Pipes still draw on top and look the same, and pipes outside boxes are still clickable.

## Run it
```
cargo run -p fluid-api            # terminal 1: engine API, http://127.0.0.1:8080
cd ui && npm install && npm run dev   # terminal 2: UI, http://localhost:5173
```
Open the UI, then File > Open `schema/examples/v2/valid/ac5-parallel-coils.json`.

## Manual checks
1. Click the centre of C1 (and B1, C2, C3). Expected: the component is selected; the Inspector shows Coil / Boiler, not Pipe.
2. Shift+Right then Delete: the component moves, then the delete confirmation appears.
3. Ctrl-click the centre of a second component: both selected.
4. Drag from a component centre: it moves, pipes follow.
5. Click a pipe in open space: the pipe is selected.
6. Pipe tool: click a free port: a pipe starts.

## Files to read
1. `ui/src/canvas/gestures.ts`: `componentBoxAt` and the check in `pointerDown` (the whole fix).
2. `ui/src/canvas/componentHitPriority.test.tsx`: 11 new tests on the AC5 example.

## Limits
Tested in jsdom (box rectangles mocked) and the full suite (1823 pass); real-browser checks are for the tester. Only the select tool is changed; the pipe and place tools behave as before. There is no hover feedback in the app, so none was changed.
