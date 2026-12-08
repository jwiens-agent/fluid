# Owner guide: V2.1-T9 Water and Airside views

## What changed and why

The app now has two views of one drawing, as SPEC R20 asks. **Water** is today's canvas. **Airside** shows rooms, duct junctions, ducts and every coil. A coil is one object with one id, but it has a position in each view. Edits in either view go into one document and one undo history, so Ctrl+Z works across views. Each view remembers its own pan, zoom and selection.

Under the hood, a small "lens" (`model/views.ts`) turns the full document into the three lists the existing editing code already knows (things, junctions, pipes). So moving, drawing, splitting and deleting work in the Airside view exactly as in the Water view, with no copy of that code.

Not in this task: the Airside look (room box, dimmed Direct-load coils, duct style) is T10, and the Inspector fields for rooms and Air side coils are T11. For now rooms look like plain boxes and ducts look like pipes.

## Run it on the Mac

```
cd ui
npm ci
npm run dev
```

Open the URL it prints (usually http://localhost:5173). Start the API as in the README if you want to press Calculate (not needed for the checks below).

## Manual checks

1. **Switching views.**
   1. Look at the toolbar: after "fluid" there are two buttons, **Water** (pressed) and **Airside**.
   2. Place a Boiler and a Coil (palette, then click on the canvas).
   3. Click **Airside**. Expected: the boiler is gone, the coil is still there, the palette now says **Room**, **Duct junction**, **Duct**.
   4. Zoom in with the wheel and drag the canvas with the middle button. Click **Water**. Expected: the Water view is where you left it. Click **Airside** again: it is where you left that one.
   5. Select the coil in Airside, switch to Water, switch back. Expected: the coil is still selected.
2. **Placing a room.**
   1. In Airside click **Room**, then click on the canvas. Expected: a box labelled `room` with the name `R1`.
   2. Click **Duct junction**, then click elsewhere. Expected: a small junction named `DJ1`.
   3. Open the **JSON** tab. Expected: `rooms` holds `R1`, `duct_nodes` holds `DJ1`, `nodes` is unchanged.
3. **Drawing a duct.**
   1. Click **Duct**. Click the coil's right marker (its air `out`), click the room's left marker (its `in`). Expected: a line joins them and the JSON tab shows `ducts` with `D1` from the coil's `out` to `R1`'s `in`.
   2. Draw a second duct from the room's right marker and finish by clicking the middle of the first duct. Expected: a duct junction `DJ2` appears there and the first duct is split in two.
   3. Click **Water**. Expected: no ducts, no room. The pipes are untouched.
4. **Undo across views.**
   1. In Airside place another Room. Click **Water**.
   2. Press Ctrl+Z (click the canvas first so it has focus). Expected: the room is gone; click **Airside** to confirm. Press Ctrl+Shift+Z: it is back.
   3. Switching views itself never adds an undo step: switch back and forth ten times, then Ctrl+Z still undoes your last edit and not a view switch.
5. **Copy and paste refusal.**
   1. In Airside select the room and the coil together, Ctrl+C, then Ctrl+V. Expected: only a new room (`R2`) appears. No second coil.
   2. Click **Water**, press Ctrl+V. Expected: nothing is pasted and the message "Copied objects can only be pasted in the view they came from." appears on the canvas for a few seconds.
   3. In Water select the boiler, Ctrl+C, switch to Airside, Ctrl+V. Expected: the same message, nothing pasted.
6. **Delete a coil from either view.**
   1. In Airside select the coil, press Delete. Expected: the coil goes, and so do its duct. Click **Water**: the coil and its pipe are gone too. Ctrl+Z brings everything back.
7. **Issues panel.** (Needs the API.) Press Calculate with a room that has no duct. Open the **Issues** tab while in Water. Click the issue on the room. Expected: the view switches to Airside and the room is selected.
8. **Ids.** Open a file in which a room has the id `J1` (edit a saved file by hand). In Water place a Junction. Expected: it is named `J2`, not `J1`.

## Files worth reading, in order

1. `ui/src/model/views.ts`: the lens. `viewDoc`, `applyViewDoc`, `viewOf`.
2. `ui/src/model/lens.ts`: lets the existing editing code ask "is this edit still a valid whole drawing?" and "which ids are taken?" through the lens.
3. `ui/src/store.ts`: `view`, `viewports`, `stash`, `setView`, and every document action wrapped in the lens.
4. `ui/src/canvas/ViewSwitch.tsx` and `viewSwitch.css`: the toolbar buttons.
5. `ui/src/canvas/Canvas.tsx`, `Palette.tsx`: per-view viewport and palette.
6. `ui/src/model/ops.ts`, `clipboard.ts`, `canvas/deleteGuard.ts`, `results/IssuesPanel.tsx`: ids over the whole drawing, room placement, clipboard tag, delete count, the Issues view switch.
7. `ui/src/model/routing.ts`, `pipeTool.ts`, `layout.ts`, `selection.ts`: one-line swaps to the lens gate, or type widening.
8. Tests: `model/views.test.ts`, `store.views.test.tsx`, `canvas/viewSwitch.test.tsx`.

## Known limits

- Rooms use the generic component box and ducts the pipe style until T10. A Direct-load coil is not dimmed in the Airside view and the pipe tool can still end on it (T10 adds the rule).
- Selecting a room shows nothing in the Inspector (T11).
- The Water view document is the document object itself; the Airside view document is built once per document and cached.
- Per-view pan and zoom use a fresh React Flow per view; this is covered by logic tests but only a real browser shows the pan/zoom, so I did not test it by hand. I could not open a browser from this sandbox (local addresses are blocked).
- The plan's file list for T9 did not cover `routing.ts`, `pipeTool.ts`, `layout.ts`, `selection.ts`, `DraftLayer.tsx` and `selectGestures.ts`; they needed small edits because their R-VALID gate would reject an Airside view document.
- Nothing about rooms in series or room airflow mode (SPEC R21.6): not part of the views.
