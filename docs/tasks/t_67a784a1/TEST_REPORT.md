# TEST_REPORT: Inspector fields save on Enter or blur (t_67a784a1)

Tested head: developer commit 0838a28 plus this report and tester evidence only (no application code changed).

## Automated (ui/)
| Command | Result |
|---|---|
| `npm ci` | ok |
| `npm run lint` | clean |
| `npm run typecheck` | clean |
| `npm test` (full suite) | 1858 tests passed (92 files), includes `src/inspector/commitOnEnterBlur.test.tsx` (35 tests, developer-written, userEvent key-by-key) |
| `npm run build` | ok |

The developer's new test file covers every item the card lists (130 / backspace 80, Enter, blur by canvas, toolbar and Tab, selecting another object, Esc, invalid draft on blur, Calculate with pending draft, one undo step, no entry for an unchanged value, SI, multi-edit). 22 edited existing tests: each only adds a blur before asserting the stored value (as listed in TEST_HANDOFF.md). I did not find an edit that weakens an assertion.

## Real Chromium (Playwright, key-by-key `keyboard.type`, never `fill()`), `ac5-parallel-coils.json`
Engine API: `cargo run -p fluid-api` (127.0.0.1:8080, from this worktree). UI: `npm run dev` (localhost:5173). Stored value is read from the autosave in localStorage (`fluid.drawing.v2`), because switching to the JSON tab would itself blur the field. Script: `tester/browser_checks.py` (run as `python3 browser_checks.py IP SI`), log `tester/run1.log`, screenshots `tester/*.png`. 60 checks, 60 PASS, 0 FAIL (30 in IP, 30 in SI).

Per unit (IP uses 300 invalid / 150 valid; SI uses 130 °C invalid / 65 °C valid, stored as 149 F):
| Case | IP | SI |
|---|---|---|
| Type invalid value into B1 supply temp: nothing stored while typing | PASS | PASS |
| Tab away: message `Must be between 32 and 250 F.` / `Must be between 0 and 121.1 °C.` shows, draft kept, stored 180 kept, Calculate disabled | PASS | PASS |
| Backspace 80 to 8, Esc: reverts to 180 / 82.2222, message cleared, Calculate enabled, B1 stays selected, nothing stored | PASS | PASS |
| Enter commits, focus kept, one Ctrl+Z restores 180 | PASS | PASS |
| Click canvas commits, one Ctrl+Z restores 180 | PASS | PASS |
| Click C1 while B1 draft pending: B1 gets the value, C1 unchanged, one Ctrl+Z restores B1 | PASS | PASS |
| Calculate with pending draft: request body holds the new value, result shows 150.0 F / 65.0 °C | PASS | PASS |
| Re-committing the stored value and focus-then-leave add no undo step | PASS | PASS |
| Multi-edit C1+C2 (Ctrl-click): typing stores nothing, blur stores both, one Ctrl+Z restores both (load stays empty/mixed) | PASS | PASS |

## Observations (not failures)
- Clicking the empty canvas with an INVALID draft deselects the object, so the Inspector (field and message) disappears and the draft is discarded; re-selecting shows the stored value. Criterion 4 ("draft and message stay visible on blur") therefore holds for Tab and other in-panel/toolbar blurs, but cannot hold when the click itself clears the selection. The stored value stays unchanged, so nothing wrong is saved. Consider stating this in the owner guide.
- TEST_HANDOFF says multi-select is by shift-click; in this build it is Ctrl/Cmd-click (shift-click selected only C1).
- A stale fluid-api from an earlier deleted worktree occupied port 8080; I killed it and used this worktree's API.

## Criteria coverage
1 draft only: unit + browser. 2 Enter/blur: both. 3 one undo step / no entry unchanged / SI: both. 4 invalid: both (see observation). 5 Esc: both. 6 other object / Calculate: both. 7 unchanged behaviour: dropdown tests in the unit file and full suite unedited; I did not browser-test dropdowns or Preferences. Uncovered: none besides that browser gap.

## CI
See final verdict on the card (checks recorded after the push).
