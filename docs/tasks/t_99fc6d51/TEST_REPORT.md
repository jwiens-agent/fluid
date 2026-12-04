# TEST_REPORT: P3-T9 Inspector multi-edit (card t_99fc6d51, PR #49)

Tested developer commit ff2178e in headless Chromium (Playwright 1.65, vite dev server) plus the full suite.
Script: `docs/tasks/t_99fc6d51/tester/browser_check.py` (results in `results.json`, screenshots in `shots/`).

## Commands
- `cd ui && npm run lint` : clean
- `cd ui && npx tsc -b` : clean
- `cd ui && npm test` : 72 files, 1501 tests passed
- `cd ui && npm run build` : built
- `npx vite --port 15299 --strictPort --host 127.0.0.1` then `python3 docs/tasks/t_99fc6d51/tester/browser_check.py` : **44/44 passed**

## Real-Chromium cases (all PASS)
1. 3 coils (loads 1000/2000/3000, dT 20): title "3 coils selected", dT shows 20, Load empty with placeholder "mixed", Mode shared, no Name/ID, colour + Connectors + Delete visible. PASS
2. Typing `5` after 20 in dT: all three dT 205, loads/mode untouched. One undo restores all three to 20; field shows 20. PASS
3. Typing 750 in the mixed Load: all 750, dT untouched; one undo restores 1000/2000/3000 and the field is "mixed" again. Mode select cooling applies to all, one undo step. A mixed mode shows a disabled "mixed" option. PASS
4. Invalid: empty -> "Enter a number." / `0` -> "Must be greater than 0." / `abc` refused: Calculate disabled, stored doc never changed (never 0 or empty). `25` -> message gone, Calculate enabled, all 25. Click/Space in a mixed field: no message, Calculate enabled, nothing committed. Pending invalid then selection change: Calculate enabled. PASS
5. Two boilers (120/140): title "2 boilers selected", supply "mixed", 150 sets both, 300 refused with "Must be between 32 and 250 F.", Calculate disabled. PASS
6. Connectors group on 3 coils: Switch in/out changed all three, one undo restored all; Same side + Top applied to all. PASS
7. Boiler + coil: "2 objects selected", Colour and Delete only, no fields, no Connectors. PASS
8. Coils + junction, coils + pipe, coil + junction, boiler + pipe: count view with Colour and Delete only, no fields, no Connectors. PASS
9. Delete removes all three coils, one undo restores them. Single coil keeps the Phase 2 view with Name. No page errors. PASS

## Acceptance criteria coverage
All six behaviours in the card body are covered by the cases above (1, 2/3, 4, 6, 7, 8). Name/id not editable: case 1. Nothing uncovered. Not tested: name/id absence in chiller view (chiller shares the boiler code path; only boilers were exercised in the browser, chillers by the developer's unit tests).

## Handoff notes
- Handoff says "box- or shift-select". In this app Ctrl/Cmd-click adds to the selection and Shift-click removes. I used Ctrl-click. The handoff text is slightly wrong.
- The handoff's "Colour (if any component/pipe is in it)" for case 8 held: colour row shown in all the tested mixed selections.
- The title renders upper-cased via CSS ("3 Coils Selected"); text content is lower-case. Not a defect.
- macOS CI check ignored per the owner decision.

## CI
See the card verdict for final check results on the head sha.
