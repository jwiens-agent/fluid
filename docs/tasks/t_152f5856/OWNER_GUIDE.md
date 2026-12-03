# OWNER_GUIDE: P2-T14 Pipe rendering: crossings, open ends, flow direction

Kanban card: t_152f5856

## What changed and why
Pipes now look right on the canvas. Where one pipe crosses another without a junction, the vertical pipe is drawn with a 12 px break, so a crossing never looks like a connection. Any pipe end that is not connected shows a red open circle (with a tooltip) and is listed in a new "Drawing" group in the Issues panel, at once, before Calculate. After Calculate every pipe gets an arrow along the direction the engine computed (so a pipe drawn "backwards" shows the same arrow), and its result label moves beside the arrow so it no longer covers junction dots (the P2-T12 reviewer's note). Before Calculate, and after any edit, there are no arrows.

## Run it on the Mac
```
cd ui && npm ci && npm run dev
```
Open the printed URL.

## Manual checks
1. Place two connectors and draw two pipes so one crosses the other by clicking on empty grid only. Expect: a visible break on the vertical pipe; no junction.
2. End a pipe on another pipe. Expect: a junction dot and no break.
3. Draw a pipe and press Esc. Expect: red circles at the open ends and a "Drawing" group in the Issues panel; clicking the row selects the pipe. Connect the end: both disappear.
4. Open `schema/examples/v2/valid/ac5-backwards.json`, press Calculate. Expect: an arrow on every pipe along the flow; labels beside the arrows. Move anything: arrows go away.
5. Switch theme: gap, caps and arrows stay visible.

Tests: `cd ui && npm test` gives 54 files, 1152 tests passing (18 new in `ui/src/canvas/pipeRendering.test.tsx`, 5 tester tests in `pipeRendering.tester.test.tsx`).

## Files to read, in order
1. `ui/src/results/issues.ts`: `openEnds()` and the open-end message.
2. `ui/src/canvas/PipeLayer.tsx`: `gapMap`, `strokePath` (gaps), caps, arrow and label placement.
3. `ui/src/results/IssuesPanel.tsx`: the Drawing group and the dedupe of the engine's `pipe_open_end`.
4. `ui/src/canvas/pipeRendering.test.tsx`: the 18 new tests.
5. `ui/src/canvas/canvas.test.tsx`: one assertion changed (crossed pipes are drawn in pieces).

## Known limits
- Collinear overlaps and a bend touching another pipe get no gap (documented in the plan).
- The ac5-backwards arrow test uses a fixed result (all `b_to_a`), not the live engine; the tester checks the real engine.
- Styling of the new parts is inline in PipeLayer (CSS files are outside the card's file list).
- Not tested here: a real browser, both themes.
