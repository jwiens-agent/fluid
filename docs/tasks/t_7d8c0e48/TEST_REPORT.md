# Test report: V2.1-T9 Water and Airside views (card t_7d8c0e48)

Developer head 7957537. Tester added `ui/src/model/views.tester.test.ts` (2 tests), this report and screenshots 01-09 in this folder.

## Commands (in ui/)
- `npm ci`, `npm run lint`, `npm run typecheck`, `npm run build`: clean.
- `npm test`: 103 files, 2088 tests pass (developer's 2086 + 2 tester tests).
- `git diff origin/main...HEAD --name-status | grep test`: only `A` (new files); no existing test edited.

## Acceptance criteria
| AC | Evidence | Result |
|---|---|---|
| AC1 lens | views.test.ts (20), views.tester.test.ts (2) | pass |
| AC2 views, one undo history, per-view state | store.views.test.tsx, viewSwitch.test.tsx; browser walk 1 and 4 | pass |
| AC3 Airside editing | store.views.test.tsx; browser walk 2, 3, 6 | pass |
| AC4 ids over whole doc | store.views.test.tsx | pass |
| AC5 clipboard, Issues, deleteCount | store.views.test.tsx, viewSwitch.test.tsx; browser walk 5 | pass |
| AC6 no regressions | full suite, lint, typecheck, build, unedited tests | pass |

All six criteria are covered. Not walked in the browser: OWNER_GUIDE step 7 (Issues panel, needs API) and step 8 (hand-edited J1 file); both covered by unit tests only. Also not walked: splitting a duct at a junction and moving a duct segment (unit-tested only).

## Real-browser walk (headless Chromium via Playwright against `npm run dev` on this branch, scripted; the API was not started)
1. Switching: Water and Airside buttons with aria-pressed; Airside shows only the coil; palette Room / Duct junction / Duct. Zoom+pan in Airside (`translate(-588px,-502px) scale(2)`); Water stayed `translate(0,0) scale(1)`; returning to Airside restored the exact transform. PASS.
2. Placing: Room R1, Duct junction DJ1; JSON has `rooms:[R1]`, `duct_nodes:[DJ1]`. PASS.
3. Duct: D1 `a: C1.out`, `b: R1.in` in `ducts`; `pipes` empty; Water view shows no room or duct. PASS.
4. Undo: room R2 placed in Airside, Ctrl+Z in Water removes it, Ctrl+Shift+Z restores it; ten view switches add no undo step. PASS.
5. Clipboard: Ctrl-click select room+coil, copy, paste in Airside gives only Room R2. Paste in Water: nothing pasted, notice shown and gone after ~6 s. Boiler copied in Water, pasted in Airside: refused with notice. PASS.
6. Delete coil in Airside removes it and its duct; Water view also lacks the coil; Ctrl+Z restores both. PASS.
No page errors.

## Unclear in handoff
- Multi-select needs Ctrl/Cmd-click (Shift-click does not add); OWNER_GUIDE says "select the room and the coil together" without saying how. Ctrl+A does nothing.
