# T13 test report (tester)

Card `t_75d36ae4`, PR #111, developer head tested: `8a37c8197b47add64e7f56827287c34f14eb3c15`.

## Result: all local checks pass

New tests: `ui/src/clipboard.tester.test.tsx` (20 tests). They drive the real Canvas with
Ctrl+C / X / V / Z / Y over the real store.

| Handoff case | Result | Criterion |
|---|---|---|
| 1 Water group paste (new ids, inner lines, open outer end, pointer, selected, one step) | pass | 1 |
| 2 Airside group paste | pass | 1 |
| 3 Cut then paste, both views | pass | 2 |
| 4 Water to Airside: coil only, count notice | pass | 3 |
| 5 Airside to Water: coil only, count notice | pass | 3 |
| 6 Boiler alone to Airside: singular notice, no change, no step, selection kept | pass | 3 |
| 7 Direct load coil to Airside: skipped and counted | pass | 3 |
| 8 Pasted coil waits in the other view's Coils list and is not on that canvas | pass | 4 |
| 9 Pasted open end on a lone connector connects, both views | pass | 5 |
| Edge: pasted end on a shared point stays open | pass | 5 |
| Edge: cut and paste of a group holding a shared point | pass | 2, 5 |
| Edge: line selected by one segment is copied and cut whole | pass | 1, 2 |
| Edge: junction alone is cut; empty selection changes nothing | pass | 2 |
| Invariant: 600 random copy, cut, paste, view switch, undo, redo steps; no unplaced coil has a pipe or duct | pass | T4 decision |
| PM note (T10): Water coil to chiller leaves no duct end naming the new id | pass | not T13 |

The handoff's other edge rows (paste on top of the original, only one shared object copied,
unselected line not copied, paste outside the drawing area) are covered by the developer's
`clipboard.pipes.test.ts`, which passes.

No acceptance criterion is uncovered.

## The 12 edited tests (PM conditions)

The diff from `3471c78` edits only the 12 listed tests (plus the removed import), each has an
L87 comment, and the PR body lists them. The edits keep the earlier checks and assert the
exact notice text. "Cutting in the Airside view" asserts that C1 is gone, that no end names it
(its fixture has a duct on C1), one step and exact undo. The segments test keeps a check that
unselected pipes elsewhere survive.

## Commands (from `ui/`)

| Command | Result |
|---|---|
| `npm ci` | ok |
| `npm test --silent` | 3186 passed, 171 files (developer's 3166 plus 20) |
| `npm test --silent -- src/model/clipboard src/store` | 216 passed, 10 files |
| `npm run typecheck`, `npm run lint`, `npm run build` | exit 0 |
| `node browser-check.mjs` (headless Chromium, API on 18213, UI on 15213) | 12 of 12 ok |

The developer's browser script was rerun as written, with other ports and a separate output
folder. Servers were stopped afterwards.

## Handoff notes

- The handoff was clear and could be followed.
- Not tested: Safari, Firefox, desktop Chrome, Cmd keys on a Mac.

CI runs on the push of this report; its results are in the card's completion summary.

## Review round 1 (card `t_e5227b93`): tab coils

Developer head tested: `315001606de172f0d661a41dabac5dc4c21a0bd4`.

### Result: all local checks pass

New tests: `ui/src/coils/coilsTabClipboard.tester.test.tsx` (15 tests). They use the real App,
tab rows, canvas pointer events and keys.

| Handoff case / check | Result | Covered by |
|---|---|---|
| 10 tab coil copy and paste at the pointer, both views | pass | developer UI test; tester: double paste, pointer off canvas, deleted original |
| 11 two tab coils, 3 apart | pass | `clipboard.views.test.ts` |
| 12 canvas group plus tab coils; group does not shift | pass | `clipboard.views.test.ts`; tester by mouse, both views |
| 13 Ctrl+X on a tab coil equals Delete | pass | developer UI test |
| 14 tab coil plus canvas object, cut | pass | developer UI test; tester by mouse (row click, then Ctrl+click), both views |
| 15, 16 Direct load tab coil | pass | `clipboard.views.test.ts`; tester through the tab row |
| 17 Air side coil, either tab to either view | pass | `clipboard.views.test.ts` |
| Edge: coil below the drawing limit refuses the whole paste | pass | tester |
| Edge: copy or cut with nothing selected keeps the clipboard | pass | tester |
| Random steps with tab coils and counters | pass | `clipboard.tester.test.tsx` |
| Cases 1 to 9 (round 0) | pass | full suite |

Canvas-only selections against `e9534a7` (throwaway probe, not committed): the old and new
`clipboard.ts` were run side by side on random selections in both views. 3412 copies, their
pastes and 1681 cuts gave identical results.

Every criterion (1 to 5) and architect changes 1 to 7 have a test or a check above.
Change 8: application code changed only in `clipboard.ts` and `store.ts`; nothing under
`engine/`, `api/` or `schema/`. Of the tests that existed before this PR, this round edited
only the two approved L87 ones.

### Commands (from `ui/`)

| Command | Result |
|---|---|
| `npm test --silent` | 3227 passed, 173 files (developer's 3212 plus 15) |
| `npm test --silent -- src/model/clipboard src/store src/coils/coilsTabClipboard` | 257 passed, 12 files |
| `npm run typecheck`, `npm run lint`, `npm run build` | exit 0 |
| `node browser-check.mjs` (headless Chromium, API on 18213, UI on 15213) | 19 of 19 ok |

### Handoff notes

- The handoff could be followed. `npm ci` was not repeated; the worktree's `node_modules` was used.
- Not tested: Safari, Firefox, desktop Chrome by hand, Cmd keys on a Mac.

CI runs on the push of this report; its results are in the card's completion summary.
