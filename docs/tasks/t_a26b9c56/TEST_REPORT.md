# Test report: P3.2-T3 (card t_a26b9c56), PR #58

Re-test round 3. Developer head 7a5b748 (modal fix: `tabIndex={-1}` on the dialog, Tab trap by `items.indexOf(activeElement)`, backdrop still closes on click). Tester files only: `docs/tasks/t_a26b9c56/tester/` and this report. No application code changed.

**Verdict: PASS** (round 3): Chromium script 0 failures in Light and Dark (including the new real-mouse regression); lint and typecheck clean; full suite 1643 passed (77 files).

## Commands
- `cd ui && npm run lint && npm run typecheck && npm test`: lint clean, typecheck clean, full suite **1643 passed (77 files)**.
- `npm run dev -- --port 5240 --host 127.0.0.1 --strictPort` (in `ui/`), then `NODE_PATH=/tmp/pw/node_modules node docs/tasks/t_a26b9c56/tester/prefs-browser.js` (Playwright, headless Chromium, 1280x720, Light and Dark, drawing `ac5-layouts.json`; the runner uses port 5240). Raw results: `tester/prefs-browser-results.json`.

## Real-Chromium cases (each run in Light and Dark)
| Case | Result |
|---|---|
| Gear opens dialog; focus lands inside it | PASS |
| Ctrl+, opens; also from Inspector input | PASS |
| Ctrl+Shift+, does not open | PASS |
| Esc closes, focus returns to gear | PASS |
| Close button closes, focus returns to gear | PASS |
| Click inside dialog does not close | PASS |
| Click outside (backdrop click) closes | PASS |
| Click outside: focus returns to gear | PASS (activeElement is the gear BUTTON) |
| Focus trap: 40 Tab and 40 Shift+Tab never leave dialog | PASS |
| Dialog theme switch -> toolbar follows; toolbar -> dialog follows | PASS |
| Dialog "Show results" checkbox <-> toolbar button agree both ways | PASS |
| Settings persist across reload (incl. theme) | PASS |
| Reset to defaults: all prefs default, theme System, dialog stays open | PASS |
| Drawing JSON identical before/after all pref changes | PASS |
| Ctrl+Z after pref changes undoes the drawing delete (no pref in history) | PASS |
| Delete and Ctrl+Z work after clicking toolbar Show results | PASS |
| Dialog readable in both themes | PASS (screenshots in `tester/`) |
| NEW round 3: real mouse click on the "Preferences" heading and on the "Display" legend, active element inside dialog (it is `DIV.prefs-dialog`) | PASS |
| NEW: Ctrl+Z and Meta+Z with nonempty history leave component count unchanged (4), dialog still open | PASS |
| NEW: 12 Tab and 12 Shift+Tab stay inside the dialog | PASS |
| NEW: Shift+Tab goes to Close; Tab goes to the first control | PASS |
| NEW: Esc closes the dialog and focus returns to the gear | PASS |
| NEW: drawing JSON identical after Esc (history unchanged) | PASS |

## Earlier defects (history)
- Round 1: an outside click left focus on `<body>`; fixed in 291aab8 by closing on click, verified in round 2.
- Round 2 (architect): clicking non-control content (heading or legend) moved focus out of the dialog, so Ctrl+Z reached the canvas. Fixed in 7a5b748; verified above in real Chromium.

## Acceptance criteria coverage
All handoff AC1-AC6 are covered by the developer's jsdom cases (including new case 10); AC8 (Chromium, manual case 11 included) is covered by the script above. No uncovered criteria.

## Handoff notes
Handoff was followable. Ctrl+, pressed before the app has mounted does nothing (expected). Hidden-by-backdrop toolbar buttons cannot be clicked while open, so the "toolbar theme -> dialog" and "toolbar Show results -> dialog" directions were driven via element `.click()`. A stale dev server from a deleted worktree was holding port 5240 and had to be stopped before the run; the script paths are now relative to the script file.

## CI
See the card verdict: `ci` and `portability (windows)` on the final head (macOS ignored per owner).
