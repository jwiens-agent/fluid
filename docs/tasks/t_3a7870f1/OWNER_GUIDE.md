# OWNER_GUIDE: P2-T11 Palette tools and pointer placement

## What changed and why
The palette now has five buttons: Boiler, Chiller, Coil, Junction, Pipe. Choosing a component no longer drops it in the middle of the screen. Instead a translucent "ghost" follows your pointer on the grid and one click places the real thing exactly there (one undo step; the new object is selected and gets the next ID). Esc, or choosing another palette item, cancels with nothing placed. Pipe is a toggle that stays highlighted until turned off; choosing a component turns it off, and choosing Pipe cancels a pending placement. (Drawing pipes is a separate task, P2-T12.)

## Run it on the Mac
```
cd ui
npm ci
npm run dev
```
Open the printed URL.

## Manual checks
1. Click **Boiler**, move over the canvas: a dashed boiler box follows, snapping to the grid. Expect nothing added yet.
2. Click once: a boiler appears where the ghost was, selected, ID `B1`. Ghost gone.
3. Click **Coil**, press **Esc**: ghost gone, nothing added.
4. Click **Boiler** then **Chiller**: only the chiller ghost remains. Click the canvas: a chiller is placed.
5. Click **Junction**, click the canvas: a small round junction is placed.
6. Click **Pipe**: highlighted. Click **Boiler**: Pipe un-highlights, Boiler highlights. Click **Pipe** again then **Pipe** once more: it turns off.
7. After placing, press Undo: the object disappears in one step.

## Files worth reading, in order
1. `ui/src/canvas/place/placeTool.ts`: tool-switching rules and the click-to-place handler.
2. `ui/src/canvas/place/GhostLayer.tsx`: the ghost, and the Esc listener while placing.
3. `ui/src/canvas/Palette.tsx`: five buttons with `aria-pressed`.
4. `ui/src/canvas/canvas.css`: ghost and pressed-button styles.
5. `ui/src/canvas/place/place.test.tsx`: 20 new tests.
6. `ui/src/canvas/canvas.test.tsx`, `stubs.test.tsx`: old tests adjusted (outside the card's file list; flagged).

## Tests
`cd ui && npm run lint && npx tsc -b && npx vitest run && npm run build`: **971 tests in 40 files** pass.

## Known limits
- Esc handling for placement lives in the ghost layer (a window listener while placing) because `keyboard.ts` belongs to P2-T10.
- A placement outside ±1,000,000 is refused with a notice and the ghost stays; tested in jsdom only.
- Real-browser ghost/pointer behaviour is for the tester (jsdom maps pixels 1:1, so zoom/pan mapping is not unit-tested here).
