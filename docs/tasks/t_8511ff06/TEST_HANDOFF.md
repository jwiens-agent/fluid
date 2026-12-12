# Test handoff: V2.1.1-T9 (card t_8511ff06), branch wt/t_8511ff06

## Setup
```
cd ui
npm ci
```
## Full suite (expected: 131 files, 2588 tests, all pass)
```
npx vitest run
npx tsc -b
npx eslint .
```
## Test cases
| # | What | Input | Expected | Criterion |
|---|------|-------|----------|-----------|
| 1 | Drag a component | `src/canvas/componentMove.test.tsx` "drag" | pipe route unchanged, end it left undefined, other end kept, one undo step restores the doc | AC1 |
| 2 | Arrow nudge | same file, "nudge" | one history entry per press, pipe stays, moving back reconnects | AC1 |
| 3 | Land connector on end | same file, "moving a connector onto a pipe end" | `a` reference present in the doc that Calculate posts | AC1 |
| 4 | Junction drag | same file | pipe follows junction, ref kept, one undo step | AC1 |
| 5 | Layout change | same file "layout change", plus `inspector/connectors.test.tsx`, `roomConnectors.test.tsx`, `store.segments.test.tsx` | all routes unchanged, open end, `notice` null | AC2 |
| 6 | Pass over a connector, mid-pipe junction | `model/connect.test.ts` | pass-over does not connect; end on a junction connects | AC3 |
| 7 | Two connectors on one point | `model/connect.test.ts` | end open, stored reference removed | AC4 |
| 8 | Fixtures unchanged | `model/connect.test.ts` "compatibility" | no a/b changes in `schema/examples/**`, `engine/tests/golden/**` (engine-invalid skipped on purpose) | AC5 |
| 9 | Idempotent, fast | `model/connect.property.test.ts`, "takes under 5 ms" | idempotent, <5 ms with 500 objects | AC6 |
## Edge cases to try by hand
- Move a component with a pipe selected as well: both travel and stay connected.
- Undo/redo after a move: one step each.
- Load a saved drawing whose ends no longer match geometry: ends are corrected on load.
- No file under `engine/` or `schema/` is changed: `git diff --stat main -- engine schema` is empty.
