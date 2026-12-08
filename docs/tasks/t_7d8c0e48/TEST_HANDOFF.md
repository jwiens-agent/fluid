# Test handoff: V2.1-T9 Water and Airside views (card t_7d8c0e48)

Branch `feat/v2-1-t9-views` (from origin/main d860c57). All changes are under `ui/`. Engine, API and schema are untouched.

## Setup

```
cd ui
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Full suite: `npm test` → **102 test files, 2086 tests, all pass** (before this task: 99 files, 2018 tests; the 68 new tests are in the three new files below). No existing test file is edited: `git diff origin/main...HEAD --stat -- '*.test.*'` lists only new files (`A`).

For the real-browser walk: start the API as in the README, then `cd ui && npm run dev`, and open the URL it prints.

## New test files

| File | Tests | Covers |
|---|---|---|
| `ui/src/model/views.test.ts` | 20 | AC1 (lens) |
| `ui/src/store.views.test.tsx` | 32 | AC2, AC3, AC4, AC5 (clipboard) |
| `ui/src/canvas/viewSwitch.test.tsx` | 16 | AC2 (switch), AC3 (palette, placing), AC5 (Issues) |

## Test cases

### AC1 Lens (unit, `views.test.ts`)
1. `applyViewDoc(doc, v, viewDoc(doc, v))` is `toBe(doc)` and deep-equal for both views and 20 seeded documents (seeds 1–20). Expected: pass.
2. Water `viewDoc(doc,'water').components/nodes/pipes` are `toBe` the doc's arrays. (The Water view doc is the document object itself; existing tests require `selectShownDoc(...)` to be `st().doc`.)
3. Move a coil in the Airside view: only `airside.position` changes; `position`, `connectors`, `parameters` equal. Layout change in the Airside view writes `airside.connectors`.
4. Rename in either view changes `name` only.
5. Delete a coil in either view: coil, its pipes and its ducts are gone; rooms stay; result is a valid drawing.
6. A coil that appears only in an edited Airside doc is ignored (returns the same doc). A coil added in the Water view gets `airside: { position }`.

### AC2 Views (`store.views.test.tsx`, `viewSwitch.test.tsx`)
1. `setView` changes neither `doc`, `revision` nor `history.past.length`.
2. Selection and segments are kept per view (stash); a stashed id deleted meanwhile is pruned on return.
3. Pan/zoom are kept per view in `viewports`.
4. `setView` sets the tool to select, clears a pipe draft and the gesture, and cancels a pending placement.
5. Place a room in the Airside view, switch to Water, one `undo()` removes it; `redo()` brings it back.
6. `ViewSwitch`: buttons "Water" and "Airside" with `aria-pressed`; in the toolbar before "Calculate"; no keyboard shortcut.

### AC3 Editing in the Airside view
1. Room is `R1`, duct junction `DJ1` (stored in `duct_nodes`), each one undo step.
2. Duct from coil `out` (Airside position) to the room's `in`: `D1` in `ducts`, `pipes` untouched; one undo step. Bent route kept.
3. Click on a duct's interior while drawing: `DJ1` plus a split gives `D1`, `D2`, `D3`; one undo step.
4. Select room + coil + duct segment, `moveSelection`: one undo step; coil's `airside.position` moves, `position` does not.
5. Rename, colour, parameters, delete (room removes its ducts), drag segment: one undo step each.
6. Palette Airside: "Room", "Duct junction", "Duct". Water: "Boiler", "Chiller", "Coil", "Junction", "Pipe".

### AC4 Ids
Document with a room `J1`: placing a Water junction gives `J2`. Also: room id skips a water `R5`; duct junction id skips a water `DJ1`.

### AC5 Clipboard and Issues
1. Airside copy of room + coil: clipboard holds the room only; paste in Airside gives `R2`, no coil.
2. Paste in the other view is refused, doc and history unchanged, notice exactly `Copied objects can only be pasted in the view they came from.` (both directions).
3. Cut in the Airside view cuts rooms only.
4. Issues panel: an error on room `R1` clicked in the Water view switches to Airside and selects `R1`; an error on boiler `B1` clicked in Airside switches to Water; an error on a coil keeps the current view.
5. `deleteCount` counts a coil's pipe and duct in both views (coil + pipe + duct = 3).

### AC6 No regressions
`npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass in `ui/`. Existing tests are unedited. `ci` and `portability (windows)` must be green on the final head (`portability (macos)` is ignored by owner decision). The new tests are fast; no special timeouts were needed.

### AC7 Real browser (tester)
Follow `OWNER_GUIDE.md` step by step. Also: with an Air side coil set in the JSON file (T11 not merged), place two rooms, join them with ducts and a duct junction to the coil, move a duct segment, split at a junction; switch views back and forth and check zoom/pan are kept; delete the coil in the Airside view, see it and its pipes gone in the Water view, then undo. Screenshots of both views under `docs/tasks/t_7d8c0e48/`.

## Edge cases to try
- Switch view while the Pipe tool has a half-drawn pipe: the draft vanishes; no pipe is created.
- Switch view during placement (ghost visible): ghost goes away, nothing placed.
- Zoom and pan each view differently, switch back and forth: each view returns where you left it. (Not testable in jsdom; real browser only.)
- Ctrl+Z / Ctrl+Y across views.
- Open a v2 file (no rooms): Airside view shows the coils only, all with default positions at their water position.
- Hand-written file whose room is `J1`: placing a Water junction gives `J2`.

## Notes for the tester
- Rooms render with the generic component node and ducts with the pipe style. T10 restyles them. Direct-load coils are not dimmed yet (T10), and the Inspector shows no fields for a room (T11).
- Plan gap, deliberate: the PLAN 62.1 list for T9 does not name `model/routing.ts`, `model/pipeTool.ts`, `model/layout.ts`, `model/selection.ts` or `canvas/pipe/DraftLayer.tsx` and `canvas/select/selectGestures.ts`. Each got a small edit (R-VALID gate and id allocation now go through the new `model/lens.ts`; type widening; the view doc read). The Airside view doc is not a document `parseDrawing` accepts, so these gates could not stay as they were.
