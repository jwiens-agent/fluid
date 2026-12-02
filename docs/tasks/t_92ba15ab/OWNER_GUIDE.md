# T9 UI canvas: owner guide

Kanban card: t_92ba15ab

## What changed and why
The canvas placeholder is now a real drawing surface (React Flow) wired to the T8 store. You can add a boiler, chiller, coil or junction from the left palette, drag them (they snap to a 20 px grid), draw pipes from an `out` dot to an `in` dot, and delete things with Delete/Backspace. Invalid pipes are refused using the T8 rules, and deleting a node removes its pipes. The inspector, JSON view, saving and Calculate are other tasks and still show placeholders.

## Run it on the Mac
```
cd ui
npm ci        # first time only
npm run dev
```
Open http://localhost:5173/. No engine is needed for this task.

## Manual checks
1. Click Boiler, Chiller, Coil, Junction: four nodes appear at the centre of the canvas, each shifted one cell so no two share the same position (boxes may still partly overlap).
2. Drag a node: it snaps to the grid lines.
3. Drag from a node's right dot to another node's left dot: a square-cornered pipe with an arrow at the target appears.
4. Try out-to-out, in-to-in, a node to itself, or a second pipe on a used dot: nothing is drawn.
5. Select a node and press Delete: it and its pipes disappear.

## Files worth reading (in order)
1. `ui/src/canvas/Canvas.tsx`: React Flow set-up, snapping, delete keys, connection check, junction centring and `snapJunctionChanges` (rounds junction drag positions to the grid).
2. `ui/src/canvas/nodes/ComponentNode.tsx`: 80x40 node with `in` left and `out` right.
3. `ui/src/canvas/nodes/JunctionNode.tsx`: small circle with one source and one target handle, both centred exactly.
4. `ui/src/canvas/edges/PipeEdge.tsx`: square-cornered pipe with an arrow, drawn between handle centres.
5. `ui/src/canvas/Palette.tsx` and `viewport.ts`: palette buttons and how they find the viewport centre.
6. `ui/src/canvas/canvas.css`: styling.
7. `ui/src/canvas/canvas.test.tsx`: the component tests (18 now).

## Known limits
- Junction handles overlap at the centre (the outgoing one is on top); pipes can still end on a junction when dropped near it. This needs a real-browser check.
- A new node from the palette is nudged one cell diagonally if another node already sits at the centre cell.
- No drag-and-drop from the palette (optional in the plan).
- Not tested by the developer: the real browser (the sandbox blocks localhost). jsdom tests cover rendering, handles and palette; dragging pipes is covered by the T8 connection tests plus the tester's browser run.
- Test totals at this head: 12 files, 178 tests (170 dev + 4 tester + 4 added in the round-1 fix).
- Palette nudge avoids two nodes with an identical position; it does not prevent partly overlapping boxes.
- Round-1 fix (architect decision on PR #9): junction drag now snaps the junction's centre (Canvas rounds junction position changes to multiples of 20), the junction `out` handle is centred like `in`, and pipes are drawn between handle centres instead of the handle-box outer edges. Still not checked by the developer in a real browser (the sandbox blocks localhost and has no Chromium); the tester repeats the drag check.
