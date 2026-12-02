# TEST_HANDOFF — P2-T6: UI model: history, ops, selection, clipboard

Card t_50abf7aa. Branch `wt/t_50abf7aa` (also named `feat/p2-t6-history-ops` in the card). Pure TypeScript model code only; no UI, no store, no new dependencies.

Files: `ui/src/model/{history,ops,selection,clipboard}.ts` and their `*.test.ts`. Nothing else in `ui/src` changed.

## Setup
```
cd ui
npm ci
```

## Full suite (run on the exact head)
```
cd ui
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean; **33 test files, 745 tests pass** (647 before this task + 81 developer tests + 17 tester tests in `p2t6.tester.test.ts`; developer: history 12, ops 29, selection 15, clipboard 25); build succeeds.

Run only the new tests: `npx vitest run src/model/history src/model/ops src/model/selection src/model/clipboard` → 81 pass.

CI to confirm on the head: `ci` and `portability (windows)` green. `portability (macos)` is ignored (owner decision).

## API (for writing independent tests)
- `history.ts`: `emptyHistory()`, `commit(h, prev, next, key?)`, `undo(h, current)` / `redo(h, current)` → `{history, doc} | null`, `endCoalesce(h)`, `canUndo`, `canRedo`, `HISTORY_LIMIT = 200`.
- `ops.ts`: `addObject(doc, type|'junction', at)` → `{doc, id}`; `deleteObjects(doc, ids)`; `updateParameters(doc, id, patch)`; `rename(doc, id, name)`; `setColor(doc, ids, color|null)`. All return the SAME doc reference when nothing changes.
- `selection.ts`: `clickSelection(sel, hitId|null, mods)`, `addToSelection`, `removeFromSelection`, `pruneSelection(sel, doc)`, `boxSelect(doc, sel, from, to, additive)`, `objectsInBox`, `boxRect`.
- `clipboard.ts`: `copyComponents(doc, sel)` → `Component[]|null`; `cutComponents(doc, sel)` → `{clipboard, doc}|null`; `pasteComponents(doc, clip, at)` → `{doc, ids}|null`.

## Test cases

### AC1 History (`history.test.ts`)
1. 250 `commit(h, docN(i), docN(i+1))` calls → `past.length === 200`, `past[0]` is the doc from commit #51 (`docN(50)`), last is `docN(249)`. Expected exactly so.
2. 30 commits, then 30 undos, then 30 redos: after each step `JSON.stringify(doc)` equals the snapshot taken at that point. Expected: identical strings.
3. Commit after an undo → `future` is `[]`, `canRedo` false.
4. Coalescing: three commits with key `C1.load` → `past` has ONE entry (the doc before the first); undo returns that doc. A different key, `endCoalesce`, an un-keyed commit, and undo/redo each end coalescing (the next same-key commit pushes a new step).
5. `commit` with `next === prev` returns the same history object.
6. Inputs are never mutated (JSON snapshot before/after).

### AC2 Clipboard (`clipboard.test.ts`)
1. Copy `['P1','C2','J1','B1']` → clipboard ids `['B1','C2']` (document order; junction and pipe ignored). Copy with only junctions/pipes selected → `null`.
2. Copies are deep: mutating the doc afterwards does not change the clipboard; pasted copies do not alias the clipboard.
3. Paste of B1, C1, C2 (x 10..20, y 5..11, centre (15,8)) at (40,−7): positions (35,−10), (45,−10), (45,−4); new ids `B2, C3, C4`; name/colour/parameters copied; `name` key absent where the original had none; no pipes added.
4. Id rule is "1 + highest in use" (never reuses): with `C9` present, paste of a coil gives `C10`.
5. Half-cell centre uses `Math.round`.
6. Repeated paste: `B2, B3, B4`.
7. Cut `['B1','J1']` removes B1 and its pipe P1 only; the selected junction J1 stays; returns clipboard `[B1]`. Cut with no component selected → `null`.

### AC3 Box select (`selection.test.ts`)
Fixture: B1 box x 8..12,y 4..6; J1 (14,5); P1 (12,5)-(14,5); P3 bends to (16,12).
1. Whole-drawing box → all six ids in document order (components, junctions, pipes).
2. B1 only when the box covers its whole box (edges inclusive); a box short by 0.1 on any side selects nothing.
3. Junction: inside or on the edge selects; outside by 0.5 does not.
4. Pipe selected only if every route point is inside; a pipe passing through is not selected.
5. Additive keeps existing ids (no duplicates); replace mode replaces; empty box: replace → `[]`, additive → unchanged; zero-width/height box selects nothing.
6. Clicks: plain → only it; Ctrl or Cmd → add; Shift → remove (wins over Ctrl); empty canvas → clear.
7. `pruneSelection` drops vanished ids and keeps order.

### AC4 setColor (`ops.test.ts`)
1. All ids of `single-loop` → every component and pipe gets the colour, junctions untouched (same array identity, no `color` key).
2. `null` removes the key (JSON identical to the original afterwards).
3. No-op (same reference) for: same colour, junction only, unknown id, invalid colour (`red`, `#ABCDEF`).

### AC5 parseDrawing and key order (`ops.test.ts`, `clipboard.test.ts`)
Every op result is passed through `parseDrawing`, and the parsed doc must serialise to the identical JSON string. Key order: component `id,type,name,color,position,parameters`; junction `id,name,position`; pipe `id,name,color,a,b,route`. Chain test runs add/rename/setColor/updateParameters/delete over five v2 fixtures.

### Other ops
- `addObject`: ids `B1,B2,CH1,C1,J1,J2,C2` in sequence; defaults from `defaultParameters`; never uses `-0`.
- `deleteObjects`: component delete cascades to its pipes; junction delete cascades; pipe delete leaves objects; unknown ids → same doc.
- `rename`: empty string removes `name`; > 64 chars is refused (same doc); exactly 64 is accepted.
- `updateParameters`: only given keys, key order kept, foreign keys (e.g. `dt_f` on a boiler) ignored.

## Edge cases to try on your own
- Undo/redo with 0 entries returns `null`.
- Coalesce key equal but history `past` already trimmed at 200.
- Paste with negative coordinates and a clipboard of one component (centre = its own position).
- `setColor` on a pipe id and a junction id together.
- Deliberate decisions (not in the plan text; flag if you disagree): Shift beats Ctrl on a click; zero-area box selects nothing; over-long names and invalid colours are refused as no-ops; cut/copy return `null` (not empty arrays) when no component is selected.

## Round 1 fix: R-VALID boundary tests (new)
Expected: refused ops return `null` (`addObject`, `pasteComponents`) or the identical input `doc` reference (`updateParameters`, `rename`, `setColor`, `deleteObjects`); controls pass `parseDrawing`.
1. Paste of components at x=0/20 (and y=0/20): target ±999,990 accepted; ±999,995 refused (null), on x and y. A refused paste consumes no ids (next accepted paste gets C3, C4). (`clipboard.test.ts`, 9 tests)
2. `addObject` junction and coil at ±1,000,000 on x and y accepted; ±1,000,001 refused (null).
3. `updateParameters`: `supply_temp_f` 32/250 accepted, 31.99/251 refused; `dt_f` 0.01 accepted, 0/−1 refused; `load_btu_hr` 0, ±Infinity, NaN, `'5000'` refused (same doc).
4. `rename` with 64 astral characters accepted, 65 refused.
5. Op sequence over three fixtures, including boundary attempts: `parseDrawing` ok and canonical JSON after every op.
Full suite expected: **33 files, 745 tests pass**. Also re-run the reviewer's three reproductions; all must now be refused.
