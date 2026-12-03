# P2-T13 test handoff: pipe segment selection and dragging

Branch `wt/t_bfcb0c7a` (from main 31eb28b). Card `t_bfcb0c7a`.

## Setup

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_bfcb0c7a/ui
npm ci
```

## Full suite (expected counts)

```
npm run lint        # no output errors
npm run typecheck   # no errors
npm test            # 52 files, 1129 tests, all pass
npm run build       # succeeds
```

New in this task: `src/canvas/select/segmentGestures.test.tsx`, 29 tests. `stubs.test.tsx` lost its one `segmentGestures` row (it is no longer a stub). The stub test runs 3 rows, not 4. Targeted run: `npx vitest run src/canvas/select` gives 29 passed.

## Files changed

`ui/src/canvas/select/segmentGestures.ts` (filled), `ui/src/canvas/PipeLayer.tsx` (active-segment halo), the new test file, and `ui/src/canvas/stubs.test.tsx` (outside the plan's Files list: only removes the segmentGestures stub row, which has to change once the stub is filled). `store.ts` and `ui/src/model/**` are untouched. The default segment-click code in `gestures.ts` stays; the filled handler takes the event first, so it never runs for segments.

## Test cases (P2-8a), real browser

Run `npm run dev`, open the printed URL, load the AC5 bent example (File > Open `schema/examples/v2/valid/ac5-bent.json`, or draw a bent pipe with the pipe tool: click start, click two bends, click end). Use Playwright with headless Chromium installed in /tmp. In the bent example P1 runs (9,11) (10,11) (10,8) (13,8) (13,10); one grid cell is 20 px at zoom 1.

| # | Do | Expected | Criterion |
|---|---|---|---|
| 1 | Click each of the 4 segments of P1 in turn | Pipe P1 is highlighted (halo) with a thicker halo on the clicked segment; Inspector shows pipe P1; no undo entry (Undo stays disabled) | P2-8a select |
| 2 | Press on the vertical segment at x=10, drag 2 cells right, release | Preview moves live; on release route is (9,11) (12,11) (12,8) (13,8) (13,10); every segment horizontal or vertical; the segment stays highlighted | P2-8a drag, neighbours follow |
| 3 | Drag the horizontal middle segment up 2 cells | Route (9,11) (10,11) (10,6) (13,6) (13,10); sideways drag component ignored | P2-8a |
| 4 | Drag the first segment (at B1) down 2 cells | B1 end stays at (9,11); a jog is added: (9,11) (9,13) (10,13) (10,8) ... | attached end + jog |
| 5 | Drag the last segment (at J1) right 2 cells | J1 end stays at (13,10); route ends (10,8) (15,8) (15,10) (13,10) | attached end + jog |
| 6 | Delete the first connection of a pipe so one end is open (or draw a pipe and press Esc mid-draw), drag the segment at the open end | The open end moves with the segment; no jog | open end |
| 7 | Drag the vertical at x=10 right 3 cells (onto x=13) | The run (10,8)-(13,8) disappears: route (9,11) (13,11) (13,10) | zero-length removed |
| 8 | Drag a segment across other pipes and over a connector, release over them | JSON view: every pipe's `a` and `b` are unchanged; no junction added; pipe count unchanged | never connects |
| 9 | Drag, release, press Undo once | Route is exactly the original; one Undo is enough; Redo reapplies | one undo step |
| 10 | Press on a segment and release without moving (or < half a cell) | No undo entry; segment stays selected | offset 0 is a click |
| 11 | Ctrl/Cmd+click a second pipe's segment; Shift+click it again | Both pipes selected, then second removed; no drag starts | selection |
| 12 | Select a pipe by clicking a segment, press Delete | The whole pipe is removed (one undo step) | Delete removes pipe |
| 13 | R-VALID: load a doc with an open pipe `[(0,999999),(5,999999)]` (via Open file), drag it 3 cells down | Nothing changes, no undo entry, notice "That move would leave the drawing area."; dragging 1 cell down works (y becomes 1000000) | R-VALID |

## Edge cases and failure paths

- Middle-click does not select (React Flow pans).
- Dragging with Ctrl/Shift held never moves the pipe.
- Drag back to the start before release: no change, no undo entry.
- Pointer released outside the canvas: handled by the container; if the release is never seen, the next press resets the state (no stuck gesture is committed).

## Counts

52 test files, 1129 tests (after merging main, with the round-1 cancel tests).

## CI

Needs green `ci` and `portability (windows)` on the final head. `portability (macos)` is ignored by owner decision.

## Round 1: cancelling a drag (Esc, undo)

Run `cd ui && npx vitest run src/canvas/select/segmentGestures.test.tsx`; the block "cancelling a drag (Esc, undo)" must pass (6 tests).
Browser checks (acceptance: architect decision on PR #31):
| # | Input | Expected |
|---|---|---|
| R1 | Press a segment of a bent pipe, move 2 cells, press Esc, release | Preview gone, no history entry, no notice, route unchanged |
| R2 | As R1, but after Esc move 1 px further before releasing | Preview does not come back; nothing committed |
| R3 | Commit one drag, press a segment, move, Ctrl+Z, release | Document equals the undone document; no other segment moved |
| R4 | Control: press, move, release without Esc | Exactly one undo step |
