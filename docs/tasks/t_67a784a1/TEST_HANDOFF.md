# TEST_HANDOFF: Inspector fields save on Enter or blur (t_67a784a1)

Branch `fix/inspector-commit-on-enter-blur` (the card worktree also has `wt/t_67a784a1`; push with `git push origin HEAD:fix/inspector-commit-on-enter-blur`).
Ignore `portability (macos)`. The final head needs green `ci` and `portability (windows)`.

## Setup (exact commands)

```
cd ui
npm ci
```

Full suite and checks (all in `ui/`):

```
npm run lint
npm run typecheck
npm test          # expected: 92 files, 1858 tests passed
npm run build
```

Only the new file: `npx vitest run src/inspector/commitOnEnterBlur.test.tsx` (expected 35 tests passed).

Start the app for the browser checks (two terminals, from the repo root):

```
cargo run -p fluid-api          # engine API on http://127.0.0.1:8080
cd ui && npm run dev            # UI on http://localhost:5173
```

Open the UI, then File > Open `schema/examples/v2/valid/ac5-parallel-coils.json`. Units (IP / SI) are switched in the Preferences dialog (gear).

## Rule being tested

A typed Inspector field (supply temperature, load, design dT, name; single view and same-type multi-edit) changes only its draft while typing. It is stored on **Enter** or **blur** (focus leaves the field for any reason). The store (`doc`) and undo history do not change until then.

## Browser test cases (real Chromium, key-by-key typing, never `fill()`; repeat each in IP and SI)

B1 supply temperature is 180 F = 82.2222 °C. Limits: 32 to 250 F, 0 to 121.1 °C. Use a value that is valid in the unit active (e.g. 150 F / 65 °C), and an out-of-range one (300 F / 130 °C).

| # | Do | Expected |
|---|----|----------|
| 1 | Select B1. Select all in Supply temperature, type `130` key by key (SI) | Nothing is stored while typing: JSON tab/file text and the Undo button unchanged. |
| 2 | Click the canvas background (SI, still `130`) | Field keeps `130`, message `Must be between 0 and 121.1 °C.` shows, B1 keeps 180 F (82.2222 °C after reopening), Calculate is greyed, no undo step added. IP: use `300`, message `Must be between 32 and 250 F.` |
| 3 | Type a value, backspace `80` to `8`, press Esc | Field shows the stored value again, message gone, Calculate enabled, canvas selection NOT cleared by that Esc. Nothing stored. |
| 4 | Type a valid value (65 °C / 150 F) and press Enter | Stored, field keeps focus, exactly one Ctrl/Cmd+Z restores the old value. |
| 5 | Type a valid value, click the empty canvas | Stored (one undo step). |
| 6 | Type a valid value in B1, click another component (C1) | Value is stored on B1; C1 unchanged; one undo step. |
| 7 | Type a valid value in B1 and click Calculate (do not blur first) | Value is committed first; the request and results use the new value. |
| 8 | Type the stored value (180 / 82.2222) and press Enter or blur | No undo step added. |
| 9 | Select C1 and C2 (shift-click). Type a Design dT, click away | Both coils get the value; ONE Ctrl/Cmd+Z restores both. Typing alone changed neither. The mixed Load field stays empty (`mixed`) when untouched. |
| 10 | Mode dropdown, colour, connectors | Still apply immediately (one undo step each). |
| 11 | Name field: type a name, blur | Stored as one undo step. Esc reverts the draft. |
| 12 | Focus a field in SI and tab away without typing | No undo step, drawing unchanged. |

## Unit tests added: `ui/src/inspector/commitOnEnterBlur.test.tsx` (35 tests)

Covers: `130` typed key by key and `80` backspaced (nothing stored mid-way); Enter; blur by canvas, toolbar, Tab; selecting another object (blur path, and the no-blur path via store select) commits to the original object; Esc revert (also SI text, mixed field, and that the Esc keydown never reaches `window`); invalid draft on Enter/blur keeps message and disables Calculate; Calculate with a pending valid draft sends the new value; one undo step per commit; no history entry for an unchanged value, for typing away and back, and for focus/leave in SI; SI input (°C, kW); multi-edit (two coils, mixed field, invalid, Esc, selection change); name field; dropdowns still immediate.

## Existing tests edited (only where per-keystroke storing was asserted)

Each edit adds a blur (`user.tab()` or `fireEvent.blur`) before the assertion on the stored value. Nothing else changed.

- `Inspector.test.tsx`: "shows id and name ... commits name edits" (also asserts name not stored before blur); "a name typed letter by letter is one undo step"; "never stores a name longer than 64 characters" (blur after each paste/change); "commits a valid value and clears the invalid entry once fixed" (blur before the stored assertion); "validates supply temperature range on a boiler"; "typing a new load is one undo step..."; "blur ends the edit session: the next edit is a new undo step". Reason: each asserted the value was stored while typing.
- `multiEdit.test.tsx`: "one edit sets all...", "coalesces keystrokes in one field into one undo step; blur ends the session", "typing into a mixed field commits to all...", "undo re-syncs the drafts", "boilers: supply temperature commits to both", "refuses an invalid value ... until fixed". Reason: same.
- `units.test.tsx`: "shows 180 F as 82.2222 ... stores 176 for 80", "coil: 3 kW stores ... 10 K stores 18", "one typing session is one undo step", "two coils: shared value shown in SI ...", "the Inspector shows the SI message, does not commit and disables Calculate", "after an SI edit the request holds the IP number". Reason: same.
- `units.tester.test.tsx`: "B1: label, 82.2222, typing 80 saves 176", "C1: 3 kW and 10 K ...", "C1 + C2: both coils get the same IP values ...", "boundaries 0 / 121.1 accepted ...", "IP and SI send byte-identical bodies, also after a typed SI edit". Reason: same.

All other tests pass unedited (`colours`, `connectors`, `inspector.tester`, `tester.integration`, prefs dialog, canvas, ...).

## Design notes for the tester

- A field with a pending valid change that unmounts without a blur event (the selection changes some other way) commits to the object it was created for. After undo/redo/load a pending draft is dropped, never re-applied.
- The invalid message appears as soon as the draft is invalid (as before) and stays after blur; only the storing changed.
- An untouched field never commits, so focusing and leaving an SI field cannot rewrite the stored value by rounding.
