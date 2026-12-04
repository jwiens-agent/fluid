# P3-T6: Store switch-over: segments in the selection

Kanban card: t_c89ac259

## What changed and why

Until now a selected pipe segment was a special "highlight" (`activeSegment`) that only
existed while its pipe was selected, and only one segment could be selected. Phase 3 needs
several segments selected together and moved with nodes in one step. The store now holds a
second list, `segments`, next to `selection`. Dragging or nudging goes through the combined
move rule from P3-T3 (`moveSelected`), so one drag or key press moves objects and segments
together and is one undo step. A move that would leave the drawing area is refused with one
notice and changes nothing. The store also gained `setConnectorLayout` and
`updateParametersMany` (the actions behind the P3-T8 and P3-T9 Inspector work).

## How to run it on the Mac

```
cd ui
npm ci
npm run dev
```

Open http://localhost:5173/, click **Open file…** in the toolbar and choose `schema/examples/v2/valid/ac5-bent.json`.

## Manual checks

1. Click a pipe segment. Expect a thick blue halo on that segment and a thin halo round the
   pipe. The Inspector shows the pipe.
2. Ctrl (Cmd on Mac) click another segment, also on a different pipe. Expect a halo on each,
   and the Inspector says `2 objects selected`.
3. Hold Ctrl (Cmd on Mac), press one of the selected segments and drag it sideways. Expect all
   selected segments to move (each only across its own direction) and stay selected. Undo once
   puts everything back. A plain press without Ctrl/Cmd narrows the selection to the pressed
   segment; moving the whole selection with a plain press is P3-T7.
4. Start a drag and press Esc before letting go. Expect nothing to change.
5. Start the same Ctrl/Cmd drag and press Esc while still holding Ctrl/Cmd, then release.
   Expect nothing to change.
6. With a segment selected, click **Open file…** and choose the same `ac5-bent.json` again.
   Expect the segment to stay selected.
7. Select two vertical segments and press the right arrow twice. Each press moves both one
   cell. Undo twice returns them.
8. Select one horizontal segment and press the right arrow: nothing happens (it can only move
   up or down). The up arrow moves it.
9. Select a segment and press Delete. The whole pipe goes. Ctrl+Z brings it back.
10. Press Esc with a segment selected. The selection clears.

## Files worth reading, in order

1. `ui/src/store.ts`: the `segments` field, `moveSelection`, the selection actions, `applyDoc` and `replaced` (segment keeping), `selectedObjectIds`, `selectShownDoc`, `selectShownSegments`.
2. `ui/src/canvas/select/segmentGestures.ts`: a segment press selects/adds/removes, a drag is a `move` gesture committed by `moveSelection`.
3. `ui/src/canvas/PipeLayer.tsx`: one halo per selected segment, pipe halo from `selectedObjectIds`.
4. `ui/src/canvas/keyboard.ts`, `ui/src/canvas/gestures.ts` (`defaultClick`), `ui/src/inspector/Inspector.tsx` (`Inspector()`): the small consumer changes.
5. `ui/src/store.segments.test.tsx`: the new tests (store rules, the nudge on the real Canvas, the Inspector).
6. The ported tests listed in the PR body.

## Known limits and not tested

- Interim gaps, closed by P3-T7: a plain press on an already selected segment still narrows
  the selection to it; Ctrl+click on a node and additive box selection still drop `segments`
  (those gestures belong to `selectGestures.ts`, not part of this task).
- The old segment-only refusal notice constant `NOTICE_SEGMENT_REFUSED` is gone; the single
  `NOTICE_MOVE_REFUSED` (same text) is exported from the store.
- `dragSegment` stays in the store but the canvas no longer calls it.
- A drag now starts after 4 px (or a whole grid step), like node drags; before, a segment
  drag started at the first whole-cell offset.
- Real-browser behaviour was not run by the developer; that is the tester's job. The jsdom
  tests cover the same flows.
