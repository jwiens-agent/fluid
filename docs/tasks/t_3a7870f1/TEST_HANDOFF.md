# TEST_HANDOFF: P2-T11 Palette tools and pointer placement

Branch `wt/t_3a7870f1` (task card says `feat/p2-t11-palette-placement`; the pushed branch is the card's `wt/t_3a7870f1`). Spec: SPEC R5, R8; PLAN 16.11 and task P2-T11.

## Setup (exactly as typed)
```
cd ui
npm ci
npm run lint && npx tsc -b && npx vitest run && npm run build
```
Expected: lint and typecheck clean, **971 tests in 40 files pass**, build succeeds. (Main had 38 files; this adds `place.test.tsx`, 20 tests, and the tester file `place.tester.test.tsx`, 8 tests. The four old "click adds at viewport centre" palette tests and the two stub rows for `placeTool`/`GhostLayer` were replaced.)

Dev server for the browser checks: `npm run dev` in `ui/`, open the printed URL. For the Playwright run install Playwright and headless Chromium in /tmp (no repo dependency change).

## Test cases (real browser)
1. **P2-8b ghost follows the pointer.** Click Boiler. Move the pointer over the canvas. Expected: a translucent dashed 80×40 box labelled "boiler" centred on the nearest grid point, jumping from grid point to grid point; nothing in the document yet (Inspector/JSON unchanged). Leaving the canvas hides the ghost.
2. **One click places there.** With the Boiler ghost showing, click once. Expected: a Boiler appears centred exactly where the ghost was, selected; the ghost disappears and no palette button stays highlighted; a second click on empty canvas places nothing. The ID is the next free one (first boiler `B1`; the next coil `C1`).
3. **Esc cancels.** Choose Coil, move over canvas, press Esc. Expected: ghost gone, nothing placed, no undo entry. Esc inside a text field (e.g. a name box) does not cancel.
4. **Another palette item cancels.** Choose Boiler then Chiller. Expected: only the Chiller ghost shows; nothing placed. Clicking Chiller again cancels too.
5. **Junction** behaves the same: 20×20 round ghost, one click places a junction with the next `J` id, selected.
6. **Pipe button.** Click Pipe: it is highlighted (pressed) and stays so while moving/clicking the canvas. Click Boiler: Pipe turns off, Boiler is highlighted. Click Pipe while a ghost is showing: placement cancels, Pipe highlighted. Click Pipe again: tool off, nothing highlighted. (Pipe drawing itself is P2-T12.)
7. **Undo.** After placing, Ctrl/Cmd+Z (or the Undo button) removes the component in one step; redo restores it. (If keyboard undo is not yet wired, use the toolbar Undo.)
8. **Edge:** place near x = 1,000,000 +1 is refused (unit-tested; hard to do in browser): a notice "Not enough room…" shows, nothing placed, the ghost stays. Right/middle click does not place.

## Acceptance criteria covered
- P2-8b: cases 1–4, 7. Junction same way: case 5. Pipe highlighted / component turns it off / Pipe cancels placement: case 6.

## Full suite
`cd ui && npx vitest run` → 971 passed, 40 files.

## Files outside the card's Files list (flagged)
`ui/src/canvas/canvas.test.tsx` and `ui/src/canvas/stubs.test.tsx` (old viewport-centre palette tests and the stub rows for the now-real modules), and a few lines appended to `ui/src/canvas/canvas.css` (ghost and pressed-button styles; no hard-coded colours, theme test passes). Not touched: store.ts, ui/src/model/**, keyboard.ts, gestures.ts, Canvas.tsx.
