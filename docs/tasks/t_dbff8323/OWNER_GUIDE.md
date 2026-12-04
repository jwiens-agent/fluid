# OWNER_GUIDE: P3-T4 layout change and multi-component parameters

## What changed and why
Two pure model functions, with no screen yet (the store, canvas and Inspector come in later tasks):
- `setConnectorLayout` (new `ui/src/model/layout.ts`) changes the connector layout of components. Switching in/out swaps pipe ends so pipes stay attached. Changing sides moves the connectors, so the pipe section touching each moved connector is cut off (a one-section pipe is deleted). It reports how many sections it removed and gives the notice text.
- `updateParametersMany` (in `ops.ts`) sets one parameter on several components at once, for multi-edit.
Both go through the same "must still be a valid drawing" check as every other edit; a refusal gives back the unchanged drawing.

## How to run
```
cd ui && npm ci && npm test
```
Expected: 63 files, 1357 tests pass. Also `npm run lint`, `npm run typecheck`, `npm run build`. Nothing visible in the app changes.

## Manual checks
1. `npx vitest run src/model/layout.test.ts` -> 58 tests pass (switch, every pair of sides, edge cases, arrangement, canonical form, notice text, a randomized check).
2. `npx vitest run src/model/ops.many.test.ts` -> multi-edit cases pass.
3. `npx vitest run src/storage/persistence.layouts.test.tsx` -> all 12 layouts survive file save/open, autosave/reload and copy/paste.

## Files to read, in order
1. `ui/src/model/layout.ts` - the layout operation and notice text.
2. `ui/src/model/ops.ts` - `updateParametersMany` only.
3. `ui/src/model/layout.test.ts`, `ui/src/model/ops.many.test.ts`, `ui/src/storage/persistence.layouts.test.tsx` - the tests.

## Known limits
- No UI use yet (P3-T6, T8, T9).
- `all-layouts.json` is not in the repo, so the persistence test builds the 12-layout drawing in code.
- A 2-segment pipe with both ends on one component cannot exist in a valid drawing, so only 1 and 3 segments are tested for that case.
- The refusal path is tested only with a doc already outside the drawing area (the plan says no refusal is reachable otherwise).
