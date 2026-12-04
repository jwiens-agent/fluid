# P3-T7 test handoff: pressing and dragging a mixed selection

Branch `feat/p3-t7-mixed-selection-drag` (from main b4aa08e). Ignore `portability (macos)`; the final head needs green `ci` and `portability (windows)`.

## Setup
```
cd ui && npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean; `npm test` = 70 files, **1463 tests passed**; build succeeds.
Targeted: `npx vitest run src/canvas/select/mixedSelection.test.tsx` = 15 passed.

## Unit cases (mixedSelection.test.tsx, real Canvas, pointer events, fixture ac5-bent)
Selection / press, then drag by (+1,+1) grid:
1. Two segments of one pipe (P1:1, P1:2), press P1:2 -> doc changes, 1 history entry, selection (ids + segments) identical, undo gives identical JSON. (P3-1)
2. Segments of two pipes (P1:1, P3:1) -> same result.
3. C1 + J2 + segments P1:1, P3:1, pressing a segment, a component, or a junction -> all selected components/junctions move by (1,1); same selection afterwards; one undo step restores the JSON.
4. Click without movement on a selected component / segment of a mixed selection -> selection becomes only that object.
5. A pointerdown alone on a selected object leaves the selection unchanged (no narrowing at press).
6. Plain press on an unselected segment while others are selected -> only it selected, drag moves it.
7. Ctrl/Cmd click adds (keeps segments); Ctrl+drag moves the whole selection.
8. Shift removes (segment also removes its pipe from selection), never drags, doc unchanged.
9. Ctrl+box selection on empty pane keeps segments; plain box clears them.
10. Esc mid-drag, with and without Ctrl: gesture null, no commit, no notice, even after later move/up.
11. Gesture cleared mid-drag (undo/Esc effect) on a segment: nothing committed.
12. A drag by 1,000,001: doc unchanged, no history entry, `NOTICE_MOVE_REFUSED` set.

## Real Chromium checks (P3-1)
Run `npm run dev` in `ui/`, open the URL, load a drawing with several pipes (e.g. `schema/examples/v2/valid/ac5-bent.json` via Open file).
- Ctrl+click several segments on one pipe, then on different pipes: all show halos.
- Add components/junctions with Ctrl+click: mixed selection.
- Press any selected object and drag: everything moves; the selection (halos) is unchanged after release.
- Click without moving on one selected object: only it stays selected.
- Esc mid-drag (also holding Ctrl): preview vanishes, nothing changes, Ctrl+Z does not undo anything extra.
- One drag = one Ctrl+Z restoring the drawing exactly.
- Drag past ±1,000,000 not practical by mouse: use arrows (P3-2) if desired.
- Shift+press on a selected object: removes it, no drag.
- Optionally put scripts under `docs/tasks/t_9987fe6e/tester/`.

## Edge cases
- Single selected segment: press+drag still works as Phase 2.
- Press on a box-selected pipe's segment (not in `segments`) acts as an unselected press.
