# OWNER_GUIDE: P2-T10 Selection, move, nudge and shortcuts

Kanban card: t_a3d300b6

## What changed and why
The canvas can now be edited with the mouse and keyboard. You can select (click, Ctrl/Cmd+click, Shift+click, drag a box), drag selected things (pipes follow, one undo step), nudge with the arrow keys, and use Delete, copy/cut/paste, undo/redo and Esc. The arrow keys now move exactly one grid step in every case, including junctions. That was the v1 bug: React Flow snapped the junction's half-cell offset twice, so it moved two steps right/down and not at all left/up. v2 has no such snapping: one window-level handler calls `moveSelection(±1)`.

Main is still not owner-usable until later wave-5 tasks land (placing by pointer, pipe drawing). Keep using `release/v1`.

## Run it
```
cd ui && npm ci && npm run dev
```
Open the printed URL. Add objects with the Palette buttons.

## Manual checks
1. Click a component: it is selected. Ctrl/Cmd+click another: both selected. Shift+click one: it drops out. Click empty space: cleared.
2. Drag on empty space: a blue box shows; on release everything fully inside is selected. Hold Ctrl/Cmd to add.
3. Drag a selected component: everything selected moves; JSON updates on release; Ctrl+Z undoes it in one step.
4. Select a junction, press the four arrows: one grid step each, no page scroll. Try it with a component selected too, and at different zoom levels.
5. Ctrl/Cmd+C then move over the canvas and Ctrl/Cmd+V: copies appear centred on the pointer. Ctrl+X cuts. Delete removes the selection.
6. Click into an Inspector field and press Backspace/arrows/Ctrl+Z: only the text changes.
7. Esc while dragging cancels the drag.

## Files worth reading (in order)
1. `ui/src/canvas/keyboard.ts`: the shortcut table.
2. `ui/src/canvas/select/selectGestures.ts`: click, drag-move, box gesture.
3. `ui/src/canvas/select/BoxOverlay.tsx`: the selection rectangle.
4. `ui/src/canvas/keyboard.test.tsx`: nudge regression (100 presses, junctions, negative coordinates), shortcut routing, text-field guard, v1 snapping characterization with the real `snapPosition`.
5. `ui/src/canvas/select/select.test.tsx`: click, box, drag, Esc, zoom tests.
6. `ui/src/canvas/stubs.test.tsx`, `canvas.test.tsx`: stub-era assertions updated.

## Tests
`npm test` in `ui/`: 1005 tests in 41 files (was 950 in 38: +23 keyboard, +21 select, +14 tester keyboard tests in `canvas/keyboard.tester.test.tsx`, −3 stub-era tests). Lint, typecheck and build are clean.

## Known limits
- jsdom cannot measure nodes or scroll, so real zoom levels, page scrolling, middle-drag pan and macOS Cmd are for the tester's real-browser run. The jsdom tests use a stand-in viewport and `metaKey` events.
- Pipe segment clicks/drags belong to P2-T13; for now a segment click uses T9's default selection.
- Esc also cancels placement/pipe tool; T11/T12 own the tools themselves.
