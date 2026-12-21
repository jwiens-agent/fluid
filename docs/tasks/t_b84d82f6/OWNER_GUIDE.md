# V2.1.1-T6 — UI on v4: migration, no Mode field, signed loads (owner guide)

Kanban card: t_b84d82f6 · Branch: `feat/v2-1-1-t6` · **Needs owner approval before merge.**

## What changed and why
The drawing file format is now **version 4**. Rooms and coils no longer have a Mode (cooling or heating). The sign of the load says it instead (R31): **+ means heat added to the fluid**. A room at +Q is a cooling load (the room gains heat and warms the air). A Direct load coil at +Q adds heat to the water, so it cools the air. Older files (v1, v2, v3) open and are converted by the same table the engine uses (PLAN 70.1.2): cooling → +Q, heating → −Q, Mode dropped, and a Direct load coil loses its Airside block. Saving writes v4. New objects get the L86 defaults.

## Run it
```
cd ui
npm ci
npm run dev
```
Open the address it prints (usually http://localhost:5173).

Before any **Calculate** step, start the engine: from the repo root, in a second terminal, run `cargo run -p fluid-api`. Leave it running.

## Manual checks
1. **No Mode field.** Click a room, an Air side coil and a Direct load coil in turn (Airside view for rooms). Expected: none has a Mode dropdown.
2. **Signed room load.** Click a room, type `-5000` in "Sensible load", press Tab. Expected: it keeps `-5000`. The hint under it reads: "Positive: heat gained by the room, which warms the air (a cooling load). Negative: heat lost, a heating load."
3. **Direct load refuses 0.** Click a Direct load coil, type `0` in "Load", press Tab. Expected: the message "Must not be 0." and the old value stays. The hint reads: "Positive: heat added to the water (the coil cools the air). Negative: heat taken from the water (the coil heats the air)."
4. **Defaults.** Add a room: +12000 BTU/hr at 75 F. Add a Direct load coil: −10000 BTU/hr, dT 20. A new Air side coil: 55 F leaving air, nominal 24000 BTU/hr, 4.8 GPM, 800 CFM, 44 F water, 78 F air.
5. **Old files.** Use Open file on any file in `schema/examples/v3/valid/` (or v1, v2). Expected: it opens; a heating room shows a negative load. Save to file: the saved JSON starts with `"version": 4`.
6. **Autosave from before.** If your browser held a v3 autosave, reload: it opens as v4 (the old key is left alone).
7. **ac5-two-rooms.** Open file `schema/examples/v4/valid/ac5-two-rooms.json`. Expected: it opens with two rooms. Calculate to compare with `schema/examples/v4/results/ac5-two-rooms.result.json`.
8. **The self-connected pipe (your test case).** Open file `schema/examples/v4/engine-invalid/self-connected-pipe.json`. Expected: it opens without a crash, with pipe PSELF drawn as a visible loop (four points, three segments) from the boiler's out port down, left and back up to the boiler's in port. With the engine running, press Calculate. Expected: no crash, and the engine reports an `invalid_pipe` result for PSELF (the pipe starts and ends on the same boiler), which is the expected answer for this example.

## Files worth reading (in order)
1. `ui/src/model/migrate.ts` — `migrateV3toV4` (the 70.1.2 table) and the v1→v4 chain.
2. `ui/src/model/schema.ts`, `schemaV3.ts` — live v4 types; frozen v3 types for the migration.
3. `ui/src/model/checkDrawing.ts` — v4 validator, chain of versions. File Open is strict: it refuses a bad route.
4. `ui/src/model/defaults.ts` — L86 defaults.
5. `ui/src/inspector/kindFields.tsx`, `AirSideFields.tsx`, `loadText.ts`, `NumberField.tsx`, `validation.ts` — Mode removed, hints, signed rules.
6. `ui/src/model/ops.ts`, `views.ts` — type switch, Direct load loses `airside`.
7. `ui/src/storage/persistence.ts`, `fileio.ts` — key `fluid.drawing.v4`, older keys read-only.
8. New tests: `migrate.v4.test.ts`, `signedLoads.test.tsx`, `persistence.v4.test.tsx`.

## Things you should know (decisions and limits)
> **Superseded in part by V2.1.1-T8 (card t_ba1e2d6e, L87).** The interim copy described below is gone: a new, pasted or switched coil is placed in one view only and waits in the other view's "Coils (n)" tab. `coil-without-position.json` and `coil-unplaced-water.json` now open.

- **Schema strictness.** The v4 schema trips ajv's `strictTypes` and `strictRequired` (its coil `if/then` has no `type`, and `not.required` names `airside` without defining it there). The schema *definitions* are unchanged; six example files had route-only edits (see below). The UI turns those two checks off for v4 only (`checkDrawing.ts`, with a comment). If you prefer the schema be fixed, that is a T4 follow-up.
- **Example routes (your confirmation needed at merge).** The engine does not check geometry, and four of T4's v4 example files had routes that were diagonal or off their connectors. I corrected only the `route` arrays of `valid/ac5-two-rooms`, `valid/coil-without-airside`, `engine-invalid/room-load-zero` and `engine-invalid/self-connected-pipe` (PSELF is now a visible loop). Two more files had to change the same way, because the engine's cargo test `v4_fixtures_are_the_conversion_of_every_v3_fixture` requires them to match: `v3/invalid/coil-without-airside` and `v3/invalid/room-load-zero` (routes only). The engine ignores routes, so its results are unchanged and all cargo tests pass. File Open stays strict.
- **An unplaced coil stays unplaced.** Editing a coil that has no `airside` (rename, parameters, move in Water view) leaves it unplaced in the Airside view. A coil newly placed in the Water view (from the palette or by paste), or switched from Direct load to Air side, gets the interim copy. The original coil you copied stays unplaced.
- **Coil with no water position** (`valid/coil-without-position.json`) is refused with a clear message: it needs the Coils tab (T8).
- **Paste in the Water view gets the interim copy too.** Copying C1 (unplaced) and pasting it in the Water view creates a new coil in that view. Under 70.1.5 that is a Water placement, so the new coil gets `airside.position` equal to its water position, until T8/T13 (70.5.3) redefine paste. The original C1 stays unplaced. If the copy's air connectors land on open duct ends (D1.a, D6.b in `coil-without-airside`), those ends connect (R30.1). A store test covers this (`t6.round1.test.ts`).
- **Six example files had route-only edits:** four v4 (`valid/ac5-two-rooms`, `valid/coil-without-airside`, `engine-invalid/room-load-zero`, `engine-invalid/self-connected-pipe`) and two v3/invalid (`coil-without-airside`, `room-load-zero`). Please confirm them at merge.
- A Direct load coil switched to Air side gets an interim Airside position copied from its water position; the Coils tab (T8) will replace that.
- Room results still show the load magnitude (T2). The derived-duty display is T7.
- Not tested: a real browser walk (the tester does that); Windows (CI does).

## Existing tests edited (L87)
Rule replaced and requirement: **R31** (Mode fields, mode defaults, signed loads, "Expected 1, 2 or 3" → "1, 2, 3 or 4"), **R25 / 70.1.2** (version 3 → 4, the v3→v4 migration, Direct load `airside` removed), **L86** (new defaults), **T4** (new v4 engine-invalid fixtures in the compat list). Most edits are mechanical: `mode:` removed from fixtures, heating loads made negative, `version: 3` → `4`, `migrateV2` → `migrateV2toV4`. Tests that asserted behaviour in themselves (renamed or deleted) are: Mode-select tests in `Inspector.test.tsx`, `room.test.tsx`, `multiEdit.test.tsx`, `ops.many.test.ts`, `airside.test.tsx` (R31); the "greater than 0" load checks in `units*.test.tsx`, `colours.test.tsx`, `commitOnEnterBlur.test.tsx`, `inspector.tester.test.tsx`, `tester.integration.test.tsx`, `validation*.test.ts` (R31: signed loads); `airsideCoil.test.tsx`, `views.test.ts`, `ductRendering.test.tsx`, `store.views.test.tsx` (L74/70.1.2: no Direct load airside); `migrate.v3.test.ts`, `fileio.v3.tester.test.ts`, `persistence*.test.tsx`, `checkDrawing*.test.ts`, `schema.v2*.test.ts`, `coilDefault.test.ts` (v3 → v4); `maxWaterFlow.test.tsx` (L86 nominal 4.8 GPM).

Full list of edited test files:
- `ui/src/api/client.test.ts`
- `ui/src/canvas/airsideNodes.test.tsx`
- `ui/src/canvas/componentMove.test.tsx`
- `ui/src/canvas/ductRendering.test.tsx`
- `ui/src/canvas/ductStyle.test.tsx`
- `ui/src/canvas/pipe/pipe.test.tsx`
- `ui/src/canvas/pipe/pipe.tester.test.tsx`
- `ui/src/canvas/pipeRendering.test.tsx`
- `ui/src/canvas/place/airsideCoil.test.tsx`
- `ui/src/canvas/place/airsideCoil.tester.test.tsx`
- `ui/src/canvas/select/select.test.tsx`
- `ui/src/canvas/viewSwitch.test.tsx`
- `ui/src/inspector/Inspector.test.tsx`
- `ui/src/inspector/airside.test.tsx`
- `ui/src/inspector/colours.test.tsx`
- `ui/src/inspector/commitOnEnterBlur.test.tsx`
- `ui/src/inspector/inspector.tester.test.tsx`
- `ui/src/inspector/maxWaterFlow.test.tsx`
- `ui/src/inspector/multiEdit.test.tsx`
- `ui/src/inspector/room.test.tsx`
- `ui/src/inspector/roomAirflow.test.tsx`
- `ui/src/inspector/roomConnectors.test.tsx`
- `ui/src/inspector/t11.tester.test.ts`
- `ui/src/inspector/t11.tester.test.tsx`
- `ui/src/inspector/t5.tester.test.tsx`
- `ui/src/inspector/tester.integration.test.tsx`
- `ui/src/inspector/units.test.tsx`
- `ui/src/inspector/units.tester.test.tsx`
- `ui/src/inspector/validation.air.test.ts`
- `ui/src/inspector/validation.test.ts`
- `ui/src/json/JsonView.test.tsx`
- `ui/src/model/checkDrawing.connect.test.ts`
- `ui/src/model/checkDrawing.test.ts`
- `ui/src/model/checkDrawing.tester.test.ts`
- `ui/src/model/clipboard.test.ts`
- `ui/src/model/coilDefault.test.ts`
- `ui/src/model/coilDefault.tester.test.ts`
- `ui/src/model/connect.compat.test.ts`
- `ui/src/model/connect.property.test.ts`
- `ui/src/model/connect.test.ts`
- `ui/src/model/connect.tester.test.ts`
- `ui/src/model/connectors.contract.test.ts`
- `ui/src/model/geometry.test.ts`
- `ui/src/model/geometry.tester.test.ts`
- `ui/src/model/history.test.ts`
- `ui/src/model/layout.test.ts`
- `ui/src/model/layout.tester.test.ts`
- `ui/src/model/migrate.v3.test.ts`
- `ui/src/model/ops.many.test.ts`
- `ui/src/model/ops.test.ts`
- `ui/src/model/ops.v3.test.ts`
- `ui/src/model/p2t6.rvalid.tester.test.ts`
- `ui/src/model/pipeTool.test.ts`
- `ui/src/model/pipeTool.tester.test.ts`
- `ui/src/model/routing.property.test.ts`
- `ui/src/model/routing.rvalid.tester.test.ts`
- `ui/src/model/routing.selected.test.ts`
- `ui/src/model/routing.test.ts`
- `ui/src/model/routing.tester.test.ts`
- `ui/src/model/schema.v2.test.ts`
- `ui/src/model/schema.v2.tester.test.ts`
- `ui/src/model/segmentJunction.round1.tester.test.ts`
- `ui/src/model/segmentJunction.round2.test.ts`
- `ui/src/model/segmentJunction.round2.tester.test.ts`
- `ui/src/model/segmentJunction.test.ts`
- `ui/src/model/segmentJunction.tester.test.ts`
- `ui/src/model/selection.segments.test.ts`
- `ui/src/model/selection.test.ts`
- `ui/src/model/t9r2.tester.test.ts`
- `ui/src/model/views.test.ts`
- `ui/src/model/views.tester.test.ts`
- `ui/src/results/airsideCards.test.tsx`
- `ui/src/results/results.test.tsx`
- `ui/src/storage/coilLayouts.test.tsx`
- `ui/src/storage/fileio.test.tsx`
- `ui/src/storage/fileio.v3.tester.test.ts`
- `ui/src/storage/files.tester.test.tsx`
- `ui/src/storage/persistence.fixtures.tester.test.tsx`
- `ui/src/storage/persistence.layouts.test.tsx`
- `ui/src/storage/persistence.test.tsx`
- `ui/src/storage/persistence.v1.test.tsx`
- `ui/src/storage/persistence.v3.test.tsx`
- `ui/src/store.junction.test.tsx`
- `ui/src/store.test.ts`
- `ui/src/store.views.test.tsx`
- `ui/src/t9r3.pipeStacked.test.ts`
- `ui/src/t9r4.interleaved.test.ts`
