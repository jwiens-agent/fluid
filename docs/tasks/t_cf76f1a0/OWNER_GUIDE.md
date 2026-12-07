# Owner guide: P3.2-T5 Canvas text

Kanban card: t_cf76f1a0

## What changed and why
The Preferences from T1/T3 now take effect on the canvas. Result text (node cards and pipe labels) uses the "Result text size" setting, component names and types use the "Component label size" setting (default 8 pt), and "Show results" hides or shows every result card and pipe label. Text stays the chosen point size at every zoom. Hiding results does not touch the drawing, results, undo history or saved file.

## Run it on the Mac
Two terminals, both in the repo folder:
```
cargo run -p fluid-api        # engine API on http://127.0.0.1:8080
```
```
cd ui
npm ci                        # first time only
npm run dev                   # UI on http://localhost:5173
```
Open http://localhost:5173.

## Manual checks
1. Open `schema/examples/v2/valid/ac5-parallel-coils.json` via Open file, click Calculate. Cards and pipe labels appear. Expect: text under boxes and on pipes.
2. Open Preferences, set Result text size 16. Expect: cards and pipe labels grow; zoom in and out, they stay the same on-screen size.
3. Set Component label size 16. Expect: type and name inside boxes grow, centred; long names are cut with "…" inside the box.
4. Click Show results in the toolbar. Expect: all result text disappears; arrows, red/amber outlines remain. Click again, it returns. Do the same from the Preferences dialog.
5. Reload the page. Expect: the Show results setting and sizes are kept.
6. Edit a name, toggle Show results, press Ctrl+Z. Expect: the rename is undone.

## Files to read, in order
1. `ui/src/canvas/canvas.css`: font sizes via `--result-font` / `--label-font`, new `.node-label`, `.node-name` max-width.
2. `ui/src/canvas/nodes/ComponentNode.tsx`: label wrapper, card gated on Show results.
3. `ui/src/canvas/nodes/JunctionNode.tsx`: card gated on Show results.
4. `ui/src/canvas/PipeLayer.tsx`: pipe label gated on Show results.
5. `ui/src/canvas/resultText.test.tsx`: the two font-size assertions updated.
6. `ui/src/canvas/prefsText.test.tsx`: new tests.

## Known limits
- Real-browser size measurements at all zooms are the tester's job; jsdom tests only check the CSS text and markup.
- At zoom 0.5 a two-line label can overlap connector markers (accepted).
- Local run: lint, tsc, 1737 tests and build pass. CI not yet run.
