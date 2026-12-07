# Owner guide: P3.2-T8 Default connector layout for new components

## What changed and why
In Preferences you can pick a default connector layout (where the in/out triangles sit on a component). Until now that choice did nothing for the drawing. Now every new boiler, chiller or coil you place uses it, and the see-through "ghost" that follows your pointer shows the same triangles first. Existing and pasted components keep their own layout, and changing the preference never touches the drawing. With the default layout (in left, out right) nothing changes: the saved file is identical to before.

## Run it
```
# terminal 1, from the repo root: engine API on http://127.0.0.1:8080
cargo run -p fluid-api
# terminal 2: UI on http://localhost:5173
cd ui && npm ci && npm run dev
```

## Manual checks
1. Open Preferences, choose a non-default layout (e.g. top). Pick Boiler in the palette and move over the canvas: the ghost's triangles are at the top.
2. Click to place: the boiler has the same triangles. Ctrl/Cmd+Z removes it in one step. Repeat with Chiller and Coil.
3. Existing components do not change when you change the preference. Copy/paste one: the copy keeps the original's layout.
4. Preferences > Reset to defaults: the next new component has in on the left, out on the right.
5. Reload the page: the preferred layout is still set.
6. Save to file: `connectors` appears only on components with a non-default layout.

## Files to read, in order
1. `ui/src/model/ops.ts`: `addObject` takes an optional layout and stores it (no key for the default).
2. `ui/src/store.ts`: `addObject` passes the layout through.
3. `ui/src/canvas/place/placeTool.ts`: passes the preferred layout on click.
4. `ui/src/canvas/place/GhostLayer.tsx`: ghost uses the preferred layout and the `.node-label` wrapper.
5. `ui/src/canvas/place/defaultLayout.test.tsx`: 9 new tests.

## Known limits
- The "layout pushes a port past ±1,000,000" refusal in the plan cannot happen: the drawing check looks at positions only, not port spots. The test covers the edge for every layout instead.
- Not tested here: the real-browser checks (the tester does these in Chromium).
