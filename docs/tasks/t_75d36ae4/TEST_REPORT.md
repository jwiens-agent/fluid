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
