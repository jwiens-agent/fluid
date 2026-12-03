# TEST_REPORT: P2-T11 Palette tools and pointer placement

PR #28, developer head 7e68e11. Tester files: `ui/src/canvas/place/place.tester.test.tsx` (8 tests), `docs/tasks/t_3a7870f1/browser-harness/run.js` (Playwright).

## Commands
- `cd ui && npm run lint && npx tsc -b && npx vitest run && npm run build` → lint, typecheck, build clean; **971 passed, 40 files** (developer 963/39 + 8 tester tests). Counts updated in TEST_HANDOFF.md, OWNER_GUIDE.md and the PR body.
- `npx vite --port 15174` + `URL=http://127.0.0.1:15174/ node run.js` (playwright-core in /tmp/pw, headless Chromium).

## Automated cases (place.tester.test.tsx): all pass
1. Off-grid pointer snaps; click places at nearest grid point (7,5), ghost position correct: PASS
2. Placement is one undo step; undo/redo; earlier edits survive: PASS
3. After undo the same id is reused: PASS
4. Esc: no ghost, nothing placed, no history, later click does nothing: PASS
5. Choosing another palette item swaps ghost, places nothing: PASS
6. Right-click does not place: PASS
7. Junction: J1, J2, selected, one undo step: PASS
8. Pipe stays pressed; component turns it off; Pipe cancels placement; Pipe again off: PASS

## Real browser (Playwright, headless Chromium): 26 of 28 checks pass
PASS: ghost appears, follows pointer, centred on nearest grid point, hidden when pointer leaves canvas, nothing in doc while shown; one click places at ghost centre (node centre == ghost centre), B1 then B2, first coil C1, ghost gone and nothing highlighted, second click places nothing; Esc cancels; Chiller replaces Boiler; Chiller again cancels; Junction 20x20 ghost and J1; Pipe pressed and stays pressed after moves/clicks, Boiler turns it off, Pipe cancels placement, Pipe again off.
Not executable (2): "one Ctrl+Z removes the coil" and "toolbar Undo/Redo". **There is no undo UI in the app yet**: `keyboard.ts` is still the T9 stub (`() => false`, owned by P2-T10) and no Undo/Redo button exists anywhere. Undo is therefore verified only through the real store (`st().undo()`) after real Canvas clicks, in place.test.tsx and in my tests 2 to 3 and 7. Re-check in browser once P2-T10 lands.

## Acceptance criteria coverage
- P2-8b ghost follows pointer / click places / selects / Esc: covered (unit + browser).
- One undo step: covered at store level (unit); browser undo blocked on T10.
- Choosing a component turns Pipe off; Pipe cancels placement; Pipe stays highlighted: covered (unit + browser).
- Junction same way: covered.
Uncovered: none.

## Handoff issues
- Case 7 says "or the toolbar Undo button": no such button exists, and Ctrl+Z is not wired until P2-T10. Not a T11 defect.
- Case 8 (notice at x=1,000,000) not browser-tested (unit-tested by developer).
- Out-of-Files-list edits (canvas.test.tsx, stubs.test.tsx, canvas.css) were flagged by the developer and are reasonable.

## CI
See final result in the card verdict.
