# TEST_HANDOFF: V2.1-T8 UI contract v3, migration and storage (card t_707c5df2)

Branch: `feat/v2-1-t8-ui-contract-v3`. All work is under `ui/` plus README.md and docs/tasks/t_707c5df2/.
Owner approval is required before merge (storage and migration change).

## Setup (exactly as typed)

```
cd ui
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Expected: lint and typecheck print nothing after the script banner; `npm test`
ends with `Test Files  98 passed (98)` and `Tests  1973 passed (1973)`;
build prints `✓ built`. (The chunk-size warning is normal.)

For the real browser run: engine `cargo run -p fluid-api` in one terminal and
`cd ui && npm run dev` in another; use a **fresh browser profile** (or a private
window) for every case below.

## Test cases

### TC1 Migration rule (AC1) — `src/model/migrate.v3.test.ts`
- Input: every file in `schema/examples/v2/valid`, `v2/engine-invalid`, `v2/connectors/valid`, and the AC5 drawing.
- Expected: `migrateV2` output = same file with `version: 3`, every coil `coil_type: "direct_load"` + `airside: {position: <same>}`, three empty arrays last; `migrateV2(v2 AC5)` deep-equals `schema/examples/v3/valid/ac5-parallel-coils.json`.
- `migrateToV3(v3doc)` returns the same reference. v1 files migrate through v2 (`parseDrawing` of `schema/examples/valid/*.json` equals `migrateV2(v2/valid/<same name>)`). A migrated file saved and parsed again is identical and `migrated: false`.
- Run: `npx vitest run src/model/migrate.v3.test.ts`.

### TC2 Storage (AC2) — `src/storage/persistence.v3.test.tsx`
- Only `fluid.drawing.v2` present: drawing loads migrated, `setItem` never called on load, v3 key null, v2 untouched.
- After one edit and 500 ms: `fluid.drawing.v3` holds `"version": 3`; the v2 value is byte-identical; only the v3 key was passed to `setItem`.
- Both keys present: v3 wins. v2 beats v1. Corrupt v3 (`{not json`) with a good v2 present: empty drawing, the corrupted notice, nothing overwritten (no fallback to v2). v1 only: migrated through v2 to v3, no write.

### TC3 Water view unchanged (AC3)
- Same file, "AC3" test: v2 autosave of the AC5 drawing, fetch mocked with the v3 result, click Calculate. Expected: the request body deep-equals `schema/examples/v3/valid/ac5-parallel-coils.json`; the cards show `8,151 lb/hr`, `16.77 GPM`, `164.7 → 180.0 F` on B1.
- Existing UI tests: **all pass but about 35 test files were edited** (fixtures moved to v3; assertions unchanged except the cases listed under "Edits to existing tests" below). Review that list; PLAN 59.6 expected fewer, this is the divergence.

### TC4 Units (AC4) — `src/units/units.air.test.ts`
- 1,000 CFM = 471.9474432 L/s; 1,000 BTU/hr·F = 527.5279263 W/K; `toIP(fromIP(v))` within 1e-12 for `airFlow`, `ua`, `ratio`; IP functions are identity under `Object.is`; standard decimals 0/1, 0/1, 3/3.

### TC5 Contract (AC5)
- `src/model/schema.v2.test.ts` ("TS error codes equal the v3 schema…"): the TS list equals the v3 result schema enum (29 errors, 3 warnings, 32 codes); the TS list minus the six new codes equals the v2 schema enum (the v2 assertions are kept).
- `migrate.v3.test.ts` "Air side coil max_water_gpm": `rc-s.json` coil with and without `max_water_gpm` is accepted; 0, -1 and `null` are refused; a file without it opens and saves without it (the default is never written).

### TC6 ids/defaults/ops — `src/model/ids.v3.test.ts`, `ops.v3.test.ts`
- Prefixes R, DJ, D start at 1, continue past the highest number, do not collide (`DJ7` does not count for `D` or `J`).
- A new coil from `addObject`: keys `id,type,position,airside,parameters`, `coil_type: direct_load`, `airside.position` = position. Rooms/duct arrays survive every op (same references).

### TC7 Inspector narrowing — `src/inspector/airsideNarrowing.test.tsx`
- An Air side coil selected (from `rc-s.json`, route bent) shows no Load / Design dT fields and does not crash; multi-select of Air side coils shows no Direct load fields.

### TC8 Real browser (AC7), fresh context each
1. Seed the v2 autosave: on the **main build** run the app, draw or load `schema/examples/v2/valid/ac5-parallel-coils.json` (Open file…), reload once. Note the Calculate numbers (screenshot). Stop, start the new build **in the same browser profile** (same origin and port).
   - Expect: the drawing appears unchanged; Calculate gives the same numbers (screenshot of both).
   - DevTools, Application, Local Storage: `fluid.drawing.v2` present and unchanged; no `fluid.drawing.v3` until you edit.
2. Edit (nudge a component), wait 1 s: `fluid.drawing.v3` now exists with `"version": 3`; the v2 value is still identical.
3. Save to file: `"version": 3`, coils have `coil_type` and `airside`, `rooms`, `duct_nodes`, `ducts` are `[]`.
4. Open a v1 file (`schema/examples/valid/ac5-parallel-coils.json`) and a v2 file (`schema/examples/v2/valid/ac5-parallel-coils.json`): both open, same drawing, same Save text.
5. Round-trip every file in `schema/examples/v3/valid`: Open, Save, compare the JSON (`diff <(jq -S . a) <(jq -S . b)`). **Known gap:** `rc-s.json` and `rc-s-max-water.json` contain a diagonal duct `D7` and are refused by design (G1, PLAN 59.1). Expected notice: `… was not opened: Duct D7's route has a diagonal segment from (26, 14) to (46, 18). Segments must be horizontal or vertical.` `water-only.json` and `ac5-parallel-coils.json` round-trip exactly. Record the two refusals as a fixture defect (not a T8 defect), unless the orchestrator says the UI must accept them.
6. Invalid v3 files: open each file in `schema/examples/v3/invalid`: every one is refused with the notice `<name> was not opened: …`, and the drawing and the confirm prompt never change.
7. Open a `{"version": 4}` file: notice `… Unsupported drawing version 4. Expected 1, 2 or 3.`

### Edge cases and failure paths
- Delete `fluid.drawing.v3` only, reload: the v2 drawing returns. Put garbage in `fluid.drawing.v3`: empty drawing + notice "The saved drawing could not be read…"; the garbage stays until you edit.
- "New drawing" writes an empty v3 autosave; afterwards the old v2 entry is not read again (v3 wins).
- Duplicate id across lists (`schema/examples/v3/engine-invalid/duplicate-id-across-networks.json`): refused, "The id P1 is used twice (pipe P1 and room P1). Ids must be unique."
- Other `v3/engine-invalid` files (once the duct is bent) load; the engine reports them.

## Edits to existing tests (all fixtures moved to v3 unless noted)
Kept intent, changed expectation: `checkDrawing*.test.ts` (a v2/v1 file now loads with `migrated: true` as `migrateV2(...)`; unsupported example is version 4, message `Expected 1, 2 or 3.`), `connectors.contract.test.ts` and `geometry.tester.test.ts` (v2 fixtures expect `migrateV2(fixture)`), `schema.v2.test.ts`/`schema.v2.tester.test.ts` (59.6: TS code lists vs the v3 result schema, `SCHEMA_VERSION` 3), `persistence*.test.tsx`/`files.tester.test.tsx`/`fileio.test.tsx` (key `fluid.drawing.v3`; v2 examples are stored under the v2 key and must load migrated without a write), `units.test.ts` (new quantities in the tables), `store.test.ts`/`JsonView.test.tsx` (empty doc is v3), `ops.test.ts`/`ops.many.test.ts`/`clipboard.test.ts`/`layout*.test.ts` (a coil has `coil_type` and `airside`). Remaining files: fixtures only.

## Full suite

`cd ui && npm test` → `Test Files  98 passed (98)`, `Tests  1973 passed (1973)`, zero failures. CI: `ci` and `portability (windows)` must be green on the final head; ignore `portability (macos)`. Windows timeouts: the new Calculate test has `timeout: 30_000`.
