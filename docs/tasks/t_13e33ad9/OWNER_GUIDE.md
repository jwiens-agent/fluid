# OWNER_GUIDE: P2-T12 Pipe drawing interaction

## What changed and why
The drawing rules for pipes already existed (`model/pipeTool.ts`, P2-T8). This task adds the mouse side: with the pipe tool on, clicks on empty grid, connectors, junctions or pipes are sent to the pipe tool; a dashed L-shaped preview follows the pointer from the last point; a ring shows what is under the pointer (blue = accepted, red = refused). Refused clicks (occupied connector, component body, doubling back, ...) keep the draft and show a notice. Esc is handled by `pipeEscape` in the store; the Esc key itself is wired by P2-T10 (keyboard).

## Run it
```
cd ui && npm ci && npm run dev
```
Open the printed URL. The pipe tool needs a way to be switched on (palette, T11) and Esc (T10); those arrive in parallel tasks. On this branch alone they are not wired in the UI.

## Checks
1. `npm test`: 45 files, 1045 tests pass (12 developer tests in `ui/src/canvas/pipe/pipe.test.tsx` plus 9 tester tests in `pipe.tester.test.tsx`).
2. With the pipe tool on, click B1's output dot, an empty spot, then C1's input: one pipe appears, the dashed preview disappears.
3. Click an already-connected connector mid-draw: a notice appears and the draft stays.

## Files to read, in order
1. `ui/src/canvas/pipe/pipeGestures.ts`: click detection (4 px slop) and the call to `pipeClick`.
2. `ui/src/canvas/pipe/DraftLayer.tsx`: draft line, L preview, target ring.
3. `ui/src/canvas/pipe/pipe.test.tsx`: 12 tests.
4. `ui/src/canvas/stubs.test.tsx`: one row removed (stub filled).

## Known limits
- Esc and tool activation are not wired here (T10, T11). Browser checks P2-8 need those merged.
- Port clicks use the grid point under the pointer, so a click must land on the connector's grid point.
- Not tested: real browser, real engine.
