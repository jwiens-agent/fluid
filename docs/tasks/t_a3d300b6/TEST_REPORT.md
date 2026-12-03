# TEST_REPORT: P2-T10 Selection, move, nudge and shortcuts (card t_a3d300b6)

PR #29, developer head `4c4e06b`. Tester additions: `ui/src/canvas/keyboard.tester.test.tsx`, this report, `browser-harness/`, and count updates in `OWNER_GUIDE.md`, `TEST_HANDOFF.md` and the PR body. No application code changed.

## Commands and results
```
cd ui
npm run lint        # clean, 0 warnings
npm run typecheck   # clean
npm test            # 41 files, 1005 tests passed (developer 991/40 + 14 tester tests in 1 new file)
npm run build       # ok
```
Tester vitest file: `npx vitest run src/canvas/keyboard.tester.test.tsx` -> 14 passed.

Real browser: Playwright (`playwright-core`) and headless Chromium in `/tmp`, nothing installed in the repo. Dev server on this branch for v2, a `git archive origin/release/v1` copy in `/tmp/v1` for v1. Scripts are in `browser-harness/` (`lib.js`, `run1.js` selection/move/clipboard, `run2.js` undo/redo/text fields/focus, `run3.js` nudge; `MODE=v1 URL=http://127.0.0.1:15181/ KEY=fluid.drawing.v1` for release/v1). Positions were read from the stored JSON (autosave flushed through `pagehide`) after every step; stored JSON compared as exact strings.

## Browser cases (all PASS on this branch unless noted)
| # | Case | Result |
|---|---|---|
| 1 | P2-4 click selects only that component; Ctrl+click and Meta+click add (component, junction); Shift+click removes and moves nothing; empty-canvas click clears | PASS |
| 2 | P2-4 box: only fully-inside objects selected (B1, J1, fully inside pipe); partial overlap does not select; box replaces the selection; Ctrl+box adds; Esc mid-drag leaves selection unchanged; overlay element present while dragging | PASS |
| 3 | P2-4 middle-drag pans by exactly the pointer delta, selection and doc untouched; wheel zooms | PASS |
| 4 | P2-4 drag-move (C1+J2+C3 selected, 61x43 px drag): doc unchanged mid-drag; moves all by (3,2) grid steps; unselected unchanged; pipes follow; ONE Ctrl+Z restores JSON exactly; Ctrl+Y redoes exactly; under 4 px = click, no history; Esc mid-drag moves nothing; plain click on one of a multi-selection narrows it | PASS |
| 5 | P2-4 Delete and Backspace delete the whole selection with attached pipes (no dangling pipes); arrows nudge the whole selection (+1,+1) and only it; cut removes selected components (a selected junction stays, see notes) | PASS |
| 6 | P2-2 copy/paste with Ctrl and with Meta: two new ids (B2, C4), layout preserved (15,0), centre of copied positions = pointer grid point, copies selected, undo restores the exact JSON; paste after cut restores; pointer outside canvas pastes at the viewport centre | PASS |
| 7 | P2-3 undo/redo for add (junction, boiler), drag-move, nudge, delete, paste, cut, Inspector edit: undo with Ctrl+Z / Meta+Z and redo with Ctrl+Y / Ctrl+Shift+Z / Meta+Y / Meta+Shift+Z restore the JSON exactly at each of the 8 steps (16 checks) | PASS |
| 8 | P2-5 100 seeded mixed arrow presses at zoom 0.5, 1 and 2 for (a) junction alone, (b) component alone, (c) 3 junctions, (d) mixed components+junctions; crafted doc with negative coordinates. After every press every selected object moved exactly 1 grid unit in the pressed direction, unselected objects did not move, `defaultPrevented` on 100/100 presses, `scrollX/Y` stayed 0, stored coordinates all integers. 12 runs x 100 presses | PASS (12/12) |
| 9 | R4 on `release/v1` (same script, pixel doc, Palette-built): a junction alone, three junctions and a mixed selection all misbehave: each press moves the junction one extra step (+1,+1) in addition to the intended step. Observed per press: Right = (+2,+1), Left = (0,+1), Up = (+1,0), Down = (+1,+2). So right moves 2 steps and left does not move horizontally, as the card says. Components alone move exactly ±1. Reproduced at zoom 0.5 and 1 (and at 2 for the junction alone). On this branch the same script shows exact ±1 | PASS (bug reproduces on v1, fixed here) |
| 10 | Text fields: Inspector input keeps Backspace, Delete, arrows, Ctrl/Meta+C/X/V/Z native (none `defaultPrevented`), component not deleted or moved, no app clipboard action | PASS |
| 11 | Focus on a Palette button: arrows, Delete, Backspace do nothing and are not prevented. Empty selection: ArrowRight not prevented. Shift+press+drag on a selected node removes it and does not drag. Ctrl+Alt combos ignored. Esc clears the selection | PASS |

## jsdom tests added (`keyboard.tester.test.tsx`, 14)
Undo/redo round trip across nudge, paste (Meta), cut (Meta), delete with exact JSON equality; Ctrl+Alt and Meta+Alt ignored and not prevented; Delete/Backspace/ArrowRight/ArrowUp inside a text input leave the drawing and selection alone and are not prevented (4); Ctrl/Meta Z/C/X/V inside a textarea are native (6); Esc order (placement before selection clear); 100 presses over the origin keep integer coordinates and net out as expected. All pass.

## Acceptance criteria coverage
- P2-4 Ctrl/Cmd+click adds, Shift+click removes: cases 1 (browser) and developer `select.test.tsx`. Covered.
- Box selects fully inside; Ctrl/Cmd+drag adds: case 2. Covered.
- Drag-move moves the whole selection, pipes follow, one undo step: case 4. Covered.
- Delete, copy and cut act on the selection: cases 5, 6. Covered.
- P2-5 100 presses at 0.5, 1, 2 on (a), (b), (c), no scrolling, JSON checked: case 8. Covered.
- P2-2 paste at pointer grid point or viewport centre: case 6. Covered.
- P2-3 undo/redo through add, delete, move, nudge, paste, cut, Inspector: case 7 and the jsdom round trip. Covered.
- Cmd works: Meta used in browser cases 1, 6, 7 (Chromium on Linux, `metaKey` events) and in jsdom. No real macOS run (portability macos ignored by owner decision).
- Shortcuts inert in text fields: case 10 and jsdom. Covered.
- R4 root cause: developer's `snapPosition` characterization (in `keyboard.test.tsx`, passes) and case 9 on `release/v1`. Covered.
- Uncovered criteria: none.

## CI
Head under test `4c4e06b`: `ci` success, `portability (windows)` success, `portability (macos)` success (ignored per the owner). Final result on the tester head is in the card summary after the new push.

## Notes, none blocking
1. **Handoff wrong:** case 10 says "the JSON textarea". The JSON view is a read-only `<pre data-testid="json-output">`; there is no textarea. I checked that keys with focus in the side panel on the JSON tab do not change the drawing.
2. **Paste "centred" definition:** the handoff says "box centre on the pointer's grid point". The model (`clipboard.ts`) centres on `round((minX+maxX)/2)` of the copied *top-left positions*, not the 4x2 box. A pair 15 apart therefore has its real box centre 2 units right of the pointer. This matches the PLAN comment in `clipboard.ts` and the developer's tests, so I tested the model's definition. Owner may want to confirm that is the intended meaning.
3. **Cut keeps junctions:** cut and copy act on the components of the selection (as the handoff says); a selected junction stays on the canvas after cut.
4. **Delete with an empty selection** on the canvas is `preventDefault`-ed (harmless, no effect). Bare Ctrl/Meta key presses showed `defaultPrevented` true in the harness while the dispatcher returns false for them; no visible effect.
5. Test-harness artefacts, not product bugs: Playwright's `mouse.click` ignores `modifiers` (I hold keys with `keyboard.down`); at zoom 2 a node dragged offscreen under the Palette made one early run click the Palette's Chiller button; fixed in the harness by moving the origin. Junction clicks are aimed 8 px off-centre because a pipe end sits on the junction centre and wins the hit test there (that is P2-T13's area).
6. Playwright, Vite caches: running the branch dev server and a `/tmp` v1 copy against the same `node_modules` at the same time broke React ("Invalid hook call", shared `.vite` cache); I ran them one after the other.
