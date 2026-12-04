# P3-T7 owner guide: pressing and dragging a mixed selection

## What changed and why
Before, pressing a selected segment or using Ctrl/Shift on a component threw away the selected segments, so a mix of segments, components and junctions could not be dragged together. Now the 25.2 table works in full: pressing any selected object keeps the selection, a drag moves all of it (one undo step), and a click without movement narrows to the clicked object. Ctrl/Cmd add, Shift removes and never drags, and a Ctrl+box selection keeps segments.

## Run it
```
cd ui && npm ci && npm run dev
```
Open the app, load `schema/examples/v2/valid/ac5-bent.json`.
1. Ctrl+click two segments, then Ctrl+click a component: all highlighted.
2. Press any of them and drag: all move together; highlights stay. Ctrl+Z puts everything back in one step.
3. Click one selected object without moving: only it is selected.
4. Start a drag, press Esc before releasing: nothing moves, nothing is undoable.
5. Shift+click a selected object: it leaves the selection.

## Files to read
1. `ui/src/canvas/select/selectGestures.ts` – node press: Ctrl/Shift keep segments, narrow-on-click counts segments, additive box keeps segments.
2. `ui/src/canvas/select/segmentGestures.ts` – segment press: no narrowing at press, narrow on release without drag.
3. `ui/src/canvas/select/mixedSelection.test.tsx` – new tests (15).
4. `ui/src/canvas/canvas.test.tsx` – one changed expectation.

## Changed expectations
- `canvas.test.tsx` "a pipe segment click selects the segment…": Ctrl+click on node C1 after a selected segment now keeps `segments = [P1:0]` (was `[]`, marked as an interim gap).

## Limits
`gestures.ts` `defaultClick` is unchanged (its select-tool branch is no longer reached, since both select handlers take every press). The files were not merged. Real-browser checks are left to the tester. Full suite: 1463 tests pass.
