# P2-T13 owner guide: dragging pipe segments

## What changed and why

You can now click any straight piece of a pipe to select the pipe and highlight that piece, and drag the piece sideways. Neighbouring pieces stretch to keep every pipe horizontal and vertical. Ends attached to a connector or junction stay put and a small jog is added; open ends move with the piece. Zero-length pieces disappear. A drag never connects the pipe to anything it passes over. One drag is one undo step. A drag that would leave the ±1,000,000 drawing area is refused, with a notice. The routing maths already existed (P2-T7); this task adds the mouse handling and the highlight.

## Run it

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_bfcb0c7a/ui
npm ci
npm run dev
```

Load the example (there is no Open command until P2-T16): in the browser console run `localStorage.setItem("fluid.drawing.v2", await (await fetch("/@fs" + "<absolute path to>/schema/examples/v2/valid/ac5-bent.json")).text())` or paste the file text in place of the fetch, then reload.

## Manual checks

1. Click a pipe piece: the whole pipe gets a halo, the clicked piece a thicker one; the Inspector shows the pipe.
2. Drag the vertical piece sideways: live preview, then it stays after release.
3. Drag the piece next to a connector: the connector end stays and a jog appears.
4. Drag a piece onto another pipe: nothing connects (see the JSON view, `a`/`b` unchanged).
5. Undo once: the route is exactly as before.
6. Press Delete with a pipe selected: the whole pipe goes (keyboard handling from P2-T10 is on main and merged here).
7. Start dragging a piece, then press Esc (or Ctrl+Z) before releasing: the preview vanishes and releasing changes nothing (no undo entry, no notice).
8. Click without moving: selected, no undo entry.

## Files worth reading, in order

1. `ui/src/canvas/select/segmentGestures.ts`: press selects, move sets `gesture: segment`, release calls `dragSegment` once.
2. `ui/src/canvas/PipeLayer.tsx`: the thicker halo on the active segment (`activeSegmentIndex`), following the dragged piece during the preview.
3. `ui/src/canvas/select/segmentGestures.test.tsx`: 35 tests, including Esc and undo mid-drag cancellation.
4. `ui/src/canvas/stubs.test.tsx`: the segment stub row removed (3 stub rows remain).

## Test counts

52 test files, 1129 tests (after merging main). Lint, typecheck, tests and build pass locally.

## Known limits

- A refused drag (past the range edge) previews as the unchanged route and shows a notice on release; the model has no partial move.
- Releasing the mouse outside the browser window may not end the drag until the next pointer event (same as the other canvas gestures).
- Real-browser behaviour was checked by the tester (35 Playwright checks on the earlier head); the round-1 Esc/undo cancel is re-verified by the tester on the new head. `ci` and `portability (windows)` must be green; macOS portability ignored by owner decision.
- Crossing breaks, open-end markers and flow arrows are P2-T14.
