# TEST_HANDOFF: P2-T1 Contract v2 (card t_37d9925f)

Branch: `feat/p2-t1-contract-v2` (worktree branch `wt/t_37d9925f`). Base: main `029babf`.
This task is **OWNER APPROVAL BEFORE MERGE**: it fixes the v2 file format.
The engine is untouched. The app must behave exactly like v1.

## Setup (exact commands)

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_37d9925f
git checkout <the exact head you are testing>
cd ui
npm ci
```

## Full suite

```
npm run lint && npm run typecheck && npm test && npm run build
```

Expected: lint and typecheck print no errors; `npm test` ends with
`Test Files  23 passed (23)` and `Tests  443 passed (443)` (includes the tester's 55 in `schema.v2.tester.test.ts`), of which
`src/model/schema.v2.test.ts` is 93 tests; build prints `built in ...`.
Engine tests are unchanged (no engine files in the diff: `git diff --stat main...HEAD -- engine` is empty).

## Test cases

| # | What | How | Expected | AC |
|---|---|---|---|---|
| 1 | v2 valid fixtures pass the request schema | `npx vitest run src/model/schema.v2.test.ts -t "valid/"` | 8 `valid/` + 6 `engine-invalid/` pass | AC1 |
| 2 | v2 invalid fixtures fail the request schema | same file, `-t "invalid/"` | 8 `invalid/` fixtures rejected; the test "rejects each v2-specific defect for the stated reason" names the failing keyword for each | AC1 |
| 3 | v1 fixtures still pass the v1 schema | `npx vitest run src/model/schema.test.ts src/model/schema.v2.test.ts -t "v1"` | 6 v1 valid pass, 9 v1 invalid fail; v1 docs fail the v2 schema and vice versa | AC1 |
| 4 | G1-G3 on every fixture | `-t "G1-G3"` | 14 fixtures (8 valid + 6 engine-invalid) report no problem; the helper test shows it detects each violation | AC2 |
| 5 | Code lists | `-t "issue codes"` | TS `ERROR_CODES` (23) equals schema error enum; `WARNING_CODES` (3) equals warning enum; 26 distinct; exactly 3 new vs v1 | AC3 |
| 6 | ac5 result | `-t "result schema"` | `ac5.result.json` passes; version 2; all 8 pipes have `direction`; removing `direction` or using another value fails | AC4 |
| 7 | SCHEMA.md coverage | `-t "SCHEMA.md"` | every schema property name and all 26 codes appear in backticks; every fixture file is listed; each engine-invalid row carries its expected code | AC5 |
| 8 | Full commands pass | the full-suite command above | all green | AC6 |

### Manual spot checks (AC5)

1. Open `schema/system-description.v2.schema.json` and `docs/SCHEMA.md` sections 1.1 to 1.7. Every property (`version`, `components`, `nodes`, `pipes`, `id`, `name`, `color`, `position`, `x`, `y`, `type`, `parameters`, `supply_temp_f`, `load_btu_hr`, `dt_f`, `mode`, `a`, `b`, `port`, `route`) is described and its rule (required, range, pattern) matches the schema.
2. Open `schema/calculation-result.v2.schema.json` and SCHEMA.md section 2 and 3: `direction` is required on a pipe result; the error enum (23) in the schema matches the code table order-independently.
3. Compare `docs/PLAN.md` section 14.6 with SCHEMA.md section 6: same fixture names; expected codes as listed (SCHEMA.md adds a note that `junction-only-receives.json` also yields `node_no_inlet` for J2).
4. Hand-check migration of one fixture. `v1 valid/single-loop.json` B1 position (100, 200) gives v2 (7, 11) (`100/20+2`, `200/20+1`); C1 (400, 200) gives (22, 11); P1 route is (9, 11) to (20, 11); P2 route is (24, 11) to (5, 11).

### AC6 browser smoke check (v1 behaviour unchanged)

Install Playwright and headless Chromium in `/tmp`, never in the repo. Run `cd ui && npm run build && npx vite preview --port 4173` and drive `http://localhost:4173`: the palette shows Boiler, Chiller, Coil, Junction; drag a Boiler and a Coil onto the canvas; connect Boiler out to Coil in; the Inspector and JSON view show `"version": 1` with `from`/`to` pipes (the v1 request is unchanged); reload keeps the drawing. No console errors. The engine is not needed for this check (Calculate shows "engine unreachable" in the same way as before this change).

## Edge cases and failure paths

- `invalid/route-one-point.json` and `invalid/bad-color.json` fail the schema only on UI-only data (documented). The tests only require the schema to reject them.
- `-0` must not appear in any v2 fixture (test "never writes -0").
- A v2 fixture with `"b": null` (`null-end.json`) fails; the same pipe with `b` omitted passes (test "accepts the optional v2 fields and open ends").
- Coordinates ±1,000,000 pass, ±1,000,001 fail.
- Either port at either end (`a: B1.in`, `b: C1.out`) passes the schema (the engine decides `direction_conflict`).

## Known limit

The engine fixtures (`engine-invalid`, and "valid calculates to ok") cannot be run against the engine yet: the engine accepts v2 only after P2-T2/P2-T3. P2-T2 and P2-T3 own those checks.

## Round 1 fix checks (GridPoint)

From the repo root: `grep -n "GridPoint" ui/src/model/schema.ts` shows the exported `GridPoint` used by `position` and `route`; `grep -n "Position" ui/src/model/schema.ts` prints nothing; `grep -n "export interface Position" ui/src/model/schemaV1.ts` finds the pixel-space type. Expected: the full suite still reports 23 files / 443 tests, and the v1 smoke above is unchanged.
