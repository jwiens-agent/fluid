# T15: a Duty checkbox for the result cards

## What changed and why

Preferences → Display → "Values on result cards" has a fourth checkbox, **Duty** (your
option A). It is on by default and shows or hides the "Duty: Cooling / Heating / None" line
on coil and room cards.

- Duty is independent of the numbers. You can show it alone, or show the numbers without it.
  Before, it disappeared when all three numbers were unticked.
- Alone, it sits where the first number normally sits. With numbers, it follows the last one.
- The Inspector's Results always show the duty, whatever you tick.
- The setting stays in this browser. It is not in the drawing and is not an undo step.
  Preferences you saved earlier are kept, with Duty on.

## How to run it on the Mac

Start the API first; Calculate needs it. In one terminal:

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_9256c371
FLUID_ADDR=127.0.0.1:18715 cargo run -p fluid-api
```

In a second terminal:

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_9256c371/ui
npm ci
FLUID_API_URL=http://127.0.0.1:18715 npm run dev -- --host 127.0.0.1 --port 15715 --strictPort
```

Open http://127.0.0.1:15715/. Press Ctrl+C in both terminals when you finish.

## Checks

1. Open `schema/examples/v4/valid/rc-s.json` with **Open file…**, choose **Airside**, press
   **Calculate**. Expected: each coil and room shows three numbers and "Duty: Cooling".
2. Open Preferences (the gear). Expected: Duty is ticked, below Temperature.
3. Untick **Duty**. Expected: the Duty lines go and the numbers stay.
4. Tick Duty and untick the three numbers. Expected: only "Duty: Cooling", directly under
   each coil and room, with no gap.
5. Tick **Flow**. Expected: the flow is on the first line and Duty moves to the second.
6. Close Preferences and press **Show results** twice. Expected: the text hides, then the
   same lines return.
7. Untick all four values and click a coil. Expected: no card on the canvas, but the
   Inspector's Results still say "Duty: Cooling".
8. Reload the page and open Preferences. Expected: your ticks are kept.
9. Press **Reset to defaults**. Expected: all four are ticked.

## Files worth reading, in order

1. `ui/src/prefs/prefs.ts`: the new `showDuty` setting, on by default.
2. `ui/src/prefs/PreferencesDialog.tsx`: the checkbox.
3. `ui/src/canvas/nodes/ComponentNode.tsx`: when the Duty line shows.
4. `ui/src/canvas/canvas.css`: where it sits.
5. `ui/src/canvas/nodes/dutyCard.test.tsx`: the canvas rules as tests.

## Known limits

- Checked in headless Chromium at zoom 1 only. Zoom 0.5 and 2 are part of T14's walk. Safari
  and Firefox were not tested.
- The main guide (`docs/OWNER_GUIDE.md`) still lists three checkboxes; T14 updates it.
