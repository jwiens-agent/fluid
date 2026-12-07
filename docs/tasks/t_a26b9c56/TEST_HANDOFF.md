# Test handoff: P3.2-T3 Preferences dialog, gear, Ctrl/Cmd+, and toolbar Show results (t_a26b9c56)

Branch `feat/p3-2-t3-prefs-dialog` (worktree branch `wt/t_a26b9c56`), based on main 25d78b4. Push fixes with `git push origin HEAD:feat/p3-2-t3-prefs-dialog`. `portability (macos)` is ignored by owner decision; the final head needs green `ci` and `portability (windows)`.

## Setup
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
npm run dev        # then open the printed URL in Chromium
```
Full suite: `npm test` expects **77 files, 1641 tests passed** (includes the new `src/prefs/dialog.test.tsx` and `resultsToggle.test.tsx`; the 1.5k+ older tests are unedited).

## Automated cases (jsdom)
| # | What | Covers |
|---|---|---|
| 1 | gear opens modal dialog "Preferences", `aria-modal=true`, focus on "Result text size" | AC1 |
| 2 | Ctrl+, and Meta+, open it, even with Inspector Name field focused; `preventDefault` called | AC1 |
| 3 | Esc, Close, backdrop click close and focus the gear; click inside does not close | AC1 |
| 4 | Tab wraps last->first, Shift+Tab first->last | AC1 |
| 5 | Delete, ArrowRight, Ctrl+Z/X/V with focus in the dialog leave doc/selection/tool/history unchanged; Esc closes only the dialog; `isEditableTarget` true inside `[aria-modal]` | AC2 |
| 6 | every 45.4 control writes its preference; N select disabled while Confirm large deletes is off; layout picker reaches all 12 layouts | AC3 |
| 7 | Show results toolbar button vs. dialog checkbox, and both theme groups, agree after changes on either side | AC4 |
| 8 | Reset to defaults restores all prefs and theme `system`; dialog stays open with focus on Reset | AC5 |
| 9 | doc, revision, history unchanged; `fluid.drawing.v2` never written | AC6 |
| 10 | (round 1 fix) after `user.click` on the Preferences heading / Display legend: active element is the dialog; Ctrl+Z and Meta+Z leave components (1) and history unchanged; Shift+Tab -> Close, Tab -> first control; Esc closes and focuses the gear | AC1, AC2 |

## Manual cases in Chromium (AC8, P3.2-1 and P3.2-4) - both light and dark themes
1. Click the gear (last toolbar item, tooltip "Preferences (Ctrl+,)"): dialog opens, focus on "Result text size". Close with Esc: focus returns to the gear.
2. Press Ctrl+, (Cmd+, on Mac): opens. Repeat from inside the Inspector Name field: opens, browser does not open its own settings.
3. Close with the Close button, then with a click on the dark area outside the dialog; a click inside the dialog must not close. After each, focus is on the gear.
4. Tab through all controls: focus wraps from Close to the first control and Shift+Tab goes back; focus never reaches the toolbar or canvas.
5. Toggle theme in the dialog: toolbar theme switch follows; toggle in the toolbar: dialog follows. Dialog stays readable in light and dark (screenshot each).
6. Toolbar "Show results" button and dialog "Show results" checkbox always match, either direction.
7. Change several settings, reload: settings persist (localStorage `fluid.preferences.v1`). "Reset to defaults" restores all, theme becomes System, dialog stays open.
8. With a component drawn: open the JSON tab before and after changing settings: identical. Undo history unchanged (Undo still undoes the last drawing edit, not a preference).
9. After clicking toolbar "Show results", press Ctrl+Z / Delete on the canvas: shortcuts still work.
10. At 1280 px width every toolbar control is visible and clickable; at 1280 x 720 the dialog fits or scrolls.
11. (round 1 fix) Real mouse: click the dialog heading and the "Display" legend. Focus stays inside the dialog; Esc closes and focus returns to the gear; Tab and Shift+Tab stay inside; with a drawn component, Ctrl+Z and Meta+Z change nothing (component count and history unchanged).
Interim note: Show results, text sizes, units, grid etc. store values that later cards (T4-T8) apply; they have no visible canvas effect yet. Not a defect.

Screenshots go under `docs/tasks/t_a26b9c56/tester/`.

## Edge cases
- Corrupt `fluid.preferences.v1` in localStorage: defaults load (covered by P3.2-T1 tests).
- Ctrl+Shift+, or Alt+Ctrl+, must not open the dialog.
