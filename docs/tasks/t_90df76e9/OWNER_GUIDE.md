# OWNER_GUIDE: P2-T5 UI geometry, v1→v2 migration, drawing check

Kanban card: t_90df76e9

## What changed and why
Phase 2 moves the drawing model to grid units with stored pipe routes. This card adds the pure TypeScript building blocks, with no screen changes yet:
- `geometry.ts`: component boxes and port anchors, route normalization, default routes, segments, locating a point on a route, pipe crossings.
- `migrate.ts`: turns an old (v1, pixel) drawing into a new (v2, grid) one, so your old drawings still open.
- `checkDrawing.ts`: `parseDrawing(json)` is the gatekeeper for stored data and opened files. It migrates v1, checks the v2 format, checks ids and connections and the route rules, and tidies routes.

Route tidying follows the architect's ruling: both ends stay, repeated points and the middle point of two parallel consecutive segments are removed (so a route that doubles back shrinks), and a route that shrinks to a single point becomes a small 1x1 detour.

## How to run it
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: everything passes, 546 tests in 26 files (443 before, 103 new). There is no visible change in the app yet; these modules are used by later cards.

## Manual checks
1. `npx vitest run src/model/migrate.test.ts` shows 13 passing tests. Six of them compare each old example file with its hand-written new version; they match exactly.
2. `npx vitest run src/model/geometry.test.ts` shows 37 passing. The "crossings" group covers plus, T-touch, shared junction, self-crossing and overlap.
3. `npx vitest run src/model/checkDrawing.test.ts` shows 53 passing. Look at the "refusals name the object" group for the readable messages.
4. Optional: in a scratch test, call `parseDrawing` on `schema/examples/valid/single-loop.json` (old format): you get `migrated: true`.

## Files worth reading, in order
1. `ui/src/model/geometry.ts`: the grid rules and `normalize`.
2. `ui/src/model/migrate.ts`: the six migration rules, short.
3. `ui/src/model/checkDrawing.ts`: the gatekeeper and the messages.
4. `ui/src/model/geometry.test.ts`, `migrate.test.ts`, `checkDrawing.test.ts`: the examples behind each rule.

## Known limits
- No UI uses these yet; wiring is in later cards (P2-T9).
- The repo does not use TypeScript strict mode, so code reading a `parseDrawing` result must test `'message' in result` rather than `result.ok`.
- `schema.v2.test.ts` keeps its own geometry helper for now.
- CI (including the macOS and Windows jobs) is run on the pushed head; see the PR.
