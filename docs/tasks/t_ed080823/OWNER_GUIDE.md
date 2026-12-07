# P3.2-T6 Owner guide: Shift+arrow step, confirm large deletes, grid

## What changed and why

Three Preferences settings that T3 stored but did nothing with now take effect:

- **Nudge step:** Shift+arrow moves the selection by that many grid cells in one go (one undo step). Plain arrows still move 1.
- **Confirm deletes:** when on, deleting more than N objects asks first. The count includes pipes that vanish because their component or junction was deleted. Cancel changes nothing. Applies to Delete/Backspace and all Inspector Delete buttons. Cut (Ctrl+X) is not guarded.
- **Show grid:** hides or shows the grid lines. Snapping and placement do not change.

## Start it on the Mac

From the repo folder, in two terminals:

```
# terminal 1: engine API on http://127.0.0.1:8080
cargo run -p fluid-api
```

```
# terminal 2: UI on http://localhost:5173
cd ui
npm ci      # first time only
npm run dev
```

Open <http://localhost:5173>. (Engine on another port: `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api` and `FLUID_API_URL=http://127.0.0.1:9000 npm run dev`.)

## Manual checks

Click **Open file…** and choose `schema/examples/v2/valid/ac5-bent.json`. Open Preferences (the button in the top bar).

1. **Shift+arrow.** Set Nudge step to 5. Click the component Coil1 and press Shift+Right. Expected: it jumps 5 cells right. Press Ctrl+Z: it returns in one step. Plain Right moves 1 cell.
2. **Other steps.** Repeat with steps 2 and 10, and with a junction and a pipe segment selected.
3. **Confirm deletes.** Turn on Confirm deletes, set N to 2. Select the Boiler and press Delete. Expected: a dialog "Delete 3 objects? You can undo this with Ctrl+Z." (boiler plus its two pipes). Cancel: nothing changes. Press Delete again and accept: all 3 disappear; one Ctrl+Z brings them back. Try Backspace and the Inspector Delete button too.
4. **Below the limit.** Select just one pipe and press Delete: no dialog (1 is not more than 2).
5. **Grid.** Untick Show grid: grid lines disappear. Reload: still hidden. Tick it again, reload: back.

## Files worth reading, in order

1. `ui/src/canvas/deleteGuard.ts` – new: count, message text, the guarded Delete command.
2. `ui/src/canvas/keyboard.ts` – Shift step in the arrow branch; Delete/Backspace call the guard.
3. `ui/src/inspector/Inspector.tsx`, `ui/src/inspector/SameTypeView.tsx` – the three Delete buttons call the guard.
4. `ui/src/canvas/Canvas.tsx` – background only when Show grid is on.
5. `ui/src/canvas/nudgeStep.test.tsx`, `ui/src/canvas/deleteGuard.test.tsx` – the tests.

## Known limits

- With segments selected, one Shift+arrow is not always the same as pressing the arrow `step` times (a jog made by the first press would be moved by the next ones). This is by design (PLAN 47.2).
- A Shift move that would leave ±1,000,000 is refused as a whole, not shortened.
- The confirmation uses the browser's own `confirm` dialog. Real-browser behaviour is for the tester; unit tests stub `window.confirm`.
