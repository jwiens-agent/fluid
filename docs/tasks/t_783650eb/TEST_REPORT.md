# TEST_REPORT: P2-T15 Inspector multi-select and colours (PR #32)

Developer commit 7132c1d plus tester files only (inspector.tester.test.tsx, browser-harness/, this report, count updates in the docs).

## Commands
- `cd ui && npm run lint && npx tsc -b && npx vitest run && npm run build`: all clean. **961 tests pass in 40 files** (950 main + 8 developer + 3 tester).
- Real browser: Vite dev server on :15175, Playwright-core + headless Chromium from /tmp (`node run.js`, `node run2.js` in `browser-harness/`): **53 checks, 0 fail** (25 in run.js, 28 in run2.js).

## Cases
| Case | Result |
|---|---|
| A1-A4 Select C1, C2, P1: panel reads "3 objects selected"; one swatch colours all three (C3/P2 untouched); one history step; one undo reverts all | PASS |
| B1-B3 Default removes `color`, object renders the theme outline | PASS |
| C1-C2 Colour component + pipe, wait 1.5 s, reload: colours persist and render (rgb 214,64,159) | PASS |
| D Selection halo (accent ring + contrasting outer line) present and different from the object colour on all 8 swatches, light and dark (16 checks) | PASS |
| G Dashed 2px error outline present, different from the colour on all 8 swatches, light and dark (16 checks) | PASS |
| E1-E6 Load `-5`: field keeps `-5`, message "Must be greater than 0.", doc unchanged, no history step, Calculate disabled; `12000`: message gone, Calculate enabled, committed | PASS |
| F1-F4 Edit + Tab = one undo step; undo restores value in doc and field; undo with an invalid draft pending resets the draft and re-enables Calculate | PASS |
| Vitest: all 8 swatches on a multi-selection, aria-pressed | PASS |
| Vitest: Default on a multi-selection, one undo step, undo restores | PASS |
| Vitest: invalid draft disables the real CalculateButton; correct or undo re-enables | PASS |

Screenshots: `browser-harness/err-dark-orange.png`, `sel-light-red.png`.

## Acceptance criteria
All listed criteria are covered by at least one case: multi-select title and colour-all (A), Default (B), persistence (C), outlines (D, G), R-VALID draft rule (E), undo and draft reset (F). Pipe Ends/direction and name limit are covered by the developer's unit tests (8 name limit only manually in the handoff; not re-tested in browser).

## Notes / unclear in the handoff
- The panel title is shown with CSS capitalisation ("2 Objects Selected" as rendered text); the DOM text is "N objects selected". Fine.
- No engine runs in the sandbox, so Calculate cannot return a real result. For the error outline the result was injected via `store.setResult` with an error on C3. Colouring clears the result (stale), so the outline is checked after colouring.
- Typing `12000` then `12345` in one focus is coalesced into a single undo step (intended); the handoff's case 7 implies a Tab between edits.

## CI
See the final verdict on the card: `ci` and `portability (windows)` required, macOS ignored.
