# TEST_HANDOFF: P2-T10 Selection, move, nudge and shortcuts (card t_a3d300b6)

Branch `wt/t_a3d300b6`. Files: `ui/src/canvas/select/selectGestures.ts`, `select/BoxOverlay.tsx`, `canvas/keyboard.ts` and tests. T9's `stubs.test.tsx` and two `canvas.test.tsx` tests asserted the stub behaviour (no keyboard, no box) and were updated.

## Setup
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint clean (0 warnings), typecheck clean, **1005 tests pass in 41 files** (main was 950 in 38; +23 in `canvas/keyboard.test.tsx`, +21 in `canvas/select/select.test.tsx`, +14 in the tester's `canvas/keyboard.tester.test.tsx`, −3 removed stub-behaviour tests). Build succeeds.

Browser checks: `npm run dev` (API not needed for these). Install Playwright and headless Chromium in `/tmp`, never in the repo. Place objects by Palette buttons (junction/boiler/coil) or load an example.

## Test cases (real browser)
Grid = 20 px at zoom 1. Read positions from the JSON view.

1. **P2-4 click selection.** Click component: only it selected. Ctrl+click and Meta+click another/junction: added. Shift+click a selected one: removed. Click empty canvas without moving: selection cleared.
2. **P2-4 box.** Drag on empty canvas: a blue box shows while dragging. On release only objects whose whole 4×2 box (component), point (junction) or every route point (pipe) is inside are selected; selection is replaced. With Ctrl/Meta held at drag start the result is added to the existing selection. Press Esc mid-drag: box vanishes, selection unchanged.
3. **P2-4 pan.** Middle-drag pans, no box and no selection change. Wheel zooms.
4. **P2-4 drag-move.** Drag a selected component with a junction and a component selected: all move by the same whole number of grid steps, pipes follow (end follow per PLAN 16.4), the JSON changes only on release, ONE Ctrl+Z restores the JSON byte for byte, Ctrl+Y redoes. Drag under 4 px = click, no history. Press Esc mid-drag: nothing moves.
5. **P2-4 Delete / copy / cut.** With a mixed selection, Delete (and Backspace) with focus on the canvas deletes all of it incl. attached pipes. Copy/cut act on the components of the selection.
6. **P2-2 clipboard.** Select 2 components, Ctrl+C, move the pointer over the canvas, Ctrl+V: copies get next free ids, same layout, box centre on the pointer's grid point; new copies selected. Repeat with Meta. Pointer outside the canvas: paste lands on the viewport centre.
7. **P2-3 undo/redo.** After add, delete, move, nudge, paste, cut, and an Inspector edit: Ctrl+Z (and Meta+Z) steps back, Ctrl+Y / Ctrl+Shift+Z forward, JSON identical to the earlier state each time.
8. **P2-5 nudge.** At zoom 0.5, 1 and 2, for (a) one junction (include negative coordinates), (b) one component, (c) mixed selection of components and junctions: press 100 mixed arrow keys. After each press every selected object has moved exactly 1 grid unit in the pressed direction (JSON before/after), the page never scrolls (`window.scrollX/Y` stay 0), `defaultPrevented` is true. Also check focus after an Inspector edit then click canvas.
9. **R4 root cause on `release/v1`.** On release/v1 select one junction and press → : it moves 2 steps (40 px); press ←: it does not move. In a mixed selection ← moves components but not the junction. On this branch both are ±1.
10. **Text fields.** Focus an Inspector input or the JSON textarea: Delete/Backspace/arrows edit text, Ctrl/Meta+Z/C/X/V use the native text behaviour, the drawing does not change.
11. **Esc order.** Gesture first, then pipe tool, then placement, then selection clear.

## Edge cases
- Arrow with empty selection: not prevented, nothing changes. Arrow/Delete with focus outside the canvas (e.g. on Palette): nothing.
- Shift+press on a node removes it and does not start a drag.
- Plain press on one node of a multi-selection then drag moves all; click without drag narrows to that node.
- Ctrl+Alt combinations are ignored.

## Not covered by jsdom
Real zoom levels (jsdom tests use a stand-in viewport at 0.5/1/2 for the drag/box maths), page scrolling, middle-drag pan, macOS.

## CI
Needs green `ci` and `portability (windows)`. `portability (macos)` ignored (owner decision).
