# T12: UI-engine integration and results display (owner guide)

Kanban card: t_337da523

## What changed and why

The Calculate button now works. It sends the drawing to the Rust engine, and the answer is drawn on the canvas: each component and junction shows its mass flow (lb/hr), GPM and temperatures, and each pipe has a one-line label. If the engine says the system is invalid, the offending objects get a red outline (amber for warnings). Hover for the message; the same message appears in the Inspector and in the **Issues** tab. Clicking an issue selects its object. If the engine is not running, a banner tells you how to start it. Any edit to the drawing removes the numbers, so stale results are never shown.

No calculation happens in the UI. Numbers are only rounded for display: lb/hr whole numbers with commas, GPM two decimals, temperatures one decimal.

## Run it on the Mac

```bash
# terminal 1, from the repo root: the engine
cargo run -p fluid-api
# terminal 2: the UI
cd ui && npm ci && npm run dev
```
Open http://localhost:5173.

## Manual checks

1. Quick path to the AC5 example: in the browser devtools console run
   `localStorage.setItem('fluid.drawing.v1', <contents of schema/examples/valid/ac5-parallel-coils.json as a string>)`, then reload. Or draw it by hand (steps in TEST_HANDOFF.md).
2. Click **Calculate**. Expect the status `Calculated`, a block of numbers under the boiler and each coil, and labels on the pipes. The boiler shows about `8,154 lb/hr`, `16.78 GPM`, `164.7 → 180.0 F`. Coil C1 shows about `2,996 lb/hr`, `6.17 GPM`, `180.0 → 160.0 F`. These are within 0.1% of the independent reference values in PLAN section 5.
3. Click a coil: the Inspector's **Results** section lists the same numbers plus the load.
4. Change a coil's load in the Inspector: all numbers disappear at once (the drawing changed). Calculate again to refresh.
5. Delete the pipe leaving one coil and Calculate: the status says `1 error`, that coil gets a red outline, hover shows the message. Open the **Issues** tab and click the line: the coil is selected.
6. Stop the engine (Ctrl-C in terminal 1) and click Calculate: a red banner reads `Engine not reachable — start it with cargo run -p fluid-api`. Start the engine and calculate again: the banner goes away.
7. Type `0` into a coil's Design dT: the field complains and Calculate is greyed out. That is the earlier validation, kept on purpose: a dT of 0 never reaches the engine from the UI.

## Files worth reading in the diff, in order

1. `ui/src/api/client.ts`: the one function that talks to the engine and how each HTTP outcome is handled (200, 422 and 413 become results; network failure and 5xx become the banner).
2. `ui/src/results/format.ts`: the display rounding rules.
3. `ui/src/results/issues.ts`: attaches issues to objects by id; outline class and tooltip text.
4. `ui/src/results/CalculateButton.tsx`: runs a calculation, drops it if the drawing changed meanwhile, shows status and banner.
5. `ui/src/results/IssuesPanel.tsx` and `ObjectResults.tsx`: the Issues tab and the Inspector's results/issues section.
6. `ui/src/canvas/nodes/ComponentNode.tsx`, `JunctionNode.tsx`, `canvas/edges/PipeEdge.tsx`, `canvas/canvas.css`: the overlays. Result blocks sit outside the node box, so the T9 grid geometry (node size, handle centres, pipe ends) is untouched.
7. `ui/src/results/results.test.tsx`, `api/client.test.ts`, `results/format.test.ts`: the tests (44 new; UI total 296 in 21 files; Rust unchanged at 196).

## Known limits and not tested

- Pipe labels are one line of text. On very short pipes they overlap neighbours. Spread the drawing out.
- A dT-0 coil cannot be created in the UI (the Inspector blocks it). The engine's answer for it is covered by a fixture-based test and the engine's own tests, not by a browser check.
- When validation fails the engine reports only validation errors (for example an unconnected port hides flow errors until it is fixed). That is how the engine works.
- The developer checked AC5 values, two error cases, click-to-select, edit-clears-results and the engine-down banner in headless Chromium against the real engine, using a drawing loaded through localStorage. Hand-drawing AC5 by dragging is the tester's check.
- `README.md` is not changed here; T13 owns the final README.
- Only `ui/src/App.test.tsx` of the shared shell tests changed, for the placeholder text of the Issues tab.
