# OWNER_GUIDE: P2-T1 Contract v2 (card t_37d9925f)

**This change needs your approval before merge.** It fixes the version 2 file
format that every saved drawing and downloaded file will use from now on.
Changing it later means another migration.

## What changed and why

Phase 2 lets you draw pipes anywhere, with bends and open ends, and the flow
direction is worked out for you. That needs a new data format. This task writes
the format down, and nothing else:

- Two JSON Schemas for version 2 (the request and the result).
- Sample files ("fixtures") for good, engine-rejected and malformed documents.
- `docs/SCHEMA.md`, rewritten as the version 2 contract.
- TypeScript types for it, and the old version 1 types kept in their own file.

The app itself does not change. It still builds, sends and shows version 1
documents. The engine is untouched (it still speaks version 1; the next task
makes it accept version 2).

The format in one paragraph: a pipe has two ends `a` and `b` with no flow
meaning, and an omitted end is an open end. Every pipe stores its full `route`,
a list of grid points. All geometry is integer grid units (20 px each); a
component's `position` is the centre of its 4x2-cell box, so its ports are at
x-2 and x+2. Components and pipes may carry a `color` like `#e5484d`. The
result adds `direction` to each pipe, and there are three new error codes:
`pipe_open_end`, `junction_dead_end`, `direction_conflict`.

## How to run it on the Mac

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_37d9925f/ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

You should see 443 tests pass in 23 files (148 of them are new: 93 in
`src/model/schema.v2.test.ts` and 55 independent tester tests in
`src/model/schema.v2.tester.test.ts`). To see the app is unchanged: `npm run dev`, open
the printed address, and use it as before (add a boiler and a coil, connect
them, look at the JSON view). It shows `"version": 1`.

## Manual checks

1. Open `schema/examples/v2/valid/single-loop.json`. Expect `"version": 2`, boiler at `x: 7, y: 11`, coil at `x: 22, y: 11`, pipes with `a`, `b` and a `route` of two points. Check by hand: the old boiler was at pixel (100, 200), and 100/20 + 2 = 7, 200/20 + 1 = 11.
2. Open `schema/examples/v2/valid/ac5-backwards.json`. Expect every pipe's `a` and `b` swapped compared with `ac5-parallel-coils.json`, and its route reversed.
3. Open `schema/examples/v2/valid/ac5-bent.json`. Expect routes with several bends and some `color` values.
4. Open `schema/examples/v2/engine-invalid/open-end.json`. Expect pipe `P2` with no `b`.
5. Open `schema/examples/v2/results/ac5.result.json`. Expect every pipe to have `"direction": "a_to_b"`.
6. Read `docs/SCHEMA.md` sections 1.3 (grid and component box), 1.6 and 1.7 (pipes and the G1 to G3 rules) and 3 (the 26 codes). Decide whether this is the format you want.

## Files worth reading, in order

1. `docs/SCHEMA.md`: the contract in plain words (start at section 1.3 and 1.6).
2. `schema/system-description.v2.schema.json`: the request, machine-readable.
3. `schema/calculation-result.v2.schema.json`: the result, with `direction` and the 23 error codes.
4. `schema/examples/v2/`: the sample files (8 valid, 6 engine-invalid, 8 invalid, 2 results).
5. `ui/src/model/schema.ts`: the version 2 TypeScript types and code lists, including `GridPoint` (integer grid coordinates used for v2 `position` and `route`).
6. `ui/src/model/schemaV1.ts`: the old version 1 request types, moved out unchanged, plus the pixel-space `Position` type (v1 only).
7. `ui/src/model/schema.v2.test.ts` (and the tester's `schema.v2.tester.test.ts`): checks fixtures against the schemas, the geometry rules, the code lists and that SCHEMA.md mentions everything.
8. Small import edits in `ui/src/**` (v1 request types and pixel `Position` now come from `schemaV1`), and four test lines that now say `version: 2` / `direction` in result objects to satisfy the new result types.

## Known limits and not tested

- The engine does not accept version 2 yet, so "valid fixtures calculate to ok" and "engine-invalid fixtures give their code" are not tested here. P2-T2 and P2-T3 do that.
- `junction-only-receives.json` also makes the return junction receive-only, so `node_no_inlet` is expected too; the main expected code is `node_no_outlet`.
- `route-one-point.json` and `bad-color.json` break only UI-only data. The engine may calculate them.
- The geometry rules G1 to G3 are checked by a test helper only; the real checker comes with P2-T5.
- Version 1 result files and the v1 result schema stay as they are; the UI types now describe the version 2 result (the running v1 engine still sends version 1; the UI never reads that field).
