# OWNER GUIDE: V2.1-T10 Airside canvas: rooms, coil air ports, ducts

## What changed and why
The Airside view now looks and behaves like an air drawing. Rooms show as "Room" nodes. Air side coils show their two air ports. Direct load coils are dimmed, say "Direct load" and have no ports, so no duct can connect to them. Ducts are drawn as a wide casing with a lighter core and duct junctions are squares, so you cannot mistake them for water pipes. Everything is UI only.

## Run it on the Mac
```
cd ui && npm ci && npm run dev
```
(and start the API as usual for Calculate). Open the printed URL.

## Manual checks
1. Switch to **Airside**. Expect rooms labelled "Room" with a name and two triangle markers.
2. A coil with type Air side shows two markers. A coil with type Direct load is faded to half strength, shows "Direct load" under its name, and has no markers.
3. Switch to **Water**. Every coil looks as before, both with markers.
4. In Airside choose **Duct**, click a room's out marker, then another room's in marker. A duct appears as a thick outline with a lighter centre. A water pipe is a single thin line.
5. Add a **Duct junction**: it is a square in the duct colours.
6. With the Duct tool, click a Direct load coil: nothing starts and a notice says "A Direct load coil has no air connectors".
7. Toggle the theme (light/dark): ducts and rooms stay readable.
8. Zoom to 0.5, 1 and 2: a duct is always clearly wider than a pipe.
9. Preferences: label size, grid, default layout (applies to a new room) and Shift+arrow nudge step work in Airside.

## Files worth reading, in order
1. `ui/src/canvas/nodes/ComponentNode.tsx`: "Room" label, Direct load dimming, no markers.
2. `ui/src/canvas/nodes/JunctionNode.tsx`: `duct-junction` class.
3. `ui/src/canvas/PipeLayer.tsx`: ducts as two strokes.
4. `ui/src/model/pipeTool.ts`: refuses Direct load coils in Airside.
5. `ui/src/canvas/pipe/DraftLayer.tsx`: passes the view to the port rule.
6. `ui/src/canvas/place/GhostLayer.tsx`: "Room" on the ghost.
7. `ui/src/canvas/canvas.css`: duct, room and dimming styles for both themes.
8. `ui/src/canvas/airsideNodes.test.tsx`, `ui/src/canvas/ductStyle.test.tsx`: the new tests.

## Decisions to check (approved by the orchestrator, architect may overrule)
- Four existing T9 tests drew ducts from or to a Direct load coil, which the new rule forbids. Their fixture coil is now a full Air side coil: in `store.views.test.tsx`, `base()`/`withDuct()` take a `coilType` argument (default: the original Direct load coil) and three call sites pass `'air_side'`; in `canvas/viewSwitch.test.tsx` one fixture line changed. The test "renames, recolours and edits a room and a coil's parameters" is untouched and still uses a Direct load coil. No assertion or test name changed (fixture-only edits).
- Duct and room colours are defined in `canvas.css` using `color-mix()` of existing theme variables (no hex), and `index.css` was not touched.

## Known limits
- Room inspector fields and Air side coil fields come in T11/T15; the Coil type selector is not here.
- Screenshots and the zoom check (AC6) are done by the tester in a real browser; not done by me.
