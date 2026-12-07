# TEST REPORT: P3.2-T8 Default connector layout for new components

Tester run on developer head f501510. Result: PASS (CI section at the end).

## Automated
The developer's `ui/src/canvas/place/defaultLayout.test.tsx` (9 cases) covers handoff automated cases 1-9 and matches the handoff; no extra tests were needed.
Commands (in `ui/`): `npm run lint` (clean), `npx tsc -b` (clean), `npm test` (90 files, 1812 passed), `npm run build` (built).

## Real browser (Chromium via Playwright, vite dev server on :5173; engine not needed)
Script `tester/browser-run.js`, log `tester/run-log.txt`, screenshots in `tester/`. Port triangle points compared between ghost and placed node.
| # | Case | Result |
|---|------|--------|
| 1 | Default: ghost == placed boiler (in left, out right); existing boiler unchanged after pref change | PASS |
| 2 | Same-side (left) boiler: ghost shows it, placed matches, differs from default; ghost has one `.node-label` | PASS |
| 3 | top-bottom+switched chiller and coil: ghost == placed | PASS |
| 4 | top+switched coil: ghost == placed | PASS |
| 5 | Each placement undone by one Ctrl+Z (count n+1 -> n), redo restores | PASS (boiler, chiller, coil) |
| 6 | Existing components keep layout after pref changes | PASS |
| 7 | Copy/paste of default-layout and left-layout components: copy equals original, not the pref | PASS |
| 8 | Reset to defaults: pref back to left-right; new boiler equals today's layout, ghost == placed | PASS |
| 9 | Pref persists across reload; ghost and new component use it | PASS |
| 10 | Document JSON (`tester/document-json.txt`): `connectors` only on the non-default component | PASS |
| 11 | Esc removes ghost; no page errors | PASS |
Not exercised in browser: drawing a pipe to a new component (handoff case 3) and the "no room" notice near +-1,000,000 (unit test 4 covers the latter).

## Acceptance criteria
All covered: AC1 (unit tests 1-4, JSON in browser), AC2 (unit tests 5-9, browser).

## Handoff notes
Handoff says "from main 51cbeac" while the card says e60c60c; harmless. Developer's parseDrawing deviation accepted.
