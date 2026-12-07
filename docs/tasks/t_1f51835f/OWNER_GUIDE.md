# OWNER_GUIDE: P3.2-T7 Result values, decimal places, SI results

## What changed and why
The Preferences you already have (which values to show on cards, decimal places, IP/SI units) now take effect on results. Cards under components and junctions, pipe labels and the Inspector's Results section all follow them. With default settings nothing looks different. Units are display only: your drawing is still stored in IP and the engine request does not change.

## Run it on the Mac
```
cd ui && npm ci          # first time only
cargo run -p fluid-api   # terminal 1: engine API on http://127.0.0.1:8080
cd ui && npm run dev     # terminal 2: UI on http://localhost:5173
```
Open http://localhost:5173.

## Manual checks
1. Open `schema/examples/v2/valid/ac5-parallel-coils.json`, click Calculate. Expect cards like `2,995 lb/hr`, `6.16 GPM`, `180.0 → 160.0 F`.
2. Preferences: untick Flow. Every GPM line and label part disappears. Untick all three: all cards and labels disappear. Select a coil: the Inspector still lists all five result rows.
3. Set Decimal places to 3: `2,994.925 lb/hr`, `6.163 GPM`. Standard returns the normal look.
4. Set Units to SI: `0.377 kg/s`, `0.389 L/s`, `82.2 → 71.1 °C`, load `17.58 kW` in the Inspector. Back to IP: original values.
5. Reload the page: the settings are still there.

## Files to read, in order
1. `ui/src/results/format.ts`: new `resultLines`, `pipeLabel`, `resultRows`, `useDisplayOptions` (options optional, default IP as before).
2. `ui/src/results/ObjectResults.tsx`: Inspector rows now come from `resultRows`.
3. `ui/src/canvas/nodes/ComponentNode.tsx`, `JunctionNode.tsx`: card lines from the settings; no card if no lines.
4. `ui/src/canvas/PipeLayer.tsx`: label from the settings; no label text if empty.
5. `ui/src/results/displayOptions.test.ts`, `cardValues.test.tsx`: the tests.

## Known limits
- Load is not a card value (no checkbox for it); it shows in the Inspector only.
- Not yet checked in a real browser by me; the tester does that.
- Full suite: 1771 tests pass; lint, typecheck and build pass.
