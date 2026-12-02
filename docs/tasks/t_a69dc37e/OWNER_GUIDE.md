# T10 owner guide: inspector and JSON view

## What changed
The right-hand side panel now works. **Inspector** shows the selected object's id, an editable name, and its inputs (boiler/chiller supply temperature; coil load, dT and heating/cooling mode) with a Delete button. Bad numbers (empty, text, load/dT ≤ 0, supply temperature outside 32–250 F) show a red message, are not saved, and are remembered so Calculate (T12) can be disabled; fixing them saves immediately. With nothing selected it shows a hint. **JSON** tab shows the live system description (exactly what the engine will receive) with a Copy button. No calculation logic was added.

## Run it
```
cd ui && npm ci && npm run dev
```
Open the printed URL. Because the canvas (T9) is a separate task, you can't add components from the UI until T9 is merged. T9 is now merged into this branch, so you can add components from the palette. `npm test` is the check (252 tests, 18 files).

## Manual checks (once T9 is merged)
1. Add a coil, click it: Inspector shows id `coil-1`, Load 10000, dT 20, mode heating.
2. Type `0` in Load: red "Must be greater than 0.", value not saved. Type `15000`: message disappears.
3. JSON tab: shows load 15000, and changes as you edit/move/connect. Copy puts it on the clipboard.
4. Boiler supply `300`: error "Must be between 32 and 250 F."
5. Click empty canvas: hint appears.

## Files to read, in order
1. `ui/src/inspector/validation.ts`: the rules.
2. `ui/src/inspector/Inspector.tsx`: draft-string fields, store wiring.
3. `ui/src/json/JsonView.tsx`: `serialize()` pretty-print and Copy.
4. `ui/src/inspector/*.test.ts(x)`, `ui/src/json/JsonView.test.tsx`: tests.
5. `ui/src/App.test.tsx`: placeholder assertions updated.

## Round 1 fix
The Name field now stops at 64 characters (`NAME_MAX_LENGTH` in `inspector/validation.ts`, `maxLength` on the input, plus a code-point clamp before `rename()`), so a saved drawing always passes the v1 schema.

## Known limits
- Not checked in a real browser (needs T9 canvas). Inspector results/issues sections arrive in T12.
- Copy relies on the browser clipboard API (works on localhost).
