# TEST_HANDOFF: P2-T5 UI geometry, v1→v2 migration, drawing check

Card t_90df76e9. Branch `feat/p2-t5-geometry-migration`. Files: `ui/src/model/geometry.ts`, `migrate.ts`, `checkDrawing.ts` and their `*.test.ts`. Nothing else changed apart from these docs.

## Setup
```
cd ui
npm ci
```

## Full suite (run from `ui/`)
```
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean, build succeeds, **546 tests pass in 26 files** (443 existing + 103 new: geometry 37, migrate 13, checkDrawing 53).

Single files: `npx vitest run src/model/geometry.test.ts` (37), `migrate.test.ts` (13), `checkDrawing.test.ts` (53).

## Acceptance criteria and how to check them
1. **migrateV1 equals the v2 fixtures** (AC1). `npx vitest run src/model/migrate.test.ts`. Six tests named `migrateV1(<name>) deep-equals v2/valid/<name>`, one per file in `schema/examples/valid/` (ac5-parallel-coils, boiler-chiller-series, chiller-parallel, series-coils, single-loop, two-loops). Each checks deep-equality and identical JSON text (key order). Manual: `migrateV1(JSON.parse(<v1 file>))` must equal the same-named file in `schema/examples/v2/valid/`.
2. **normalize/defaultRoute satisfy G1/G2** (AC2). Test "property table: 100+ point pairs ..." in `geometry.test.ts` builds 336 pairs (including equal points and points one cell apart) and asserts both ends are kept, G1 and G2 hold. Hand check: `defaultRoute((0,0),(4,2))` = (0,0),(2,0),(2,2),(4,2); `defaultRoute((0,0),(5,2))` = (0,0),(2,0),(2,2),(5,2); equal points (3,3) = (3,3),(4,3),(4,4),(3,4),(3,3).
3. **parseDrawing** (AC3), `checkDrawing.test.ts`:
   - Accepts all 8 `v2/valid` and 6 `v2/engine-invalid` fixtures, result deep-equal (and same JSON text) to the input, `migrated: false`.
   - Rejects all 8 `v2/invalid` fixtures with a message.
   - Accepts the 6 v1 valid fixtures with `migrated: true`, equal to the v2 fixtures.
   - Rejections, each message names the object: route not starting at anchor ("Pipe P1's route does not start at its connector B1 out"), route not ending at anchor, diagonal segment, duplicate id ("The id B1 is used twice (component B1 and junction B1)"), dangling end id ("Pipe P1's end b refers to GHOST, which is not in the drawing"), port on a junction end ("Pipe P1's end b is junction J1, which has no ports"), component end without a port.
4. **crossings** (AC4), `geometry.test.ts` describe "crossings": plus = 1 crossing (the vertical segment is reported as the one with the gap); T-touch (both orientations) = none; L bend touching another pipe = none; shared junction (a junction at the crossing point, and pipes meeting at a junction) = none; self-crossing pipe = 1; collinear overlap = none.

## G2 ruling (architect, SCHEMA.md 1.7)
- Straight run: `(0,0)→(1,0)→(3,0)` becomes `(0,0)→(3,0)` (normalize and parseDrawing tests).
- Doubled back: `(0,0)→(3,0)→(1,0)` becomes `(0,0)→(1,0)`.
- Collapse to one point: `(0,0)→(3,0)→(0,0)` becomes the detour `(0,0),(1,0),(1,1),(0,1),(0,0)` (`normalizeRoute`, and via `parseDrawing`).
- Repeated points are removed; ends are never changed, so G3 still holds after normalizing.

## Edge cases to try
- A fully open pipe (no `a`, no `b`) with any orthogonal route loads (G3 does not apply).
- Open end on one side: only the connected end is G3-checked.
- Engine-level problems (two pipes on one port, open end, unconnected port) load, not refused.
- A v1 file with a pipe end id not in the file: refused, message names the pipe and the id.
- Inputs are never mutated; outputs never contain `-0`.
- Non-strict TS note: the repo tsconfig has no `strict`, so `ParseResult` does not narrow on `r.ok`. Use `'message' in r` (the tests do) until strict mode is enabled.

## Known limits
`schema.v2.test.ts` still uses its own G1-G3 helper (not in my Files list); swapping it for `checkDrawing` is for a later card.
