# Test handoff: V2.1.1-T12 Click and box selection of pipes and ducts

Branch `feat/v2-1-1-t12` (worktree branch `wt/t_be97c7ad`), UI only. No engine or schema change.

## Setup

```
cd ui
npm ci
```

## Full suite

```
cd ui
npx vitest run
npx tsc --noEmit -p .
npx eslint .
```

Expected: 146 test files, 2702 tests passed (before this card: 144 files / 2681 — the two new files are
`boxKinds.test.tsx` 14 tests and `pipeClick.test.tsx` 7 tests); tsc and eslint print nothing.
CI gate: green `ci` and `portability (windows)` on the final head.

## Automated cases (read the tests, then run them)

`npx vitest run src/canvas/select/boxKinds.test.tsx src/canvas/select/pipeClick.test.tsx`

| Case | Input | Expected | Criterion |
|---|---|---|---|
| Window needs every segment inside | L-shaped pipe, box over its first leg only | pipe not selected; box over all of it selects it | 2 |
| Crossing selects on any touch | box crosses the middle of a leg, no vertex inside | whole pipe selected | 2 |
| Same box, other direction | same corners left-to-right | selects nothing | 2 |
| Component, junction, edge touch, zero-width box | see test | window = fully inside; crossing = overlap; zero width selects nothing | 2 |
| Overlay | gesture box from left to right / right to left | `data-box-kind` `window` + solid border / `crossing` + dashed border; flips live | 2 |
| Canvas drag | pointer events on the pane | selection as above; box overlay removed on release | 2 |
| Ctrl/Cmd+drag | existing selection, both kinds | ids added, order kept | 3 |
| Current view only | Water and Airside docs with a pipe and a duct | Water box never picks a duct; Airside never a pipe | 3 |
| Click | press+release on a segment hit path | pipe selected (`selectedObjectIds`), clicked segment in `segments` | 1 |
| Click then drag | press, move 2 grid, release | clicked segment moves, one undo step, undo restores | 1 |
| Ctrl/Cmd+click, Shift+click | on two pipes | add / remove | 1 |
| Delete, colour | clicked pipe, box-selected pipes, crossing-box duct (Airside) | removed / coloured, one undo step | 4 |

L87 test edit: `select.test.tsx` "a box drag from the right/bottom ..." — a right-to-left drag is now a crossing box and
also selects pipe `P1` (was: only fully-inside objects). Replaced by R28.2 / L88.

L87 test edit 2 (fix round 1): `canvas.test.tsx` "a pipe segment click selects the segment; Ctrl/Cmd adds one and Shift removes
the whole route" — the Shift expectation changed from "leg 0 ref stays" to `segments` empty. Traceability: R28.1 / PLAN 70.5.2
(Shift on any leg removes the whole route). This edit is separate from the new Inspector and pipeClick cases. No other existing
test changed.

## Manual checks (browser, `cd ui && npm run dev`)

1. Draw a boiler and a coil joined by an L-shaped pipe. Drag a box left to right that covers only part of the pipe: the box is
   solid; the pipe is not selected. Cover all of it: it is selected.
2. Drag right to left across the middle of the pipe: the box is dashed; the whole pipe is selected.
3. Hold Ctrl (Cmd on Mac) and box another object: both are selected.
4. Click a pipe segment: the pipe highlights, one segment shows active. Press and drag it: that segment moves.
5. Ctrl+click another pipe adds, Shift+click removes. Delete removes the selected pipes; the colour swatches recolour them.
6. Repeat 1–5 with ducts in the Airside view (the Inspector colour row now also works for several selected ducts).

## Edge cases

- Only a box with zero width or zero height is ignored (it selects nothing). A box one grid wide or tall is a real box and selects normally.
- Drag direction decides the kind from the x movement only (`to.x < from.x` = crossing); a straight vertical drag is a window.
- The crossing box counts a segment end exactly on its edge as touching.

## Fix round 1 (architect's required changes 1–4)
- Code: `shiftRemoveSegment` (ui/src/model/selection.ts) now removes the route id from `selection` and every ref with that `pipeId` from `segments`. Plain click, Ctrl-click and T11 drag are unchanged.
- Run: `cd ui && npx vitest run src/canvas/select/pipeClick.test.tsx src/inspector/Inspector.test.tsx` → 35 pass. Full suite `cd ui && npx vitest run` → 147 files, 2714 tests pass.
- Cases: pipeClick.test.tsx "Shift-click removes the whole route, on a different leg too" (6, Water + Airside); Inspector.test.tsx "Inspector colour of several ducts" (1). Expected: only B stays selected after Shift on A's other leg; both ducts get #e5484d, the Water pipe none.
- Manual: in `npm run dev`, draw a bent pipe A and a pipe B, click A's first leg, Ctrl-click B, Shift-click A's second leg → A is deselected entirely, B stays. Repeat in Airside.

## Fix round 2 (architect's required changes 1–4; tests and docs only, no production code)
- Run: `cd ui && npx vitest run src/canvas/canvas.test.tsx src/canvas/select/pipeClick.test.tsx` → 47 pass. Full suite `cd ui && npx vitest run` → 148 files, 2716 tests pass (same count: two tests renamed and rewritten, none added).
- `canvas.test.tsx` "...Shift removes the whole route": renamed. After the Shift step, a segment of another pipe (`P2`, leg 0) is selected; a Ctrl-click on node `C1` must add `C1` and keep `{pipeId:'P2', index:0}` in `segments` (the P3-T7 guard, 25.2).
- `pipeClick.test.tsx` "<view>: after the removal a separate plain click then a drag moves B's clicked leg only" (Water, Airside): B is `(30,20),(40,20),(40,28),(46,28)`. After Shift removes A, a separate plain click on B leg 1 selects `B` with segment ref `{B,1}`; a 40 px drag (2 cells) right gives B = `(30,20),(42,20),(42,28),(46,28)`; B's far end `(46,28)` is unchanged; A equals its original route.
- Docs: TEST_REPORT.md now says 5 tests and shows both counts (147/2714 before, 148/2716 after); OWNER_GUIDE.md credits the reviewer for the Chromium check; L87 edit 2 listed above and in the PR description.
