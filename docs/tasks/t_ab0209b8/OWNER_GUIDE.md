# P2-T8: UI model: pipe tool (owner guide)

## What changed and why

This adds the pure logic behind drawing pipes (PLAN 16.6 and 16.7): what a clicked grid point is, the L-shaped preview, how clicks build a pipe, how a pipe that ends on another pipe splits it with a junction, and what Esc does. There is no screen yet; the editor store (P2-T9) will call these functions. Every finished pipe is normalized, and a final gate (R-VALID) checks that the new drawing passes `parseDrawing` after a JSON round trip. A click outside ±1,000,000 or off the whole-number grid, or a finish the loader would refuse, is refused: no document is returned, the draft is kept and the notice "This pipe would go outside the drawing area" is shown. Nothing is clamped or half-applied.

## How to run it

```
cd ui
npm ci
npm test
```

Expected: `Test Files 32 passed (32)`, `Tests 734 passed (734)` (678 existing + 46 developer in `pipeTool.test.ts` + 10 tester in `pipeTool.tester.test.ts`). Both pipe files: `npx vitest run src/model/pipeTool` gives 56 passed (developer file alone: 46). `npm run lint`, `npm run typecheck` and `npm run build` are clean.

## Manual checks

There is nothing to see in the browser. Read the tests; the main ones:

1. "scripted clicks build the AC5 system": 20 clicks give 4 junctions with 3 pipes each, every connector used once, no open ends.
2. "ending on a pipe interior makes exactly one junction and splits the pipe in two": the two halves keep the colour; only the first keeps the name.
3. "a pipe drawn across another without a click there...": no junction at a crossing.
4. `escape` tests: Esc with a segment leaves an open end; Esc with nothing drawn does nothing; Esc with no draft asks for the Select tool.
5. Refusal tests: occupied connector, component body, last point, doubling back, connecting an object to itself. Each gives a notice and no change.

## Files worth reading, in order

1. `ui/src/model/pipeTool.ts`: `classify`, `previewRoute`, then `click` and `escape`; `attach` does the junction and split.
2. `ui/src/model/pipeTool.test.ts`: the tests above.

## Decisions and known limits

- `previewRoute` returns only the points to add after the last point, not the full route.
- Finishing at the draft's own start point is refused with the "object to itself" notice (it would make two junctions at one spot).
- Clicking the same pipe for start and end is allowed (16.7).
- Branch: the card names `feat/p2-t8-pipe-tool`, which does not exist; the work is on `wt/t_ab0209b8`.
- Not tested: use from the real store or canvas (P2-T9 and later), and CI on macOS (ignored by owner decision).
