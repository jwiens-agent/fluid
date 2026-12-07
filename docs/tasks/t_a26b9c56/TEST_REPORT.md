# Test report: P3.2-T3 (card t_a26b9c56), PR #58

Re-test round 2. Developer head 291aab8 (backdrop now closes on click). Round 1 (9a8503f) failed on outside-click focus; re-run on a fresh dev server (port 5240) now has 0 failures. Tester files only: `docs/tasks/t_a26b9c56/tester/` and this report. No application code changed.

**Verdict: PASS** (round 2): Chromium script 0 failures in Light and Dark; lint, typecheck clean; full suite 1641 passed (77 files).

## Commands
- `cd ui && npm run lint && npm run typecheck && npm test`: lint clean, typecheck clean, full suite **1641 passed (77 files)**, matches handoff. (Developer's jsdom tests dialog.test.tsx / resultsToggle.test.tsx are included.)
- `npm run dev -- --port 5231 --host 127.0.0.1`, then `NODE_PATH=/tmp/pw/node_modules node docs/tasks/t_a26b9c56/tester/prefs-browser.js` (Playwright, headless Chromium, 1280x720, Light and Dark, drawing `ac5-layouts.json`). Raw results: `tester/prefs-browser-results.json`.

## Real-Chromium cases (each run in Light and Dark)
| Case | Result |
|---|---|
| Gear opens dialog; focus lands inside it | PASS |
| Ctrl+, opens; also from Inspector input | PASS |
| Ctrl+Shift+, does not open | PASS |
| Esc closes, focus returns to gear | PASS |
| Close button closes, focus returns to gear | PASS |
| Click inside dialog does not close | PASS |
| Click outside (backdrop) closes | PASS |
| **Click outside: focus returns to gear** | PASS in round 2 (activeElement is the gear BUTTON; round 1 was BODY) |
| Focus trap: 40 Tab and 40 Shift+Tab never leave dialog | PASS |
| Dialog theme switch -> toolbar follows; toolbar -> dialog follows | PASS |
| Dialog "Show results" checkbox <-> toolbar button agree both ways | PASS |
| Settings persist across reload (incl. theme) | PASS |
| Reset to defaults: all prefs default, theme System, dialog stays open | PASS |
| Drawing JSON identical before/after all pref changes | PASS |
| Ctrl+Z after pref changes undoes the drawing delete (no pref in history) | PASS |
| Delete and Ctrl+Z work after clicking toolbar Show results | PASS |
| Dialog readable in both themes | PASS (screenshots `dialog-light.png`, `dialog-dark.png`, `dialog-changed-*`, `dialog-reset-*`, `app-*`) |

## Defect (round 1, FIXED in 291aab8 by closing on click; re-verified in Chromium)
Handoff case 3 / card: "Esc, Close and a click outside all close it ... focus returns to the gear when it closes."
Repro: open dialog (gear or Ctrl+,), mouse-click the dark area outside the dialog. Dialog closes, but `document.activeElement` is `<body>`, not the gear. Cause (inferred from `PreferencesDialog.tsx`): the backdrop closes on `onPointerDown`; `close()` focuses the gear, then the browser's default mousedown action runs on the now-removed target and moves focus to body. jsdom cannot show this, which is why the unit test passes. A fix is to close on `click`/`pointerup`, or to `preventDefault()` on the backdrop's mousedown/pointerdown, or to refocus after the event. Keyboard users and Esc/Close are unaffected.

## Acceptance criteria coverage
All handoff AC1-AC6 are covered by the developer's jsdom cases; AC8 (Chromium) is covered by the script above. The only uncovered/failing behaviour is the focus-return-after-outside-click, which the jsdom test (case 3) asserts only for a synthetic pointerdown.

## Handoff notes
Handoff was followable. Ctrl+, pressed before the app has mounted does nothing (expected). Hidden-by-backdrop toolbar buttons cannot be clicked while open, so the "toolbar theme -> dialog" and "toolbar Show results -> dialog" directions were driven via element `.click()`.

## CI
See the card verdict: `ci` and `portability (windows)` on the final head (macOS ignored per owner).
