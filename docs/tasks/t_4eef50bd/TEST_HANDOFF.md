# Test handoff: V2.1.1-T11 Junctions move with a moved segment

Branch `feat/v2-1-1-t11` (from main 774b5bf). UI only: `ui/src/model/routing.ts`. No engine or schema change.

## Setup
```
cd <worktree>/ui
npm ci
```

## Full suite
`npx vitest run` → **2656 passed, 139 files**. Also `npm run typecheck` and `npm run lint` are clean.

## Test cases (new file `ui/src/model/segmentJunction.test.ts`, 15 tests)
Star drawing: junction J (5,5) with P1 (open end → J, horizontal (0,5)-(5,5)), P2 (J → junction K (5,0), vertical), P3 (J → open end (10,5)).
1. Move P1 segment 0 by (0,1) (`moveSelected`, the gesture and nudge path). Expect J at (5,6), P1 `[(0,6),(5,6)]`, P2 `[(5,6),(5,0)]`, P3 `[(5,6),(10,6)]`, all rectilinear, result passes `parseDrawing`. Criterion 1.
2. Same move: `a`/`b` of P1, P2, P3 are unchanged (no connection change except by the R30 geometric rule). Criterion 1 + R30.
3. `dragSegment(doc, P1:0, 1)` gives the same result as 1. Criterion 1.
4. Move by (0,-4): P2 shrinks to `[(5,1),(5,0)]`. Move by (0,-5) (J lands on K): the result stays rectilinear, no zero-length segment, valid.
5. Move by (0, 2,000,000): refused; the returned document is the same object as the input. Criterion 3.
6. Cases 1 to 5 are run twice: pipes (water view) and ducts (airside lens through `withLens`/`viewDoc`). Criterion 4.
7. Multi-segment pipe Q (A, K): only the end segment at K carries K; moving the middle segment moves no junction. An open stub on K travels with it.
8. A one-segment pipe between two junctions moves both junctions.
9. The input document is never mutated. A selected junction still moves by the full delta.

## Existing tests edited under L87 (rule replaced: R27)
Each asserted that a junction end stays put and gets a jog; the junction now moves and there is no jog. No connector assertion changed.
- `routing.test.ts`: "an end segment attached to a junction gets a jog at the b end", "an open end moves with the segment" (the m3 case at junction J1).
- `routing.tester.test.ts`: "with a fixed end, a nudge across the first segment inserts a jog at the end" (end is a junction).
- `routing.selected.test.ts`: "Up/Down move a horizontal segment…", "a fixed end with its end segment selected gets a jog", "two adjacent segments of one pipe", "two non-adjacent segments of one pipe", "segments on two pipes together with a component and a junction", "the single-segment case…", "keeps selection order with a case-3 pipe…".
- `routing.property.test.ts`: the drag property no longer expects other pipes on a carried junction to be unchanged.
- `segmentGestures.test.tsx`: "keeps the attached end and adds a jog at a junction end segment" became "carries the junction with a junction end segment (R27, no jog)".
Check that the connector tests ("…attached to a connector gets a jog and the end stays fixed", and the others) are unedited: `git diff main -- ui/src | grep connector` shows nothing removed.

## Edge cases to try by hand
- Drag an end segment on a junction with the mouse, then Ctrl+Z once: everything returns (one step).
- Nudge with arrow keys across and along an end segment: across moves the junction, along does nothing.
- A segment end on a component connector still jogs.
- Switch to the Airside view and repeat with ducts.
- Drag so the move leaves the drawing area: notice shows, nothing changes.

## Known behaviour
A pipe on the carried junction whose far end is open travels whole (existing junction-move rule). A far end on a connector or another junction stays put and the pipe stretches.
