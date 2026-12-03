# Owner guide: P3-T1 Connectors field and port geometry

**This task needs your approval before merge.** It fixes the saved file format: once drawings are saved with `connectors`, changing the format needs a migration.

## What changed and why

A coil, boiler or chiller can now say where its two connectors sit: `left-right` (today's layout), `top-bottom`, `top`, `bottom`, `left` or `right`, and whether `in` and `out` are swapped. This is stored in an optional `connectors` field. When a component uses the default layout the field is left out, so every Phase 2 drawing is byte-for-byte unchanged and opens as before. This card only sets down the contract and the geometry (where each of the 12 connector spots is). No screen shows or changes layouts yet; later cards (P3-T2, T4, T5, T6) build on it.

## Run it

```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
cd ../engine && cargo test
```
Expected: 1213 UI tests pass (54 new), engine tests pass. `npm run dev` should behave exactly like main.

## Manual checks

1. `cd ui && npx vitest run src/model/connectors` : 54 tests pass. They contain the whole spot table, written out by hand.
2. Open `docs/SCHEMA.md`, section 1.4: the table of the 12 spots. Compare with `docs/PLAN.md` 24.2. Same numbers.
3. Open a Phase 2 example in the app (`schema/examples/v2/valid/ac5-parallel-coils.json`) and Calculate. Nothing differs from main.
4. Look at `schema/examples/v2/connectors/`: `valid` (accepted), `invalid` (six ways to get it wrong), `geometry-invalid` (valid JSON but pipes still start at the old connector spots, so the app refuses it with a message naming the pipe).

## Files worth reading, in order

1. `docs/PLAN.md` 24.1 to 24.4 (the design).
2. `schema/system-description.v2.schema.json`: the new `connectors` definition and its three uses.
3. `ui/src/model/connectors.ts`: the spot table and helpers (`portSpot`, `layoutOf`, `canonicalConnectors`).
4. `ui/src/model/geometry.ts`: `portAnchor` now asks `portSpot`. Every other part of the app follows without edits.
5. `ui/src/model/ops.ts` and `schema.ts`: `makeComponent` keeps `connectors` (otherwise rename, colour, copy and paste would lose it).
6. `docs/SCHEMA.md`: field, canonical form, table, fixture list (6.5).
7. The two new test files.

## Known limits

- The plan says the two spots of a layout are "always 2 cells apart". The table itself puts `left-right` 4 apart (the Phase 2 layout, unchanged). I followed the table.
- The engine does not read `connectors` yet (P3-T2), so it rejects files that have the field. The engine results listed for the new fixtures in SCHEMA.md 6.5 were not run.
- Nothing in the UI lets you pick a layout yet.
- CI on the pull request is the final check (`ci` and `portability (windows)`).
