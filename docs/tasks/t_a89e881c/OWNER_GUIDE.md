# Owner guide: P3-T5 Canvas: connector markers

## What changed and why
Each component's two ports used to be round dots on the left and right edge. They are now small triangles (10 px wide, 8 px long): `in` points into the box, `out` points out. They sit at the spot the component's connector layout gives, so they are right for all six side layouts and the switched variants (12 layouts). The same markers show on the placement ghost (default layout). Colour follows the component colour (or the theme outline), with a thin canvas-coloured edge so they read in light and dark themes and over pipes.

## Run it
```
cd ui && npm ci && npm run dev
```
Open the printed URL.

## Manual checks
1. Palette -> Boiler, move over the canvas: the ghost shows a triangle on each end, both pointing right. Expected.
2. Click to place; the real node shows the same triangles.
3. Toggle dark theme: triangles stay visible.
4. Set a colour on the component (Inspector): triangles take that colour.
5. To see the other layouts, use **Open file…** and choose `schema/examples/v2/connectors/valid/all-layouts.json` (all 12 layouts, each with pipes attached). To try one layout on your own drawing, save it, add `"connectors": {"sides": "top-bottom"}` (or `top`, `bottom`, `left`, `right`, optionally with `"switched": true`) to a component in a text editor, then reopen the file. (The Inspector controls come in a later task.)
6. Click the part of a triangle that lies inside the box, on a connector with no pipe attached: it selects the component as before. Where a pipe is attached, the pipe can take the click, as in Phase 2.
7. After Calculate, the result card sits 6 px below the box, so it no longer covers a bottom-edge triangle.

## Files to read, in order
1. `ui/src/canvas/nodes/ConnectorMarkers.tsx` (new): triangle geometry and the SVG.
2. `ui/src/canvas/nodes/ComponentNode.tsx`: uses it with the component's layout.
3. `ui/src/canvas/place/GhostLayer.tsx`: uses it with the default layout.
4. `ui/src/canvas/canvas.css`: old `.port-dot` circle rules replaced by the SVG rule.
5. `ui/src/canvas/nodes/markers.test.tsx`: the tests.

## Limits
- Not visually checked in a real browser by me; the tester does that (screenshots under `docs/tasks/t_a89e881c/tester/`).
- Tests run in jsdom, which does not apply the CSS file, so colour is checked via inline style values.
- Inspector pictures (P3-T8) are separate.
