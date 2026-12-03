# OWNER_GUIDE: P2-T14 Pipe rendering: crossings, open ends, flow direction

Kanban card: t_152f5856

## What changed and why
Pipes now look right on the canvas. Where one pipe crosses another without a junction, the vertical pipe is drawn with a 12 px break, so a crossing never looks like a connection. The break now stays open when the pipe is selected, when a segment is highlighted, and when the pipe has an issue outline (round 1 fix: those overlays used to paint a solid line across it). Any pipe end that is not connected shows a red open circle and is listed in a new "Drawing" group in the Issues panel, before Calculate. Hovering the pipe at the cap shows the tooltip "Open end: connect it or delete the pipe" (round 1 fix: the tooltip used to sit on a cap that cannot receive the mouse; it is now on the pipe itself, together with any engine issue text, and the pipe's hit area reaches over the whole cap). After Calculate every pipe gets an arrow along the direction the engine computed, and its result label sits beside it. If a crossing sits where the arrow would go (the midpoint of the longest segment), the arrow and label slide along the pipe to the nearest clear spot, so the crossing stays visibly broken: the "not connected" cue wins over the midpoint rule. Before Calculate, and after any edit, there are no arrows.

## Run it on the Mac
Calculate needs the engine API running; follow the README [Quickstart](../../../README.md#quickstart) (terminal 1: engine, terminal 2: UI). Then open the printed URL.

## Manual checks
1. Place two connectors and draw two pipes so one crosses the other on empty grid. Expect: a visible break on the vertical pipe; no junction.
2. Click the crossed vertical pipe away from the crossing so it is selected. Expect: the blue highlight is broken at the crossing too.
3. End a pipe on another pipe. Expect: a junction dot and no break.
4. Open the **Issues** tab, then draw a pipe and press Esc. Expect: red circles at the open ends and a "Drawing" group; clicking the row selects the pipe. Hover the red circle: the tooltip appears. To connect the end, start or finish a new pipe on the open cap: that creates a junction there and attaches the open end to it (PLAN 16.7); the circle and the Drawing row disappear.
5. Open `schema/examples/v2/valid/ac5-backwards.json`, press Calculate. Expect: an arrow on every pipe along the flow; labels beside the arrows; crossings still broken. Move anything: arrows go away.
6. Switch theme: gap, caps and arrows stay visible.

Tests: `cd ui && npm test` gives 54 files, 1159 tests passing (25 in `ui/src/canvas/pipeRendering.test.tsx`, 5 tester tests in `pipeRendering.tester.test.tsx`).

## Files to read, in order
1. `ui/src/results/issues.ts`: `openEnds()` and the open-end message.
2. `ui/src/canvas/PipeLayer.tsx`: `gapMap` (deduplicated breaks), `markMap` and `arrowSpot` (arrow clear of crossings), gapped overlays with butt caps, the pipe-level tooltip.
3. `ui/src/results/IssuesPanel.tsx`: the Drawing group and the dedupe of the engine's `pipe_open_end`.
4. `ui/src/canvas/pipeRendering.test.tsx`: the tests, including the "round 1" block (overlays, rerouted ac5-backwards, horizontal midpoint, tooltip).
5. `ui/src/canvas/canvas.test.tsx`: one assertion changed (crossed pipes are drawn in pieces).

## Known limits
- Collinear overlaps and a bend touching another pipe get no gap (documented in the plan).
- Result labels of neighbouring pipes can still overlap on dense drawings (cosmetic).
- If no clear spot exists on any segment, the arrow stays at the midpoint of the longest segment.
- The hit path of the segment that ends in an open end has a square cap (6 px beyond the end point) so the cap can be hovered.
- Unit tests use fixed results. The tester ran the live engine in headless Chromium (light and dark) on the earlier head: crossing, junction, caps, arrows, segment drag. The round-1 browser checks are for the tester to repeat on the new head.
- Styling of the new parts is inline in PipeLayer (no CSS edits were needed).
