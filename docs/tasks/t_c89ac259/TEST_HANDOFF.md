# TEST_HANDOFF: P3-T6 Store switch-over: segments in the selection

Kanban card: t_c89ac259. Branch: `feat/p3-t6-store-segments` (from main a6ca286).
Spec: SPEC.md Phase 3 R10; docs/PLAN.md sections 25, 29 and task P3-T6.

Changed code: `ui/src/store.ts`, `ui/src/canvas/PipeLayer.tsx`,
`ui/src/canvas/keyboard.ts`, `ui/src/canvas/select/segmentGestures.ts`,
`ui/src/canvas/gestures.ts` (`defaultClick` only), `ui/src/inspector/Inspector.tsx`
(`Inspector()` only). New test `ui/src/store.segments.test.tsx` (36 tests; it is `.tsx`
instead of `.ts` because it renders the real Canvas and Inspector with JSX, and the
typecheck refuses JSX modules imported from a `.ts` file). Ported tests: see the PR body.

## Setup

```
git fetch origin
git checkout feat/p3-t6-store-segments
cd ui
npm ci
```

## Full suite (run in `ui/`)

```
npm run lint
npm run typecheck
npm test
npm run build
```

Expected: lint and typecheck print no errors; `npm test` ends with
`Test Files  65 passed (65)` and `Tests  1404 passed (1404)`; build ends with `built in`
(the chunk-size warning is old and fine).

## Unit and jsdom cases (all in `ui/src/store.segments.test.tsx` unless named)

| # | What | Expected | Criterion |
|---|---|---|---|
| U1 | `selectSegment(ref)`, `addSegment`, `removeSegment` | plain: `selection=[]`, `segments=[ref]`; add keeps `selection`, no duplicates, bad refs ignored; remove (Shift) also drops the pipe id from `selection` | 1 (select, add, remove) |
| U2 | `setSelection(ids)` vs `setSelection(ids, segs)`; `selectAdd`/`selectRemove` | segments cleared unless given; add/remove leave them | 1 |
| U3 | `deleteSelection` with segments of P1 and P2 | both whole pipes gone, one history entry, undo restores | 1 |
| U4 | `moveSelection` with segment P1:0 and `{x:0,y:2}` | one history entry, jog route, `segments = [P1:1]`, result cleared | 1 (remap) |
| U5 | refused move at the edge (`y` 999999 + 3) | doc same reference, no history entry, `notice === NOTICE_MOVE_REFUSED`, notice changes exactly once; 999999+1 ok, +1 more refused; junction at x=1,000,000 Right refused | 1 (refused) |
| U6 | Right with only horizontal P1:2 selected | no history entry, no notice, result kept | 1 (no-op) |
| U7 | undo/redo/other edits | refs kept only on unchanged routes (rename keeps; undo of a move drops) | 1 |
| U8 | `setConnectorLayout(['C1'], {sides:'top-bottom'})` | one history entry, notice text matches `Connector layout changed: N pipe section(s) removed.`, one undo restores cut pipes | 1 |
| U9 | `updateParametersMany` with the same key twice, then different key, then no key | 1, 1, 2, then +1 per call | 1 |
| U10 | each new document action | `result` becomes null | 1 |
| U11 | real `Canvas`, J1 + P1:1 + P2:1 selected, ArrowRight twice | J1 moves 1 each press, both vertical segments move 1 each press; ArrowDown moves only J1; each press one undo step | 2 |
| U12 | real `Inspector` | one segment: shows `P1`; segments of two pipes: `2 objects selected` | 3 |

Run only these: `npx vitest run src/store.segments.test.tsx` (expect 36 passed).

## Real-browser checks (headless Chromium, acceptance 5; P3-1 and P3-2 as far as this task delivers)

Start the app: `npm run dev` in `ui/`, open http://localhost:5173/, open `schema/examples/v2/valid/ac5-bent.json` with **Open file…**
Keep scripts under
`docs/tasks/t_c89ac259/tester/`.

| # | Do | Expected |
|---|---|---|
| B1 | Click one segment of a pipe | Thick blue halo on that segment only, the pipe halo around the pipe, Inspector shows the pipe |
| B2 | Ctrl+click a second segment of the same pipe, then a segment of another pipe | A halo on each of the three segments, Inspector says `2 objects selected` |
| B3 | Ctrl/Cmd-press one selected segment and drag it sideways by 2 cells | All selected segments move by their across part, stay selected, halo follows; one undo step restores |
| B4 | Press Escape mid-drag, then release | Nothing changes, no notice, no undo step |
| B4b | Ctrl/Cmd-press and drag a segment, press Escape while still holding Ctrl/Cmd, then release | Nothing changes, no notice, no undo step |
| B4c | Select a segment, then reopen the same `ac5-bent.json` via **Open file…** | The segment stays selected |
| B5 | Select two vertical segments of different pipes, press ArrowRight, ArrowRight | Each press moves both segments one cell right; two undo steps |
| B6 | With one horizontal segment selected press ArrowRight | Nothing moves, no notice, no undo step. ArrowUp then moves it one cell |
| B7 | Select a segment, press Delete | Its whole pipe is removed; Ctrl+Z brings it back |
| B8 | Plain click on a segment, then drag it (Phase 2 behaviour) | The segment moves, neighbours follow, one undo step |
| B9 | Esc with a segment selected | Selection cleared |

## Edge cases and failure paths

- A refused move shows `That move would leave the drawing area.` once and changes nothing (U5).
- Ctrl+Z while a drag is in progress: release commits nothing (ported test in `segmentGestures.test.tsx`).
- Known interim gaps (P3-T7 closes them, do not report as bugs): a plain press on an already
  selected segment narrows the selection to it; Ctrl+click on a node (select gestures) and
  additive box selection drop `segments`.
