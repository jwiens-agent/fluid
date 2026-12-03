# P3-T3: UI model: selected segments and the combined move rule

Kanban card: t_c59ecf82

## What changed and why
Phase 3 lets a selection hold pipe segments next to components and junctions. This task adds the pure model that decides what happens when such a selection moves (PLAN 25.4/25.5), plus small selection helpers. Nothing is wired to the store or canvas yet (later tasks P3-T6/T7 do that), so the running app behaves exactly as before.

- `moveSelected(doc, ids, segments, d)` moves components and junctions by `d`, translates or re-routes pipes, and shifts each selected segment sideways ("across" part of `d`, the "along" part is ignored), each at most once. A move that would leave the drawing area is refused whole and returns the input doc unchanged.
- With no segments it equals the Phase 2 `moveObjects`; with one segment and no ids it equals `dragSegment`.
- It returns remapped segment refs so a selected segment stays selected after the route is re-normalized.
- `selection.ts` gains `sameSegment`, `addSegments`, `removeSegment`, `shiftRemoveSegment`, `keepSegments`, `selectedObjectIds`.

## How to run
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
npx vitest run src/model/routing.selected.test.ts src/model/selection.segments.test.ts
```
Expected: everything green, 1188 tests in 56 files, 29 in the two new files.

## Manual checks
1. Run the focused command above: 29 tests pass. The test names read as the PLAN cases (worked example, jog, boundary).
2. `npm run dev` and use the editor: moving objects and dragging segments behaves as before (no wiring changed).
3. Open `routing.selected.test.ts`, find "the 25.4 worked example": result (7,6),(12,6),(12,10),(16,10) (the plan example shifted by (6,5)).

## Files worth reading, in order
1. `ui/src/model/routing.ts` (end of file): `moveSelected` and `levelPass`.
2. `ui/src/model/selection.ts` (end of file): the new helpers.
3. `ui/src/model/routing.selected.test.ts`: hand-built cases, boundary, randomized checks (fixed seeds, 30 s timeout).
4. `ui/src/model/selection.segments.test.ts`: helper tests.

## Known limits
- Refs on unknown pipes or bad indexes are ignored and dropped from a successful result (PLAN does not say they must be kept).
- Pipes in cases 1 and 2 keep their ref index as PLAN 25.5 states, with an out-of-range guard.
- Store, canvas, notices and arrow-key wiring are out of scope and untested here.
- Commits do not use `[skip ci]` (card instruction), so CI runs on each push.
