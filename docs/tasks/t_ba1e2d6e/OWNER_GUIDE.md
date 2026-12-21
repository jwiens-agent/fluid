# Owner guide: V2.1.1-T8 Unplaced coils and the "Coils (n)" tab

## What changed and why

A coil has a position in the Water view and another in the Airside view. Until now the app filled in the second one for you, so a new coil could land on top of a room. Now a new coil is placed only in the view you put it in. In the other view it waits in a new side-panel tab, **Coils (n)**, until you drag it onto the canvas.

- The Water tab lists every coil without a Water position. The Airside tab lists only Air side coils.
- Changing a coil to Direct load takes it off the Airside canvas and leaves its duct ends open. Changing it back to Air side puts it in the Airside tab.
- A waiting coil is still part of the drawing: you can edit it, delete it, and it is calculated.

## Run it on the Mac

From the repo folder, on branch `feat/v2-1-1-t8`. **Start the API first**, otherwise Calculate fails.

Terminal 1:

```
cargo run -p fluid-api
```

Terminal 2:

```
cd ui
npm ci
npm run dev
```

Open the address that the second terminal prints.

## Check it yourself

1. Click **New drawing**. *Expected:* the fourth tab says "Coils (0)". Open it: "Every coil is placed in this view."
2. In **Water**, click **Coil**, then the canvas. Switch to **Airside**. *Expected:* no coil on the canvas, and the tab says "Coils (1)".
3. Open the tab and drag C1 over the canvas without letting go. *Expected:* a preview follows the pointer on the grid.
4. Press **Escape**, then let go. *Expected:* nothing is placed.
5. Drag again and let go over the side panel. *Expected:* nothing is placed.
6. Drag again and let go on the canvas. *Expected:* C1 is placed there and the tab says "Coils (0)".
7. Press Cmd+Z once. *Expected:* C1 is back in the tab.
8. Click the row for C1 and change its name. *Expected:* its fields show under the list, and it stays in the tab.
9. Click **Calculate**. *Expected:* errors on C1: two for missing pipes and one for no air flow.
10. In **Water**, set C1's Coil type to Direct load. *Expected:* the Airside tab says "Coils (0)". Set it back to Air side: "Coils (1)".
11. Repeat steps 2 to 7 starting in **Airside**. *Expected:* the same, with the coil waiting in the Water tab.

Screenshots from the automated browser run are in `docs/tasks/t_ba1e2d6e/browser/`.

## Files worth reading, in order

1. `ui/src/model/views.ts`: which coils are shown in a view and which are waiting.
2. `ui/src/model/ops.ts`: placing a coil, deleting it, and the coil type change.
3. `ui/src/store.ts`: `placeCoil`, and edits that reach a waiting coil.
4. `ui/src/coils/CoilsTab.tsx`: the tab.
5. `ui/src/canvas/place/placeTool.ts`: `startCoilDrag`, the drag from the tab.
6. `ui/src/model/placement.test.ts`: the rules, as tests.

## Known limits

- **Paste.** A coil pasted in Water is placed there only and waits in the Airside tab. Coils still cannot be copied in Airside. The full copy and paste rules come with T13.
- A coil that is only in Airside and becomes Direct load is on no canvas. It waits in the Water tab.
- Placing needs a pointer; there is no keyboard way to place a waiting coil. The plan does not ask for one.
- In a narrow window the four tabs can wrap onto two lines.
- Older sections of the main owner guide (`docs/OWNER_GUIDE.md`, 19.4 and 19.5) still say a Direct load coil is dimmed in Airside and is the default type. That was already out of date before this card, and I left it.

## Not tested

- Real touch or pen input, and any browser other than Chromium.
- macOS: the automated runs were on Linux.
