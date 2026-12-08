# OWNER GUIDE: V2.1-T10 Airside canvas: rooms, coil air ports, ducts

## What changed and why
The Airside view now looks and behaves like an air drawing. Rooms show as "Room" nodes. Air side coils show their two air ports. Direct load coils are dimmed, say "Direct load" and have no ports, so no duct can connect to them. Ducts are drawn as a wide casing with a lighter core and duct junctions are squares, so you cannot mistake them for water pipes. Everything is UI only.

## Run it on the Mac
```
cd ui && npm ci && npm run dev
```
(and start the API as usual for Calculate). Open the printed URL.

## Manual checks
0. **Open file…** and choose `docs/tasks/t_142de9c2/airside-demo.json` (accept the replace prompt), then click **Airside**. The demo has one Air side coil (C1), one Direct load coil (C2), two rooms, a duct junction and two crossing ducts (X1 and X2, lower left).
1. In Airside, expect rooms labelled "Room" with a name and two triangle markers.
2. C1 (Air side) shows two markers. C2 (Direct load) is faded to half strength, says "Direct load" under its name, and has no markers.
3. Switch to **Water**. Every coil looks as before, both with markers. Switch back to **Airside**.
4. Ducts (D1, D2, D3) are a thick outline with a lighter centre. A water pipe is a single thin line.
5. The duct junction (DJ1) is a square in the duct colours.
6. With the Duct tool, click where the Direct load coil's `in` port would be (the middle of its left edge, at grid (6, 17) in the demo file): nothing starts and a notice says "A Direct load coil has no air connectors".
7. Toggle the theme (light/dark): ducts and rooms stay readable.
8. Zoom to 0.5, 1 and 2: a duct is always clearly wider than a pipe.
9. Preferences: label size, grid, default layout (applies to a new room) and Shift+arrow nudge step work in Airside.
10. **Crossing break (round 1).** Look at X1 and X2 (they cross at grid (11, 23)). X2 is the one with the break: you see clear background between its two halves and the edge of X1's outline, on both sides. The two ducts must not look joined. In Water view a pipe crossing keeps its smaller break.
11. **Selected duct (round 1).** Drag a box around X2 only (from about (9, 18) to (13, 28)). A halo (outer glow plus accent line) shows on both sides of the duct, clearly outside its outline, and it also has the break. Click one segment of D3: that segment gets a wider accent stroke than the whole-duct halo.
12. **Port markers (round 1).** The C1 `out` marker and the R1 and R2 `in` markers are fully visible as triangles; the duct stops a little short of each marker but is still connected (no open-end circle appears).

## Files worth reading, in order
1. `ui/src/canvas/nodes/ComponentNode.tsx`: "Room" label, Direct load dimming, no markers.
2. `ui/src/canvas/nodes/JunctionNode.tsx`: `duct-junction` class.
3. `ui/src/canvas/PipeLayer.tsx`: ducts as two strokes; round 1 adds the 20 px duct break, duct halos and the 6 px stop short of attached ports (`DUCT_CROSSING_GAP`, `trimmedRoute`).
4. `ui/src/model/pipeTool.ts`: refuses Direct load coils in Airside.
5. `ui/src/canvas/pipe/DraftLayer.tsx`: passes the view to the port rule.
6. `ui/src/canvas/place/GhostLayer.tsx`: "Room" on the ghost.
7. `ui/src/canvas/canvas.css`: duct, room and dimming styles for both themes; butt caps and duct halo widths.
8. `ui/src/canvas/airsideNodes.test.tsx`, `ductStyle.test.tsx`, `ductRendering.test.tsx` (round 1): the new tests.
9. `docs/tasks/t_142de9c2/airside-demo.json`: the demo drawing for the manual checks.

## Round 1 (architect's changes)
The 8 px duct casing used to hide three things. Now, in Airside only (Water pipes are untouched): (1) a crossed duct has a 20 px break (pipes keep 12), so 6 px of open canvas shows each side, and all duct strokes have butt caps; (2) a selected duct shows halos 14 px and 12 px wide (16 px for a selected segment), drawn under the casing and keeping the break; (3) at an end attached to a port, the visible strokes stop 6 px short of the anchor so the marker triangle shows. The route, hit paths and saved file are unchanged.

## Decisions to check (approved by the orchestrator, architect may overrule)
- Four existing T9 tests drew ducts from or to a Direct load coil, which the new rule forbids. Their fixture coil is now a full Air side coil: in `store.views.test.tsx`, `base()`/`withDuct()` take a `coilType` argument (default: the original Direct load coil) and three call sites pass `'air_side'`; in `canvas/viewSwitch.test.tsx` one fixture line changed. The test "renames, recolours and edits a room and a coil's parameters" is untouched and still uses a Direct load coil. No assertion or test name changed (fixture-only edits).
- Duct and room colours are defined in `canvas.css` using `color-mix()` of existing theme variables (no hex), and `index.css` was not touched.

## Known limits
- Room inspector fields and Air side coil fields come in T11/T15; the Coil type selector is not here.
- Screenshots and the zoom check (AC6) are done by the tester in a real browser; not done by me.
