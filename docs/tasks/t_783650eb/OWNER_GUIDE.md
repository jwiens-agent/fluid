# P2-T15: Inspector multi-select and colours

## What changed
The right-hand Inspector now has a colour row (8 swatches plus Default) for components and pipes. With several objects selected it shows "N objects selected", the same colour row (applies to all components and pipes in the selection, one undo step) and Delete. A selected pipe shows an "Ends" line (`B1 out ↔ J1`, or `open`) and, after Calculate, the flow direction. Number fields keep the existing rule: an invalid value stays as a draft with a message, is never saved, and keeps Calculate disabled. The panel is keyed on object + revision, so undo resets drafts. Junctions have no colour (the store ignores them).

## Run it
`cd ui && npm ci && npm run dev`, open the URL.

## Manual checks
1. Place a boiler and a coil, select both (Cmd-click): panel says "2 objects selected". Click red: both outlines turn red. Cmd-Z: both revert.
2. Select one, click Default: back to the theme colour.
3. Colour something, reload: colour is kept. Switch theme: still readable.
4. Select a pipe: Ends line shown. Calculate: direction line shown.
5. Type -5 in Load: message appears, Calculate is disabled, nothing saved. Undo resets the field.

## Files to read, in order
1. `ui/src/inspector/Inspector.tsx`: ColorRow, pipe info, MultiView.
2. `ui/src/inspector/inspector.css`: swatch styling.
3. `ui/src/inspector/colours.test.tsx`: 8 new tests (suite total 961 in 40 files, including 3 tester tests in inspector.tester.test.tsx).

## Limits
Swatch outline visibility across all swatches in both themes relies on existing canvas CSS and is for the tester's screenshots; not covered by unit tests. Pipe ends show ids, not names. No store or model changes.
