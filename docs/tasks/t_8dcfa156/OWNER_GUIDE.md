# OWNER GUIDE: P2-T7 UI model: routing (move, nudge, segment drag)

## What changed and why
A new pure module `ui/src/model/routing.ts` decides how pipes re-route when you move things or drag a pipe segment. `moveObjects` moves components and junctions and re-routes their pipes (a moved end drags only the first segment's far point sideways, keeping your other bends). `dragSegment` moves one segment sideways, stretching its neighbours, adding a jog when the end is attached to a connector or junction. Nothing is on screen yet: later tasks (store, canvas) call these. Nudging adds exactly ±1 grid unit, so the junction nudge bug (PLAN 16.16) cannot happen in the model; it has dedicated tests for junctions alone and mixed with components.

## How to run on the Mac
```
cd ui
npm ci
npx vitest run src/model/routing.test.ts   # 35 tests pass (plus 72 tester property tests in routing.property.test.ts)
npm run lint && npm run typecheck && npm test && npm run build   # full suite: 785 tests pass
```
There is nothing to look at in the app yet.

## Manual checks
1. Run the routing tests: expect "35 passed".
2. Run the full suite: expect "785 passed".
3. Read the test "nudge x100": 100 ±1 moves, including negative coordinates, move each object exactly by the sum.
4. Read the randomized test: 500 seeded moves and drags over `ac5-bent`, every result checked by `parseDrawing`.

## Files worth reading, in order
1. `ui/src/model/routing.ts`: `endFollow`, `movePipe`, `moveObjects`, `dragSegment` (~110 lines).
2. `ui/src/model/routing.test.ts`: the `invariant()` helper first, then the cases.

## Known limits
- No collision checking: pipes may pass over components (documented, PLAN 16.4).
- Not wired to the store or canvas yet (P2-T9 and later); the `SegmentRef` type is defined here structurally and can be moved when the store lands.
- Offsets are rounded to whole grid units.
- Not tested in a browser (model only).

## Round 1 fix: edge-of-range edits are refused (ruling R-VALID)
`moveObjects` and `dragSegment` now end with a check that the result passes `parseDrawing`. If an edit would push anything (a junction, a connector anchor, a jog or the fixed coincident-end detour) outside ±1,000,000, the whole edit is refused: the function returns the **same `doc` reference** unchanged, with no clamping. Callers treat that as a no-op. Manual check: `npx vitest run src/model/routing.test.ts -t boundary` expects 9 passed (junction at each limit, port anchor, coincident-end detour, drag at limit, two-end jog, mixed selection). The property suite also runs 300 random steps from the edge and asserts every step is the same reference or valid.
