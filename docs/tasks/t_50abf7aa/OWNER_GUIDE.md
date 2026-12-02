# OWNER GUIDE — P2-T6: UI model: history, ops, selection, clipboard

Kanban card: t_50abf7aa

## What changed and why
Four small, pure TypeScript modules that hold the editing *rules* for Phase 2, with no screen yet: undo/redo history, document operations (add, delete, rename, parameters, colour), selection rules (click and box select) and the copy/cut/paste clipboard. The next task (P2-T9) wires them into the editor store. Keeping them pure means every rule is covered by a unit test and nothing here can touch the screen or the stored drawing.

## How to run it
There is nothing to click yet. On the Mac:
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

## Manual checks
1. `npm test` → **33 files, 745 tests passed** (647 existing + 81 developer + 17 tester).
2. `npx vitest run src/model/history` → 12 pass. This includes "250 commits keep the latest 200" and "undo × n then redo × n returns exactly the same JSON".
3. `npx vitest run src/model/clipboard` → 25 pass. Includes paste centring on the target and ids continuing each type's numbering (B2, C3, C4...).
4. `npx vitest run src/model/selection` → 15 pass. Includes the "fully inside" box rule (a long pipe passing through a box is not grabbed).
5. `npx vitest run src/model/ops` → 29 pass. Includes "every result passes the drawing validator and keeps key order".
6. `git diff --stat main...HEAD` (three dots) shows only the nine model/test files (`history`, `ops`, `selection`, `clipboard` and their tests, plus `p2t6.tester.test.ts`) and `docs/tasks/t_50abf7aa/`.

## Files worth reading, in order
1. `ui/src/model/history.ts` — snapshot undo/redo, 200-step limit, coalescing.
2. `ui/src/model/ops.ts` — document operations and the canonical-key-order builders (`makeComponent`, `makeJunction`, `makePipe`).
3. `ui/src/model/selection.ts` — click rules, box select, pruning vanished ids.
4. `ui/src/model/clipboard.ts` — copy, cut, paste.
5. The four `*.test.ts` files next to them.

## Decisions I made where the plan was silent
- Operations that change nothing return the *same* document object, so the store can skip creating an undo step.
- Ids follow the existing rule "1 + highest in use": after cutting C1 while C2 remains, a paste gets C3, not C1.
- Shift+click wins if Ctrl is also held. A zero-area box selects nothing.
- A name longer than 64 characters or a colour that is not `#rrggbb` lowercase is refused (no change), because the saved file would otherwise be invalid.
- Re-writing an object puts its keys in the standard order, even if a hand-edited file had them differently.

## Known limits
- No UI or store wiring yet (P2-T9). Move/route logic is P2-T7, pipe tool is P2-T8.
- History is in memory only; the Inspector's coalescing key is supplied by the caller.
- Not tested in a browser: nothing here renders.

## Round 1 fix: documents that cannot be reopened (ruling R-VALID)
The review found that some edits at the extremes produced a drawing the loader would reject after autosave (a junction past ±1,000,000, a boiler at 251 °F, a coil with `dt_f` 0, a non-finite load, a paste that lands out of range). Now every document-producing function ends with a check that the result passes `parseDrawing` (after a JSON round trip). If not, the edit is **refused, never repaired**:
- `addObject` and `pasteComponents` return `null` (a paste is refused as a whole, nothing clamped, no ids consumed).
- `updateParameters`, `rename`, `setColor`, `deleteObjects` return the same document they were given, so the store records no history entry.
- `rename` now counts code points (64 emoji are fine), matching the schema.

Manual check: `npx vitest run src/model/ops src/model/clipboard` → 54 pass, including the boundary tests (control accepted, one step further refused) and the op-sequence test that checks `parseDrawing` after every op.
