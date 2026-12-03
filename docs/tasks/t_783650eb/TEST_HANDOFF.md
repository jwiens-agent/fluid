# TEST_HANDOFF: P2-T15 Inspector multi-select and colours

Branch `wt/t_783650eb`. Only `ui/src/inspector/**` changed (Inspector.tsx, inspector.css, new colours.test.tsx).

## Setup
```
cd ui && npm ci
npm run lint && npx tsc -b && npx vitest run && npm run build
```
Expected: lint and tsc clean; **961 tests pass in 40 files** (950 before + 8 developer in `colours.test.tsx` + 3 tester in `inspector.tester.test.tsx`); build succeeds.
Browser checks: `npm run dev`, Playwright + headless Chromium installed in /tmp.

## Cases (real browser)
1. Select 2+ objects (ctrl/cmd-click or box). Panel title reads "N objects selected" (N = count). Click one swatch: every component and pipe in the selection takes the colour; junctions unchanged. Ctrl+Z reverts all in one step. (P2-4)
2. Select one coloured component, click "Default": it returns to the theme colour; JSON view has no `color`. Same for a pipe. (P2-11)
3. Colour a component and a pipe, wait 1 s, reload: colours persist. Switch System/Light/Dark: both render. (P2-11)
4. For each of the 8 swatches in light and dark, select the object: selection halo is visible; after Calculate on an invalid drawing the dashed error outline is visible. Take screenshots. (P2-11)
5. Single pipe: "Ends" line reads e.g. `B1 out ↔ J1`, or `J1 ↔ open` for an open end. After Calculate the "Flow direction: X → Y" line appears.
6. Coil Load field: type `-5`. Field keeps `-5`, inline message "Must be greater than 0.", the JSON view is unchanged, Calculate is disabled. Correct it to `12000`: message gone, Calculate enabled. (R-VALID item 5)
7. Type `12345` into Load, press Tab: one undo step. Ctrl+Z restores the old value in field and JSON view. With an invalid draft pending, undo resets the draft and re-enables Calculate.
8. Name input still stops at 64 characters.

## Unit test coverage
colours.test.tsx: single colour + undo (1), Default (2), multi apply + one undo (3), junction-only multi has no row (4), pipe ends/open + pipe colour (5), direction after result (6), invalid draft never committed (7), one edit one undo + draft reset (8).

## Full suite
`cd ui && npx vitest run` → 961 passed (40 files). CI must be green for `ci` and `portability (windows)`; macOS is ignored.
