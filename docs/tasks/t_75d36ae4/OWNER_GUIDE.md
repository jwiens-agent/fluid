# T13: copy, cut and paste with pipes, ducts and junctions

## What changed and why

Copy and cut used to take components only, so a copied group lost its piping. Now they
take everything selected, including junctions and whole pipes and ducts.

- Pipes and ducts between copied objects connect to the new copies. An end that was on
  something you did not copy becomes an open end.
- A pasted open end that lands on a connector connects to it. If two connectors share
  that point, it stays open, because the program cannot know which one you mean.
- You can paste into the other view. Only Air side coils belong in both, so the rest is
  skipped and a notice gives the count.
- A pasted coil is placed in the view you paste in. An Air side coil then waits in the
  other view's "Coils (n)" tab. A Direct load coil pasted in Water appears nowhere in
  Airside.
- A coil selected in the "Coils (n)" tab can be copied and cut too (added in review round
  1; before that, the keys ignored it). Pasted alone, it lands on the pointer; further
  ones go 3 squares below each other. Pasted with canvas objects, the coils go 6 squares
  to the right of them, starting level with their top.
- Each cut and each paste is one undo step.

## How to run it on the Mac

Start the API first; Calculate needs it. In one terminal:

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_75d36ae4
FLUID_ADDR=127.0.0.1:18113 cargo run -p fluid-api
```

In a second terminal:

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_75d36ae4/ui
npm ci
FLUID_API_URL=http://127.0.0.1:18113 npm run dev -- --host 127.0.0.1 --port 15113 --strictPort
```

Open http://127.0.0.1:15113/. Press Ctrl+C in both terminals when you finish.

## Manual checks

1. In Water, place a boiler, a junction and two coils in a row. Pipe the boiler to the
   junction, the junction to the first coil, and the first coil to the second coil.
2. Select everything except the second coil: click the first object, then Cmd+click the
   others, including the three pipes. Click a junction on its edge; its centre selects
   the pipe on top of it.
3. Press Cmd+C, move the pointer to an empty area and press Cmd+V.
   **Expected:** a selected copy at the pointer with new ids. Its first two pipes are
   connected, and the third has an open end.
4. Press Cmd+Z once. **Expected:** the whole copy is gone.
5. Select the same objects, press Cmd+X, then Cmd+V somewhere else.
   **Expected:** the group moves there; the pipe to the second coil has an open end.
   Two undos bring back the original drawing.
6. Copy the group again, click **Airside** and press Cmd+V over the canvas.
   **Expected:** only the coil appears, with the notice "5 copied objects don't belong
   in the Airside view and were not pasted."
7. Click **Water**. **Expected:** the new coil is not on the canvas. The "Coils (1)" tab
   lists it.
8. Copy a pipe that has an open end, and paste it so that end lands on a free connector.
   **Expected:** it connects.
9. Start a new drawing. In Airside, place an Air side coil, then click **Water** and open
   the "Coils (1)" tab. Click the coil's row, press Cmd+C, move the pointer over the
   canvas and press Cmd+V. **Expected:** one new coil at the pointer, selected. The tab
   still lists the first coil. In Airside, the tab lists the new one.
10. Back in Water, click the first coil's row and press Cmd+X. **Expected:** it is gone
    from both views. One Cmd+Z brings it back in Airside.
11. Place a boiler in Water. Click the coil's row, Cmd+click the boiler, press Cmd+C and
    paste. **Expected:** the boiler lands on the pointer and the coil 6 squares to its
    right.

## Files worth reading, in order

1. `ui/src/model/clipboard.ts`: what is copied, what belongs in each view, and how ends
   are moved to the copies.
2. `ui/src/store.ts`: the copy, cut and paste actions and the new notice.
3. `ui/src/model/clipboard.pipes.test.ts`: groups, cut, open ends and shared points.
4. `ui/src/model/clipboard.views.test.ts`: pasting between views, and coil placement.
5. `ui/src/coils/coilsTabClipboard.test.tsx`: the keys on a row of the Coils tab.
6. `docs/OWNER_GUIDE.md`, section 7.5: the user description.

## Existing tests that changed

Fourteen existing tests asserted the old rules and were updated: 4 in
`clipboard.test.ts`, 5 in `store.views.test.tsx`, 2 in `store.test.ts`, 1 in
`store.segments.test.tsx`, 1 in `placement.test.ts` and 1 in
`unplaced.tester.test.tsx`. The project manager approved the 10 outside
`clipboard.test.ts`. `TEST_HANDOFF.md` lists each one with the rule that replaced it.

## Known limits, and what was not tested

- A pipe between two copied objects is copied only if the pipe itself is selected.
- Direct load coils have no air side, so they cannot be pasted in Airside.
- Cutting a coil in either view removes it from both, as Delete does.
- Where tab coils land next to canvas objects is the architect's choice. You can confirm
  or change it in the T14 acceptance walk. They can land on top of something already there.
- The clipboard is inside the app. It does not reach another browser tab.
- Tested in headless Chromium on Linux. Not tested by hand in Safari, Firefox or
  desktop Chrome, or with the Mac Cmd keys.
