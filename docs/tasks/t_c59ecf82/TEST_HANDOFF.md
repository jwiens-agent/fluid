# TEST_HANDOFF: P3-T3 selected segments and the combined move rule (t_c59ecf82)

Branch `feat/p3-t3-segment-move` work branch `wt/t_c59ecf82`. Only `ui/src/model/routing.ts` and `selection.ts` changed, plus two new test files. No store, canvas, schema, connectors, geometry or ops changes.

## Setup
```
cd ui
npm ci
```

## Full suite
```
cd ui && npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean, **56 test files, 1188 tests pass** (1159 before this task + 23 in `routing.selected.test.ts` + 6 in `selection.segments.test.ts`), build succeeds.
Focused: `npx vitest run src/model/routing.selected.test.ts src/model/selection.segments.test.ts` -> 29 pass.

## API under test
- `moveSelected(doc, ids, segments, d) -> { doc, segments, refused }` (PLAN 25.4/25.5).
- `sameSegment`, `addSegments`, `removeSegment`, `shiftRemoveSegment`, `keepSegments(segments, prevDoc, nextDoc)`, `selectedObjectIds(selection, segments)` in `selection.ts`.

## Test cases (all in the two new files; each asserts exact routes)
Fixture used for many: J1 (0,0), J2 (10,10), pipe P route (0,0),(5,0),(5,10),(10,10), both ends attached ("zig").

| # | Input | Expected | Criterion |
|---|---|---|---|
| 1 | zig, no ids, seg P:1 (vertical), d=(1,0) / (-1,0) | x of the vertical segment 6 / 4 | AC2 |
| 2 | zig, seg P:0 (horizontal), d=(1,0) | same doc reference, refused false | AC2 |
| 3 | zig, seg P:0 d=(0,1); seg P:2 d=(0,-1); seg P:1 d=(0,1) | jogs (0,0),(0,1),(5,1)... / (5,9),(10,9),(10,10) / same doc | AC2 |
| 4 | d=(0,0) | same doc and same segments array | AC2 |
| 5 | J1+J2 moving, seg P:1, d=(1,0) | (1,0),(6,0),(6,10),(11,10) translated once | AC3 |
| 6 | pipe open both ends, ids=[P], seg P:1, d=(2,3) | whole route +d | AC3 |
| 7 | J1,J2,P in ids plus segs 0 and 2, d=(-2,4) | route +d once (no double move) | AC3 |
| 8 | two junctions with two pipes | section between them follows | AC3 |
| 9 | J1 moving, seg 0 selected, d=(2,1) | (2,1),(2,5),(10,5),(10,10) | AC3 |
| 10 | 25.4 worked example, B1 moving, seg 1, d=(1,1) | (7,6),(12,6),(12,10),(16,10); without seg: (7,6),(11,6),(11,10),(16,10) | AC3 |
| 11 | jog at fixed end, seg 0 d=(3,2) / seg 2 d=(3,-2) | jog at a / jog before b; refs follow | AC3, AC5 |
| 12 | open end, seg 2, d=(1,-3) | (0,0),(5,0),(5,7),(10,7) | AC3 |
| 13 | adjacent segs 0+1, d=(2,3); non adjacent 0+2 on 5-segment route, d=(1,2) | exact routes, refs remapped | AC3, AC5 |
| 14 | two pipes + component + junction, d=(2,1) | exact routes and positions | AC3 |
| 15 | single segment, B1 moving, seg 0, d=(1,2) | (7,7),(12,7),(12,5) | AC3 |
| 16 | refs to unknown pipe or bad index | ignored | edge |
| 17 | route that turns back on itself | ref dropped | AC5 |
| 18 | junction at 999,999 moved +1 / +2; -999,999 moved -1 / -2 | accepted at +-1,000,000; refused at 1,000,001 with input doc reference | AC6 |
| 19 | segment shift d=(999995,0) / (999996,0) | accepted (x=1,000,000) / refused, input doc and input segments array returned | AC6 |
| 20 | `K` moved and only segment part overflows | whole edit refused | AC6 |
| 21 | 2,000 random cases (seed 20261203) over every `v2/valid` fixture plus generated docs | `moveSelected(...,[],d)` deep-equals `moveObjects`; one ref deep-equals `dragSegment` | AC1 |
| 22 | 1,200 random selections (seed 77), d in -5..5 | parseDrawing ok, a/b unchanged, case-3 points are input + (eps x dx, eps y dy), refs unique and in range | AC4 |
| 23 | helper tests in `selection.segments.test.ts` | add idempotent and ordered; Shift removal also drops the pipe; `keepSegments` drops changed/deleted pipes; `selectedObjectIds` order and dedupe | AC7 |

Existing `routing*.test.ts` and `selection.test.ts` are unedited and pass.

## Edge cases and failure paths
- Refusal returns the input doc and the input segments array (same references), never clamped.
- A refs list holding stale refs (unknown pipe, index out of range): ignored and dropped from a successful result.
- Moves that change nothing (along-only on segments) return the same doc and segments and `refused: false`.

## Tester additions requested by the card
Add independent tests (in the two model test files or `docs/tasks/t_c59ecf82/tester/`) for: several segments on one pipe and on different pipes; mixed segments with components and junctions; arrow keys along/across; pipe translated by its ends plus a selected segment; boundary refusals at +-1,000,000. Confirm CI `ci` and `portability (windows)` green; ignore macOS.
