# T13 tester handoff

Card: `t_75d36ae4` · branch: `feat/v2-1-1-t13` · base: `3471c78`

Copy, cut and paste take every selected object: components, rooms, junctions, duct
junctions, and whole pipes and ducts (PLAN 70.5.3, SPEC R29, R30.1, R25).

## Setup

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_75d36ae4
git branch --show-current
# Must print feat/v2-1-1-t13
mkdir -p "$HOME/scratch/t_75d36ae4/tmp"
export TMPDIR="$HOME/scratch/t_75d36ae4/tmp"
cd ui
npm ci
```

## Full suite (from `ui/`)

```bash
npm test --silent
npm run typecheck
npm run lint
npm run build
```

Expected: **3212 passed, 172 files, 0 failed**; the other three exit 0.

T13 and store tests only: `npm test --silent -- src/model/clipboard src/store src/coils/coilsTabClipboard`.
Expected: **242 passed, 11 files**.

## Test cases

Automated tests are in `ui/src/model/clipboard.pipes.test.ts` (criteria 1, 2, 5; every
case runs in both views) and `ui/src/model/clipboard.views.test.ts` (criteria 3, 4).
Cases 10 to 17 (review round 1) are in the last block of `clipboard.views.test.ts` and in
`ui/src/coils/coilsTabClipboard.test.tsx`, which uses the real tab row and keys.

| # | Input | Exact expected result | Criterion |
|---|---|---|---|
| 1 | Water. Boiler B1 (10,10), junction J1 (20,10), Air side coils C1 (30,10) and C2 (50,10). P1 B1.out to J1, P2 J1 to C1.in, P3 C1.out to C2.in. Select all but C2. Ctrl+C, pointer at (40,40), Ctrl+V | New B2, C3, J2, P4, P5, P6. P4 is B2.out to J2, P5 is J2 to C3.in. P6 starts on C3.out and its other end is open. The group is centred on the pointer and is the selection. One undo removes it exactly; redo restores it exactly | 1 |
| 2 | Same in Airside: R1, DJ1, C1, C2, ducts D1 to D3 | Same, with R2, C3, DJ2, D4 to D6 | 1 |
| 3 | Case 1 or 2 with Ctrl+X, then paste | The cut leaves only C2 and is one undo step. The paste is the same group; freed ids are reused (B1, J1, P1 to P3), and the coil is C3 | 2 |
| 4 | Copy case 1, switch to Airside, paste | Only coil C3 is pasted, as an Air side coil. Notice: `5 copied objects don't belong in the Airside view and were not pasted.` | 3 |
| 5 | Copy case 2, switch to Water, paste | Only coil C3. Notice: `5 copied objects don't belong in the Water view and were not pasted.` | 3 |
| 6 | Copy only a boiler, paste in Airside | `1 copied object doesn't belong in the Airside view and was not pasted.` No change, no undo step, selection kept | 3 |
| 7 | Copy a Direct load coil, paste in Airside | Skipped and counted: it has no air connectors (R25.2) | 3 |
| 8 | After case 4 or 5, open the view the copy came from | Tab `Coils (1)` lists C3. C3 is not on that canvas | 4 |
| 9 | Paste a line whose open end lands on a connector no other connector shares | That end connects to it | 5 |
| 10 | C1 is an Air side coil placed in one view only. In the other view, open "Coils (1)", click its row, Ctrl+C, pointer at (40,30), Ctrl+V. Do it in both views | New coil C2 at (40,30) with C1's name, colour and parameters, selected. C2 is listed in the other view's tab; C1 stays in this one. One undo step, exact undo and redo | 1, 4 (R2, R29.1, R29.4) |
| 11 | Two tab coils copied, pasted at (100,60) | At (100,60) and (100,63), in drawing order | architect change 2 |
| 12 | Canvas group (component, junction, two lines) plus two tab coils, pasted at (100,60) | The group lands exactly as without the coils. The coils are at (X + 6, Y) and (X + 6, Y + 3); X is the largest x and Y the smallest y of the pasted group's centres, junctions and route points | architect change 2 |
| 13 | Tab coil selected, Ctrl+X | The same drawing as Delete gives: the coil and its lines are gone from both views. One undo step | 2 (R29.3) |
| 14 | Tab coil plus boiler (Water) or room (Airside), Ctrl+X | Both are gone, as with Delete; one undo step. The clipboard holds the canvas object, then the coil | 2 (R3, R29.3) |
| 15 | Direct load coil copied from the Water tab, pasted in Water | Placed at the pointer. The Airside tab count does not change | 4 (R25.2) |
| 16 | The same clipboard pasted in Airside | `1 copied object doesn't belong in the Airside view and was not pasted.` No change, no undo step, selection kept | 3 |
| 17 | Air side coil copied from either tab, pasted in either view | Placed at the pointer there, listed in the other view's tab | 3, 4 |

## Edge cases and failure paths

| Input | Expected |
|---|---|
| A pasted end lands on a point shared by two connectors | It stays open (70.3 rule B: no stored reference to break the tie) |
| The copied group contains a shared point | Each pasted line stays on its own copy |
| Only one of the two objects at a shared point is copied | The point is no longer shared in the paste, so every end there is on that copy |
| Paste exactly on top of the original | Every line keeps its own object |
| A line between two copied objects is not selected | It is not copied |
| Paste would leave the drawing area | Refused whole, with the existing "Not enough room here" notice |
| Only the tab coil of a paste would leave the drawing area | The whole paste is refused with the same notice; no ids are used |
| Tab coil plus a boiler, copied in Water and pasted in Airside | The boiler is skipped, so the coil counts as alone and lands on the pointer |
| Cut a junction alone | The junction and every line ending on it go; one undo step |
| Copy or cut with nothing selected | No change; the clipboard is kept |
| Cut a coil in Airside | It goes from both views, and no pipe or duct end names it; undo is exact |
| Any copy, cut, paste, undo or redo | No pipe names a coil that is unplaced in Water, and no duct names one that is unplaced in Airside |

## Existing tests edited (14, all under L87)

The card allowed edits in `clipboard.test.ts` only. The PM approved the other 8 on the
card (2026-12-22): L87 covers a replaced rule in any file, and the plan names the wrong
file for the `NOTICE_PASTE_OTHER_VIEW` assertions. The PM approved the last 2 for review
round 1 (card `t_e5227b93`): they pinned T8's interim rule. Each edit has an L87 comment.

| File | Test (new name, or old name if unchanged) | Replaced by |
|---|---|---|
| `clipboard.test.ts` | copies the selected components, junctions and pipes, each in document order | R29.1 |
| `clipboard.test.ts` | returns null when nothing is selected | R29.1 |
| `clipboard.test.ts` | removes the components and their attached pipes, and returns the clipboard (J1 is cut too) | R29.3 |
| `clipboard.test.ts` | does nothing when nothing is selected | R29.3 |
| `store.views.test.tsx` | an Airside copy of a room and a coil holds both | R29.1 |
| `store.views.test.tsx` | pastes the room and the coil in the Airside view as R2 and C2 | R29.1, R29.4 |
| `store.views.test.tsx` | refuses to paste a Water copy in the Airside view | R29.4 |
| `store.views.test.tsx` | refuses to paste an Airside copy in the Water view, with the notice | R29.4 |
| `store.views.test.tsx` | cutting in the Airside view cuts the room and the coil | R29.3 |
| `store.test.ts` | copy fills the clipboard with every selected object and leaves the doc alone | R29.1 |
| `store.test.ts` | no-op case: cut with nothing selected | R29.3 |
| `store.segments.test.tsx` | a cut takes the pipes selected by a segment with the component ... | R28.1, R29.1, R29.3 |
| `placement.test.ts` | a selected unplaced coil does not move; copy takes it without a place, and cut deletes it (was: move, copy and cut do nothing to a selected unplaced coil) | R29.1, R29.3 |
| `unplaced.tester.test.tsx` | cut with a canvas component and a tab coil both selected cuts both, the canvas component first (was: ... cuts only the canvas component) | R29.1, R29.3 |

The singular notice in case 6 is not spelled out in the plan. The PM accepted it.

## Real-browser checks

Done by the developer in headless Chromium: **19 of 19 passed**, see
`BROWSER_RESULTS.json` and the `browser-*.png` files here. They cover cases 1 to 5, 8
to 10 and 13 to 16 and the first two edge cases, plus Calculate. Selection,
copy, cut, paste, undo and redo are real clicks and keys. The start drawings are loaded
through the store, not drawn by hand.

To repeat them, use three terminals, each starting in the worktree folder.

```bash
# 1: the API. Start it before using Calculate.
FLUID_ADDR=127.0.0.1:18113 cargo run -p fluid-api
```

```bash
# 2: the UI
cd ui
FLUID_API_URL=http://127.0.0.1:18113 npm run dev -- --host 127.0.0.1 --port 15113 --strictPort
```

```bash
# 3: the checks. CHROME is a Chromium program; this path is the sandbox's.
R="$PWD"
mkdir -p "$HOME/scratch/t_75d36ae4/pw" "$HOME/scratch/t_75d36ae4/out" "$HOME/scratch/t_75d36ae4/tmp"
export TMPDIR="$HOME/scratch/t_75d36ae4/tmp"
export CHROME=/opt/playwright/chromium_headless_shell-1260/chrome-headless-shell-linux-arm64/chrome-headless-shell
cp docs/tasks/t_75d36ae4/browser-check.mjs "$HOME/scratch/t_75d36ae4/pw/"
cd "$HOME/scratch/t_75d36ae4/pw"
npm init -y
npm i playwright-core@1.66.1
node browser-check.mjs http://127.0.0.1:15113/ ../out "$R/schema/examples/v2/valid/single-loop.json"
```

Expected: 19 lines starting `ok`. Stop both servers with Ctrl+C afterwards.

When selecting by hand: Ctrl/Cmd+click adds, Shift+click removes. Clicking the exact
centre of a junction that has a pipe selects the pipe, because pipes are drawn on top.
Click the junction's edge, or use a selection box. T13 did not change this.

## Not tested by the developer

- Safari, Firefox, desktop Chrome, and Cmd keys on a Mac.
- Windows, except through CI.
- Optional PM note from T10 (not a T13 pass condition): in a new tester file, assert that
  a Water coil changed to a chiller leaves no duct end naming the new id, before the
  store's geometric pass.
