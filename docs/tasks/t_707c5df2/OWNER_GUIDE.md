# V2.1-T8: UI contract v3, migration and storage

**Needs your approval before merge.** It changes how saved drawings and the
browser autosave are stored and converted.

## What changed and why

The Airside work (rooms, ducts, Air side coils) needs a bigger drawing format,
"version 3". This card moves the app to it and nothing else: **there is no
Airside screen yet and the Water view works exactly as before.** Version 3 adds
three empty lists (rooms, duct junctions, ducts), and every coil gets a "coil
type" (today's coils are *Direct load*) and a second position used by the future
Airside view. Everything you drew keeps its ids, names, colours, connector
layout, positions and pipe routes.

## What happens to an existing drawing when it is opened (migration)

- **Autosave from the previous build (`fluid.drawing.v2`) or the first release
  (`fluid.drawing.v1`).** On start the app reads the newest key that exists
  (v3, then v2, then v1) and converts the drawing in memory. You see the same
  drawing and Calculate gives the same numbers. Nothing is written yet and there
  is no prompt.
- **The old entry is never changed or deleted.** The first time you edit the
  drawing, the autosave writes the converted drawing under a new key,
  `fluid.drawing.v3`. The v2 entry keeps its old value byte for byte.
- **A file you open** (Open file…): version 1, 2 or 3 files are all accepted. v1
  and v2 files are converted the same way. The usual "Replace the current
  drawing?" question appears only for a file that will actually open.
- **Conversion rule (v2 to v3):** each coil gets `coil_type: "direct_load"` and
  `airside: { position: <its water position> }`; `rooms`, `duct_nodes` and `ducts`
  are added as empty lists; nothing else changes.

## What is saved now (v3)

- Autosave: `fluid.drawing.v3`, version 3 JSON. Only this key is ever written.
- Save to file: `fluid-drawing.json` with `"version": 3`, each coil with
  `parameters.coil_type` and an `airside` block, plus the three new lists.
- The optional `max_water_gpm` of an Air side coil is never written unless it was
  set (a coil that never set it keeps following its nominal flow).
- A bad file is refused with the same on-screen notice as before. An unknown
  version (for example 4) is refused: "Unsupported drawing version 4. Expected 1,
  2 or 3."

## Can older builds open new files?

- **No.** An older build (and the `release/v1` branch) refuses a version 3 file
  with its "unsupported version" notice. That is the one-way part of this card.
- **Yes for the old data**: the older builds keep reading their own autosave key
  (`fluid.drawing.v2` or `v1`), which this build never touches. So you can run
  the old build against the same browser and it still shows your old drawing (as
  it was before you edited with the new build).
- Files saved by the old build still open in the new one.

## Run it on the Mac and check it step by step

Setup: `cd ui && npm ci && npm run dev` (engine as usual: `cargo run -p fluid-api`).

1. **Migrate an autosave.** In a browser profile that has a drawing from the
   previous build, open the new build. Expect the same drawing. Click Calculate:
   same numbers as before.
2. **See the keys.** DevTools, Application, Local Storage: `fluid.drawing.v2` is
   still there and unchanged. `fluid.drawing.v3` is **not** there yet.
3. **Edit anything** (nudge a component), wait a second. Now `fluid.drawing.v3`
   appears (open it: `"version": 3`) and `fluid.drawing.v2` is still the old text.
4. **Reload.** The drawing comes back from v3. Delete only the v3 key and reload:
   the v2 drawing returns (that is the fallback).
5. **Save to file.** Open `fluid-drawing.json`: `"version": 3`; coils show
   `coil_type` and `airside`; `rooms`, `duct_nodes`, `ducts` are `[]`.
6. **Open files.** Open a v1 file (`schema/examples/valid/ac5-parallel-coils.json`)
   and a v2 file (`schema/examples/v2/valid/ac5-parallel-coils.json`): both open
   and look identical; Save gives the same text for both.
7. **Refusals.** Open `schema/examples/v3/invalid/room-load-zero.json`: a notice
   "… was not opened: …" and your drawing is untouched.
8. **Old build.** Open the saved v3 file in the previous build: it refuses it
   (unsupported version).

## Files worth reading, in order

1. `ui/src/model/schema.ts`: the v3 types, `SCHEMA_VERSION = 3`, the 29+3 issue codes.
2. `ui/src/model/schemaV2.ts`: the v2 types, kept only for migration.
3. `ui/src/model/migrate.ts`: `migrateV2` (the 59.5 rule) and `migrateToV3`.
4. `ui/src/model/checkDrawing.ts`: opens versions 1/2/3, always returns v3; checks ids across all six lists, and the route rules for pipes and ducts.
5. `ui/src/storage/persistence.ts`: key `fluid.drawing.v3`, read order v3, v2, v1, write v3 only.
6. `ui/src/storage/fileio.ts`: Save writes v3 (comment only; the doc is already v3).
7. `ui/src/model/ops.ts`, `ids.ts`, `defaults.ts`: new coils are Direct load with `airside`; ids R, DJ, D; room defaults.
8. `ui/src/units/units.ts`: `airFlow`, `ua`, `ratio`.
9. `ui/src/inspector/Inspector.tsx`, `SameTypeView.tsx`: Direct-load fields only for Direct load coils.
10. New tests: `model/migrate.v3.test.ts`, `storage/persistence.v3.test.tsx`, `units/units.air.test.ts`, `model/ids.v3.test.ts`, `model/ops.v3.test.ts`.

## Known limits and things to know

- **Existing tests were edited, which the plan said should not be needed.** The plan said only the 59.6 lines change. In fact every test that builds a drawing by hand (about 35 files) is a v2 document and could not stay valid: coils need `coil_type` and `airside`, and `parseDrawing` now always returns v3. I changed fixtures (not assertions) in those files and wrote the changes up in TEST_HANDOFF.md.
- **Two shared fixtures cannot be opened by the UI as written.** `schema/examples/v3/valid/rc-s.json` and `rc-s-max-water.json` (and four engine-invalid files) have a duct (`D7`) whose route is one diagonal segment. The plan gives ducts the same "horizontal or vertical" rule as pipes, so the UI refuses them. The engine does not care. I did not touch `schema/**` (not my card); it needs a one-line fix in those fixtures by the card that owns them. The tests prove the files open once that route is bent.
- Results for rooms and ducts are typed but not displayed (that is a later card); `CalculationResult.results` keeps the Water view types until then.
- Not tested: a real browser run (the tester does that), Safari/Firefox private-mode storage failures (unchanged behaviour: autosave is best effort).
