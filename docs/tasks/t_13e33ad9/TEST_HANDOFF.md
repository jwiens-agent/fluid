# TEST_HANDOFF: P2-T12 Pipe drawing interaction (card t_13e33ad9)

Branch `wt/t_13e33ad9` (PR title "P2-T12: Pipe drawing interaction"). Changed: `ui/src/canvas/pipe/pipeGestures.ts`, `ui/src/canvas/pipe/DraftLayer.tsx`, `ui/src/canvas/pipe/pipe.test.tsx` (new, 12 tests), and `ui/src/canvas/stubs.test.tsx` (outside `pipe/**`: removed the `pipeGestures` stub row, which this task fills, so the stub test no longer asserts "does nothing" for it).

## Setup
```
cd ui && npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean; **45 test files, 1045 tests pass** (1024 on main + 12 developer + 9 tester); build succeeds.

## Important dependency
**Esc is delivered by the keyboard handler (`canvas/keyboard.ts`, P2-T10), which is a stub on this branch.** The store's `pipeEscape` and its tests work (unit tests call it), but in a real browser on this branch alone Esc does nothing until T10 merges. P2-8 in the browser must be run on a merge of T10 and this branch; on this branch alone, check it by calling `useFluidStore.getState().pipeEscape()` is not reachable from the page, so mark it "blocked on T10".
Also palette "pipe tool" activation belongs to T11 / the existing store `setTool`; if there is no button yet, a browser test can set the tool through the app's store hook if exposed, otherwise it depends on T10/T11.

## Unit cases (all in `ui/src/canvas/pipe/pipe.test.tsx`, run `npx vitest run src/canvas/pipe`)
| # | Case | Expected | Criterion |
|---|---|---|---|
| 1 | click B1 out, click empty grid (bend), click C1 in | one pipe, a=B1 out, b=C1 in, no junctions, draft null, tool still pipe, valid doc, undo removes it | P2-6 |
| 2 | press and release 4 px apart | not a click, no draft | slop |
| 3 | draw pipe, then second pipe crossing it with no click on it | 2 pipes, 0 junctions, first pipe JSON unchanged | P2-7 |
| 4 | draw pipe, then end a new pipe on its interior | exactly 1 junction at that point, 3 pipes, valid doc | P2-7 |
| 5 | Esc mid-draw, then Esc again | pipe with open `b`, tool pipe; then tool select | P2-8 |
| 6 | start a draft, click the occupied B1 out | notice "already has a pipe", draft unchanged, no new pipe | P2-8 |
| 7 | click a component body | notice "Click a connector...", no draft | 16.6 |
| 8 | select tool, click | pipe handler does not take the event | - |
| 9-12 | DraftLayer: nothing when tool off; target ring only with no draft; L preview `M40 40 L120 40 L120 100` follows the pointer (and becomes a straight line when aligned); committed path and refused ring (`data-refused="true"`) | as stated | L preview |

## Real browser (tester, Playwright in /tmp)
Draw the AC5 system with clicks only; check JSON topology (4 junctions, 3 pipes each, no open ends). Check crossing = no junction; end on a pipe = one junction and split; Esc behaviour (needs T10); occupied connector notice; dashed L preview (`[data-testid=draft-preview]`) follows the pointer; target ring `[data-testid=draft-target]`. Engine Calculate: optional, only if Rust is present.

## Edge cases
Click on a pipe bend and open end (model tests exist in P2-T8). Refused clicks keep the draft and show a notice (R-VALID).

## CI
Need green `ci` and `portability (windows)`; ignore `portability (macos)`.
