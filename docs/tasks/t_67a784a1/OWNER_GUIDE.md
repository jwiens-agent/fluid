# Inspector fields save on Enter or blur (t_67a784a1)

Kanban card: t_67a784a1

## What changed and why

You decided: "Save fields only after hitting enter or clicking off the field." Before, every key you typed in an Inspector field was saved if the partial number was valid, so typing `130` stored 1 and 13, and backspacing `80` stored 8. Each field now keeps a draft. The drawing and undo history change only when you press **Enter** or leave the field (click the canvas, another field, a tab, the toolbar, **Calculate**). Then exactly one value is stored and one undo step is added. Applies to name, supply temperature, load and dT, in the single view and when several coils (or boilers) are selected together.

- An out-of-range value is never stored. Its message stays under the field and **Calculate** stays greyed until you fix it.
- **Esc** in a field puts the stored value back and clears the message (the canvas does not also react to that Esc).
- If you click another object while a valid draft is pending, it is saved to the object you were editing, not the new one.
- **Calculate** with a pending valid draft saves it first, so the calculation uses it.
- Dropdowns, colours, connectors and the Preferences dialog work as before.

## Run it on the Mac

Two terminals, from the repo root:

```
cargo run -p fluid-api       # engine API, http://127.0.0.1:8080
cd ui && npm install && npm run dev   # UI, http://localhost:5173
```

Open http://localhost:5173, File > Open `schema/examples/v2/valid/ac5-parallel-coils.json`.

## Manual checks

1. Click boiler B1. In Supply temperature, select all and type `300` (IP). Expected: red message `Must be between 32 and 250 F.` appears; nothing else changes. Click the canvas: the message and `300` stay, Calculate is greyed, Undo is not enabled by it.
2. Press Esc in that field: it shows `180` again, message gone, Calculate on.
3. Type `150`, press Enter: B1 is 150, the field keeps focus. Press Cmd+Z once (click the canvas first): back to 180.
4. Type `150`, click the empty canvas: saved, one undo step.
5. Type `150` in B1, then click coil C1: B1 got 150, C1 untouched.
6. Type `150` in B1 and click Calculate straight away: the result is for 150.
7. Type `180` (the stored value) and press Enter: no undo step added.
8. Preferences > SI. Type `130` in B1 Supply temperature, click away: message `Must be between 0 and 121.1 °C.`, old value kept. Type `80`, Enter: stored as 176 F (see JSON tab).
9. Shift-click two coils, change Design dT, click away: both change; one Cmd+Z restores both.

## Files worth reading, in order

1. `ui/src/inspector/useDraftField.ts` (new): the one rule: draft, Enter, blur, Esc, commit on unmount, invalid handling.
2. `ui/src/inspector/Inspector.tsx`: `NumberField` and the new `NameField` use the hook; no more commit-per-keystroke.
3. `ui/src/inspector/SameTypeView.tsx`: multi-edit field uses the same hook.
4. `ui/src/inspector/commitOnEnterBlur.test.tsx` (new): 35 tests of the behaviour, typed key by key.
5. Small edits to existing inspector tests (list with reasons in `TEST_HANDOFF.md`): a blur added where a test expected storing mid-typing.

## Known limits

- Not tested in a real browser by me; unit tests run in jsdom. The tester does the Chromium pass.
- The error message still appears as you type (existing behaviour); only storing is deferred.
- Ctrl/Cmd+Z while the cursor is in a field does the browser's text undo, as before; click the canvas first for drawing undo.
- A pending draft is dropped (not applied) if you undo/redo/load a file while editing.
- The Preferences dialog and mixed-type multi-selection (colour only) have no typed fields and are unchanged.
