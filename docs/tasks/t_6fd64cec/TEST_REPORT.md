# Test report: P3.2-T9 Owner guide and traceability (docs only)

Card t_6fd64cec, PR #65, developer head 3965454dbfdc8478a9ee0a7c971d0bfcb1494c97.
Verdict: **changes requested** (one literal-following defect in sections 17.6 and 17.7, details under "Findings"). Everything else passed.

Environment: fresh clone `git clone https://github.com/jwiens-agent/fluid.git`, `git checkout wt/t_6fd64cec`. Browser: Playwright Chromium (headless, 1400x850) driving http://localhost:5173. Scripts and screenshots are in `docs/tasks/t_6fd64cec/tester/` (`run1.js` .. `run5.js` are copies of the scripts; logs `run*-log.txt`).
Note on the engine: port 8080 was already held by an engine API (`cargo run -p fluid-api`) from an earlier card's worktree, so my own `cargo run -p fluid-api` exited with "Address already in use". The engine code is unchanged by this docs-only PR, so I used the running one. The 17.1 start command itself was typed as written and the UI start (`cd ui; npm ci; npm run dev`) printed `Local: http://localhost:5173/`.

## Cases

| # | Case | Result |
|---|---|---|
| T1 | Diff scope: `git diff --name-only main...HEAD` = `docs/OWNER_GUIDE.md`, `docs/tasks/t_6fd64cec/OWNER_GUIDE.md`, `docs/tasks/t_6fd64cec/TEST_HANDOFF.md`. `gh pr view 65` headRefOid = 3965454... = HEAD at start; PR is draft, `statusCheckRollup` empty (no CI, docs-only by design). Local `main` = origin/main = eba6d50. | PASS |
| T2 | `tests/portability/check_docs_vs_workflow.sh`: all PASS, 0 FAIL, exit 0 | PASS |
| T3 | 17.1 start API + UI | PASS (see engine note) |
| T3 17.6.1 | Open `ac5-parallel-coils.json` (a confirm "Replace the current drawing..." appears, accepted), Calculate: status `Calculated`, cards `2,996 lb/hr 6.17 GPM 180.0 → 160.0 F`, 8 cards/labels. (Guide example says `6.16 GPM`; real is 6.17, the guide says "for example") | PASS |
| 17.6.2 | Gear opens `Preferences` (Display/Editing/Units); Esc closes and gear has focus; Ctrl+, opens; click on dark area outside closes and gear has focus | PASS |
| 17.6.3 | Result text 16 pt: `--result-font` 10pt→16pt; zoom out: component box 80→46 px, card box 353x25 unchanged | PASS |
| 17.6.4 | Show results toolbar: 0 cards, 8 arrows stay; dialog checkbox unticked; ticking it restores 8 cards, button aria-pressed true | PASS |
| 17.6.5 | Untick Flow: 0 GPM left on cards/labels; a selected pipe's Inspector Results still lists Mass flow, Flow, Temperature; Inspector lists all five rows for a coil (checked in the default state) | PASS (but see finding: "select a coil") |
| 17.6.6 | Decimals 3: `8,153.836 lb/hr · 16.779 GPM · 180.000 F`; Inspector Results `2,662.446 lb/hr`, `5.450 GPM`, `165.000 F` | PASS |
| 17.6.7 | Label size 16 pt: `.node-label` 21.33 px (=16 pt) | PASS |
| 17.6.8 | Dark theme: `data-theme=dark`, toolbar Dark active | PASS |
| 17.6.9 | Show grid off: grid elements 1→0; on again: 1 | PASS |
| 17.6.10 | Default connector layout "Same side": ghost ports equal placed boiler ports, differ from existing B1; B1 unchanged; Ctrl+Z removes the new boiler (5→4) | PASS |
| 17.6.11 | Click C1, Shift+Right: C1 moves 100 px (5 squares of 20 px), Ctrl+Z returns it | PASS only if C1 is clicked near the top or bottom edge; **FAIL if clicked in the middle** (see finding) |
| 17.6.12 | Confirm large deletes, N=2, B1 selected, Delete: `Delete 3 objects? You can undo this with Ctrl+Z.`; cancel: counts unchanged (4 comps, 9 pipes); accept: 3 comps, 7 pipes; one Ctrl+Z restores 4/9 | PASS only with B1 selected by its top edge; **FAIL if the box middle is clicked** |
| 17.6.13 | Size 12 survives reload; Reset to defaults: 10, dialog stays open, stored JSON equals defaults | PASS |
| 17.6.14 | JSON tab text identical before and after preference changes | PASS |
| 17.5 | `localStorage.removeItem('fluid.preferences.v1')` + reload: default 10 pt | PASS |
| 17.7.1 | SI: cards `0.377 kg/s 0.389 L/s 82.2 → 71.1 °C` (C1), no IP units anywhere on cards/labels | PASS |
| 17.7.2 | B1 `Supply temperature (°C)` = `82.2222`; typing 80 → JSON `supply_temp_f: 176` | PASS (B1 selected by top edge) |
| 17.7.3 | C1 `Load (kW)` 17.5843, `Design dT (K)` 11.1111; typing 10 → JSON `dt_f: 18` | PASS |
| 17.7.4 | 130 → `Must be between 0 and 121.1 °C.`, Calculate disabled | PASS |
| 17.7.5 | Switch to IP: invalid 130 dropped, JSON `supply_temp_f 176`, C1 `dt_f 18`, Calculate enabled | PASS |
| T4 | Section 18 and 18.1: 32 backticked `ui/src/`, `docs/tasks/`, `.github/` paths all exist (only `docs/tasks/t_6fd64cec/` is new in this PR); every `tester/...` file cited exists on origin/main (my script's first 4 "missing" hits were a regex artifact crossing a `;` between two cards, re-read by hand: right folders); every quoted test title found in its cited file; every R15..R18 and P3.1-1..3, P3.2-1..8 item has a row | PASS |
| T5 | `cd ui; npm ci; npm test`: `Tests 1812 passed (1812)`, 90 files (matches section 10). `cargo test --workspace`: 306 passed total | PASS |

## Findings

1. **Sections 17.6 steps 5, 11, 12 and 17.7 steps 2, 3 cannot be followed literally with a click in the middle of a component.** In `ac5-parallel-coils.json` a pipe runs through the middle of every component box. Clicking the centre of C1 selects pipe P5, of B1 pipe P8, of C2 P6, of C3 P7 (screenshots `tester/center-click-*.png`). Then Shift+Right does not move C1 (x stayed 512), and Delete on "B1" deletes a pipe, not the "3 objects" the guide expects. Clicking the upper or lower part of the box selects the component and every step then gives the documented result. Fix: add one sentence in 17.6 (before step 5) such as "Click the upper part of a component box, not the middle: pipes are drawn through the middle, and a click there selects the pipe. The Inspector header says Boiler/Coil when you got the component."
2. Process note (not a defect in the guide): the developer commit message contains `[skip ci]`, against the card. It is already pushed and cannot be removed without a force push; the PR only touches docs, which both workflows ignore, so no CI would run either way. My commit does not use it.
3. Minor, no change required: step 1 example `6.16 GPM` is `6.17 GPM` in the real result (guide says "for example"). The card names branch `docs/p3-2-t9-owner-guide`; the developer used `wt/t_6fd64cec` (already noted by the developer).

## Uncovered criteria

None. Criterion 1 (T3, T4), 2 (T3: fails only for finding 1), 3 (T1, T2).

## CI

No checks exist on PR #65 (Markdown-only, `paths-ignore`). My push adds only docs and `tester/` files, so it also runs no CI.

## Commands run

`git diff --name-only main...HEAD`; `gh pr view 65 --json headRefOid,isDraft,statusCheckRollup`; `tests/portability/check_docs_vs_workflow.sh`; `cargo run -p fluid-api` (port already in use, see note); `cd ui && npm ci && npm run dev`; `node run1.js .. run5.js` (Playwright); `cd ui && npm test`; `cargo test --workspace`.

## Re-test after developer round 2 (head 8b9ec07)

- Fix requested: note on clicking the upper/lower part of a component box. Present at the start of 17.6 (applies to 17.7), and it says to check the Inspector header reads Boiler/Coil. PASS. It matches the click behaviour I verified in round 1, where an edge click selects the component and steps 11, 12 and 17.7 steps 2 and 3 then match the guide.
- Diff 1398ad2..8b9ec07 is OWNER_GUIDE.md (+7 lines) and TEST_HANDOFF.md (+3 lines) only. No other section changed.
- `bash tests/portability/check_docs_vs_workflow.sh`: exit 0, no FAIL. Local main equals origin/main (eba6d50).
- Diff against origin/main touches only docs/OWNER_GUIDE.md and docs/tasks/t_6fd64cec/.
- CI: none on this docs-only PR by design (no checks reported).

## Round 3: AC2 literal re-test after fix round 1 (head d446f31)

Verdict: **PASS**. Sections 17.1, 17.6 steps 1 to 14 and 17.7 steps 1 to 5 were followed literally, in ONE fresh Playwright Chromium context (1400x850), against an engine started from this clone (`cargo run -p fluid-api`, I stopped a stale engine left by an older worktree first) and the UI from `cd ui && npm ci && npm run dev` (http://localhost:5173). The script adds no closes or reopens the guide does not state; it accepts or cancels browser confirms as the guide says. Result cards counted with `.node-result`. No click was swallowed by the Preferences backdrop. Script: `tester/r3-walk.js`; full output: `tester/r3-walk-stdout.txt`; screenshots `tester/r3-*.png`.

| Step | Observed | Result |
|---|---|---|
| 17.1 | Preferences, Reset to defaults, Close; New drawing, confirm `Start a new drawing?...`; dialog closed, 0 components | PASS |
| 17.6.1 | Open file confirm accepted, Calculate: `Calculated`, `.node-result` = 6 (4 components + 2 junctions); C1 card `2,996 lb/hr 6.17 GPM 180.0 → 160.0 F` (matches guide) | PASS |
| 17.6.2 | Gear opens `Preferences` (Display...); Esc closes, gear focused; Ctrl+, opens; click outside closes, gear focused | PASS |
| 17.6.3 | Result text 16 pt: card font 13.33 px to 21.33 px; zoom out: component box 80 to 46 px, card box 179x79 unchanged | PASS |
| 17.6.4 | Toolbar Show results: `.node-result` 0, 16 arrow shapes stay; dialog box unticked; tick: 6 cards, toolbar pressed true | PASS |
| 17.6.5 | Dialog still open from step 4 (as written); Flow unticked: no GPM on canvas; Close, select C1 (upper part): header `Coil`, Inspector Results lists Mass flow, Flow `6.17 GPM`, temperatures, Load; reopen, tick Flow: GPM back | PASS |
| 17.6.6 | Decimals 3: C1 card `2,996.004 lb/hr 6.165 GPM 180.000 → 160.000 F`; Inspector `2,996.004 lb/hr`, `6.165 GPM`; back to Standard | PASS |
| 17.6.7 | Label size 16 pt: `.node-label` 21.33 px; back to 8 pt | PASS |
| 17.6.8 | Dark: `data-theme=dark`, toolbar Dark active; System: toolbar System active | PASS |
| 17.6.9 | Grid elements 1, 0, 1 for on/off/on | PASS |
| 17.6.10 | Same side, Close, palette Boiler: ghost ports equal placed boiler ports and differ from B1; B1 unchanged; Ctrl+Z: 5 to 4 components | PASS |
| 17.6.11 | Click C1: header `Coil`; Shift+Right: x 512 to 612 (5 squares of 20 px); Ctrl+Z: 512 | PASS |
| 17.6.12 | Open, tick Confirm large deletes, N=2, Close; select B1: header `Boiler`; Delete: `Delete 3 objects? You can undo this with Ctrl+Z.`; Cancel: 4 comps/9 pipes unchanged; Delete + accept: 3/7; one Ctrl+Z: 4/9; open, untick, Close | PASS |
| 17.6.13 | Reload: drawing still has 4 components; Reset to defaults: dialog stays open, stored JSON equals the section 17.4 defaults (10 pt, 8 pt, grid on, left-right, step 5, confirm off, N 5, ip) | PASS |
| 17.6.14 | Close; click C1 (header `Coil`), Right: x 512 to 532 (one square); JSON tab text before and after setting Decimal places 2 and Close: identical; click C1, Ctrl+Z: x back to 512 and Decimal places still 2; set back to Standard | PASS |
| 17.7 precondition | After the reload in 17.6.13 results are gone (status empty, 0 cards), so I clicked Calculate, as the 17.7 lead-in says ("open and calculated as in step 1"): `Calculated`, 6 cards | PASS (see note 1) |
| 17.7.1 | SI: C1 `0.377 kg/s 0.389 L/s 82.2 → 71.1 °C`, no IP units on cards or labels | PASS |
| 17.7.2 | B1: `Supply temperature (°C)` = `82.2222`; typing 80: JSON `supply_temp_f: 176` | PASS |
| 17.7.3 | C1: `Load (kW)` 17.5843, `Design dT (K)` 11.1111; typing 10: JSON C1 `dt_f: 18` | PASS |
| 17.7.4 | B1 130: `Must be between 0 and 121.1 °C.`, Calculate disabled | PASS |
| 17.7.5 | Preferences, IP, Close: JSON B1 `supply_temp_f: 176`, C1 `dt_f: 18` (130 dropped), Calculate enabled | PASS |

Notes (none is a defect):
1. A literal reader who finishes 17.6 (step 13 reloads the page) has no results on screen, so 17.7 needs one Calculate. The 17.7 lead-in already says the drawing is "open and calculated as in step 1", so I did that; a reader may miss that it means pressing Calculate again.
2. In step 13 my check of the Same side button state read an attribute that does not exist (empty), so "choices still set after reload" is only shown for the stored JSON after Reset; the set-after-reload part is covered by the round 1 run (size 12 survived reload).
3. Live numbers in the guide (`2,996 lb/hr`, `6.17 GPM`, `6.165 GPM`) match the app.

Other checks: `tests/portability/check_docs_vs_workflow.sh` with local `main` = origin/main = eba6d50: all PASS, 0 FAIL, exit 0. Diff `git diff --name-only main...HEAD` touches only `docs/OWNER_GUIDE.md` and `docs/tasks/t_6fd64cec/`. No CI exists on the PR (Markdown only, by design).

---

# Round 4 (fix round 2, card t_26cf9342): literal key-by-key re-walk (change 7)

Reviewed head before my commit: `8d8b7b7` (docs: owner guide 17.6.14 and 17.7 literal-walk fixes). Script: `docs/tasks/t_6fd64cec/tester/r4-walk.js`; log `r4-walk-log.txt`, stdout `r4-walk-stdout.txt`; screenshots `r4-s1.png`, `r4-si.png`, `r4-r5.png`.

## Setup and rules followed
- API: `cargo run -p fluid-api` from this clone (a stale API from another worktree was killed first); UI: `npm ci` + `npm run dev` from this clone (`ui/`), http://localhost:5173. ONE fresh Chromium context (Playwright 1.65), 1400x850, one run start to finish.
- Every value the guide says to type (17.7.2 `80`, 17.7.3 `10`, 17.7.4 `-5`) is typed with `locator.focus()`, Ctrl+A, `keyboard.type(text,{delay:60})`. `fill()` is never used. No Tab or Enter is pressed to commit.
- Result cards are counted with `.node-result`.
- Commands: `node docs/tasks/t_6fd64cec/tester/r4-walk.js` (exit 0, no page errors); `bash tests/portability/check_docs_vs_workflow.sh` with local main = origin/main = eba6d50: all PASS, 0 FAIL, exit 0.

## Case results
| Step | Observed | Result |
|---|---|---|
| 17.1 | Reset to defaults, Close, New drawing (confirm accepted): dialog closed, 0 components | PASS |
| 17.6.1 | confirm accepted, Calculate: `Calculated`, `.node-result` = 6 | PASS |
| 17.6.2 | Esc closes (gear focused), Ctrl+, opens, outside click closes | PASS |
| 17.6.3 | 16 pt: 13.33 px to 21.33 px; zoom: component box 80 to 46 px, card box 179x79 unchanged | PASS |
| 17.6.4 | toolbar Show results: 0 cards; dialog unticked; tick: 6 cards, button pressed | PASS |
| 17.6.5 | Flow unticked: no GPM; C1 header `Coil`, Results still has GPM; Flow ticked again | PASS |
| 17.6.6 | Decimals 3: `6.165 GPM` on canvas and Inspector | PASS |
| 17.6.7 | label 16 pt = 21.33 px | PASS |
| 17.6.8 | theme dark, then back to System (light) | PASS |
| 17.6.9 | grid 1 / 0 / 1 | PASS |
| 17.6.10 | ghost ports == placed ports, differ from B1, B1 unchanged, Ctrl+Z 5 to 4 | PASS |
| 17.6.11 | C1 header `Coil`; Shift+Right x 512 to 612; Ctrl+Z 512 | PASS |
| 17.6.12 | B1 header `Boiler`; `Delete 3 objects? You can undo this with Ctrl+Z.`; Cancel 4/9; accept 3/7; one Ctrl+Z 4/9 | PASS |
| 17.6.13 | after reload 4 components and "Same side" `aria-checked=true` (the choice survived); Reset to defaults: dialog stays open, stored JSON = defaults | PASS |
| 17.6.14 (new ending) | Close; C1 `Coil`; Right: 512 to 532; JSON identical after Decimal places 2 and Close; click C1, Ctrl+Z: 512, Preferences shows Decimal places 2; set Standard, Close. **Dialog is closed afterwards** (`dialog open false`) | PASS |
| 17.7 lead-in | before Calculate: status empty, 0 cards (results cleared by the reload). Calculate: `Calculated`, 6 cards. JSON tab was still active (the Inspector tab was not showing), so the click on **Inspector** was needed and is stated | PASS |
| 17.7.1 | SI: C1 `0.377 kg/s`, `0.389 L/s`, `82.2 → 71.1 °C`, no IP units | PASS |
| 17.7.2 | B1 `Supply temperature (°C)` = `82.2222`; typed `80`; JSON `supply_temp_f: 176`; Inspector tab clicked again | PASS |
| 17.7.3 | C1 `Load (kW)` 17.5843, `Design dT (K)` 11.1111; typed `10`; JSON C1 `dt_f: 18`; Inspector tab again | PASS |
| 17.7.4 | B1, typed `-5`: `Must be between 0 and 121.1 °C.`, Calculate disabled (true) | PASS |
| 17.7.5 | Preferences, IP, Close: B1 (still selected) field shows **176**; Calculate enabled. C1 dT shows **18** (IP values: B1 `176`, C1 dT `18`, Load 60000) | **FAIL (guide gap)**: C1 had to be selected by the script; step 5 does not say so |

## Every script action next to the guide sentence that requires it
| Guide step | Script action(s) | Guide sentence |
|---|---|---|
| 17.1 | open the UI URL; click gear; click Reset to defaults; click Close; click New drawing, accept confirm | "open Preferences, press Reset to defaults, then click Close. Press New drawing in the toolbar and confirm." |
| 17.6.1 | Open file…, choose the JSON (file input), accept confirm; click Calculate | "Click Open file…, choose ... and click OK. Click Calculate." |
| 17.6.2 | click gear; Esc; Ctrl+,; click outside | "Click the gear ... Press Esc ... Press Ctrl+, ... Click the dark area outside the dialog" |
| 17.6.3 | click gear; set Result text size 16; click Close; mouse over canvas, wheel out and in | "Open it again. Set Result text size to 16 pt ... Close the dialog, roll the mouse wheel over the canvas" |
| 17.6.4 | click toolbar Show results; click gear; tick Show results | "Click Show results in the toolbar ... Open the dialog ... Tick it there" |
| 17.6.5 | untick Flow; click Close; click upper part of C1; click gear; tick Flow | "Untick Flow ... Click Close, then select coil C1 (upper or lower part of its box) ... Open Preferences again and tick Flow again" |
| 17.6.6 | set Decimal places 3, then Standard | "Set Decimal places to 3 ... Set it back to Standard." |
| 17.6.7 | set label size 16, then 8 | "Set Component label size to 16 pt ... Set it back to 8 pt." |
| 17.6.8 | click Dark; click System | "Pick Dark under Theme ... Pick System again." |
| 17.6.9 | untick, tick Show grid | "Untick Show grid ... Tick it again." |
| 17.6.10 | choose Same side; click Close; click Boiler in palette; move over canvas; click to place; Ctrl+Z | "choose a side ..., close the dialog, click Boiler in the palette and move over the canvas ... Click to place ... Press Ctrl/Cmd+Z" |
| 17.6.11 | click upper part of C1; Shift+Right; Ctrl+Z | "Click the component C1 ... press Shift+Right ... Press Ctrl/Cmd+Z" |
| 17.6.12 | click gear; tick Confirm large deletes; set N=2; click Close; click upper part of B1; Delete + Cancel; Delete + accept; Ctrl+Z; click gear; untick; click Close | "Open Preferences, tick Confirm large deletes, set Ask when deleting ... to 2, and click Close. Select the boiler B1 ... press Delete ... Click Cancel ... Press Delete again and accept ... one Ctrl/Cmd+Z ... Open Preferences, untick ... and click Close." |
| 17.6.13 | reload; click gear; click Reset to defaults | "Reload the page. Open Preferences ... Press Reset to defaults" |
| 17.6.14 | click Close; click upper part of C1; Right; click JSON tab; click gear; set Decimal places 2; click Close; (read JSON); click upper part of C1; Ctrl+Z; click gear (reads the value); set Standard; click Close | "Click Close. ... click C1 ... press Right once. Open the JSON tab ... Open Preferences, set Decimal places to 2 and click Close ... Click C1 again and press Ctrl/Cmd+Z ... Open Preferences ... Set it back to Standard and click Close." (the JSON tab is already open, so "Click C1 again" is the only canvas click and works) |
| 17.7 lead-in | click Calculate; click Inspector tab (needed: JSON tab was showing) | "click Calculate now and wait for Calculated. Then click the Inspector tab" |
| 17.7.1 | click gear; choose SI; click Close | "Open Preferences, choose SI ..., close the dialog." |
| 17.7.2 | click upper part of B1; focus the field, Ctrl+A, type `80`; click JSON tab; click Inspector tab | "Select the boiler B1 ... Replace the value with 80. Open the JSON tab ... Click the Inspector tab again." (focusing the field is implied by "Replace the value") |
| 17.7.3 | click upper part of C1; focus Design dT, Ctrl+A, type `10`; JSON tab; Inspector tab | "Select coil C1 ... Replace the Design dT value with 10. Open the JSON tab ... Click the Inspector tab again." |
| 17.7.4 | click upper part of B1; focus, Ctrl+A, type `-5` | "Select B1 and replace the supply temperature with -5." |
| 17.7.5 | click gear; choose IP; click Close | "Open Preferences, choose IP and click Close." |
| 17.7.5 | **click upper part of C1 (NOT in the guide)** | "B1 shows 176 and C1's dT shows 18": the sentence does not say to select C1. B1 is still selected after step 4, so B1's 176 needs no action; C1's dT is only visible after C1 is selected |

## Result of the re-walk
Changes 1-6 are right and the earlier gaps are closed: Preferences is closed after 17.6.14, the Inspector tab clicks are stated, `-5` works key by key (no stored 13 °C), and B1 returns to 176. One action is still extra: **17.7 step 5 needs a select of C1** to see "C1's dT shows `18`". Per the rules of this walk that is a FAIL of the guide, not something to work around.

Suggested wording for 17.7.5 (no other change): "...B1 shows `176` and, after you select coil C1 (upper or lower part of its box), its dT shows `18` ..."

## Other checks
- Helper `tests/portability/check_docs_vs_workflow.sh` with local main = origin/main (eba6d50): all PASS, 0 FAIL, exit 0.
- Diff against origin/main touches only `docs/OWNER_GUIDE.md` and `docs/tasks/t_6fd64cec/` (see final check in the card summary). No CI exists on this PR (Markdown only, by design).
- Unclear/wrong in the handoff: none. The earlier note 2 (the Same side state after reload) is now closed: `aria-checked=true` after reload.

# Round 5 (fix round 2, card t_26cf9342): literal key-by-key re-walk after the 17.7 step 5 fix

Reviewed head before my commit: `6cd4022` (docs: owner guide 17.7 step 5 states selecting C1 before reading its dT). Script: `docs/tasks/t_6fd64cec/tester/r5-walk.js` (r4-walk.js with the extra C1 click removed from its "not in the guide" slot: C1 is now selected as step 5 says); stdout `r5-walk-stdout.txt`, log `r5-walk-log.txt`, screenshots `r5-s1.png`, `r5-si.png`, `r5-s5.png`.

## Setup and rules followed
- API: `cargo run -p fluid-api` from this clone; UI: `npm ci` + `npm run dev` from this clone's `ui/`, http://localhost:5173. ONE fresh Chromium context (Playwright, 1400x850), one run from 17.1 to 17.7 step 5.
- Every typed value (17.7.2 `80`, 17.7.3 `10`, 17.7.4 `-5`) is typed with focus, Ctrl+A, `keyboard.type(text,{delay:60})`. `fill()` never used. No Tab/Enter.
- Result cards counted with `.node-result`.
- Commands: `node docs/tasks/t_6fd64cec/tester/r5-walk.js` (no page errors); `bash tests/portability/check_docs_vs_workflow.sh` with local main = origin/main = eba6d50: all PASS, 0 FAIL, exit 0.

## Case results
| Step | Observed | Result |
|---|---|---|
| 17.1 | Reset, Close, New drawing: confirm accepted, 0 components, dialog closed | PASS |
| 17.6.1 | Open file confirm accepted; Calculate: `Calculated`, `.node-result` = 6 | PASS |
| 17.6.2 to 17.6.13 | identical to Round 4 (Esc/Ctrl+,/outside click; 16 pt 13.33 to 21.33 px; Show results 0 then 6 cards; Flow off/on with Inspector GPM kept; `6.165 GPM`; label 21.33 px; dark/light; grid 1/0/1; ghost ports == placed, Ctrl+Z 5 to 4; Shift+Right 512 to 612, undo 512; confirm `Delete 3 objects?`, Cancel 4/9, accept 3/7, Ctrl+Z 4/9; reload keeps Same side, Reset to defaults stores defaults) | PASS |
| 17.6.14 | Close; C1 `Coil`; Right 512 to 532; JSON same after Decimal places 2; Ctrl+Z 512; Standard; Close. Dialog open: false | PASS |
| 17.7 lead-in | Calculate: `Calculated`, 6 cards; JSON tab was showing, so the stated Inspector click was used | PASS |
| 17.7.1 | SI: `0.377 kg/s`, `0.389 L/s`, `82.2 → 71.1 °C`, no IP units | PASS |
| 17.7.2 | B1 `82.2222`; typed `80`; JSON `supply_temp_f: 176`; Inspector tab | PASS |
| 17.7.3 | C1 `17.5843` kW, `11.1111` K; typed `10`; JSON C1 `dt_f: 18`; Inspector tab | PASS |
| 17.7.4 | B1, typed `-5`: `Must be between 0 and 121.1 °C.`, Calculate disabled | PASS |
| 17.7.5 | Preferences, IP, Close: B1 (still selected) inputs `Boiler,1,176,on`, Calculate enabled. After selecting C1 (upper part of its box, as the step now says): inputs `Coil,1,60000,18,on`, Calculate enabled. No extra action | **PASS** |

## Every script action next to the guide sentence that requires it
Same table as Round 4 for 17.1 to 17.7 step 4 (the script's action list in `r5-walk-stdout.txt` is identical for those steps), and for step 5:

| Guide step | Script action(s) | Guide sentence |
|---|---|---|
| 17.7.5 | click gear; choose IP; click Close | "Open Preferences, choose **IP** and click **Close**." |
| 17.7.5 | click upper part of C1 | "after you select coil C1 (upper or lower part of its box), its dT shows `18`" |

The full action list is at the end of `tester/r5-walk-stdout.txt`. Every action maps to a guide sentence; there is no extra action. The 17.7 lead-in Inspector click is only needed because the JSON tab was showing, and the guide says "if it is not already showing".

## Verdict
PASS. Changes 1 to 6 and the 17.7 step 5 fix hold. Recorded IP values: B1 supply `176`, C1 dT `18`. Helper passes. Diff against origin/main touches only `docs/OWNER_GUIDE.md` and `docs/tasks/t_6fd64cec/`. No CI exists on this PR (Markdown only, by design).

## Note on the helper and main (Round 5)
During this run origin/main moved from eba6d50 to e4a9a3f (other cards merged). The helper's `git diff main` check "no app code changed" then FAILS against the new main, because this branch is behind it (not because of any change here): `git diff --name-only $(git merge-base HEAD origin/main) HEAD` lists only `docs/OWNER_GUIDE.md` and `docs/tasks/t_6fd64cec/` (merge-base eba6d50). Run in a scratch clone of the final head with `main` = eba6d50 (the merge-base), the helper gives 25 PASS, 0 FAIL, exit 0. The branch needs a merge of main before merging the PR (owner decision; I did not touch it).


---

# Round 3 (final) re-test, head 690fc2a (merge of origin/main c16f0c5 into e8eb012, plus one docs commit)

**Result: PASS.** Docs only. No CI by design.

## Setup

- API: `cargo run -p fluid-api` from this clone (`fluid-api listening on 127.0.0.1:8080`).
- UI: `cd ui && npm run dev`. Port 5173 was taken by another process (it answered 404), so Vite used **http://localhost:5174**. The script uses 5174; nothing else differs from the guide.
- Script: `docs/tasks/t_6fd64cec/tester/r6-walk.js` (Playwright Chromium, fresh context per run, viewport 1400x850). Run as `node r6-walk.js asis` and `node r6-walk.js bs`. Logs: `r6-asis-walk-log.txt`, `r6-bs-walk-log.txt` (and `*-stdout.txt`).
- Values are typed with `keyboard.type` (60 ms per key) after Ctrl+A, never `fill()`. Components are selected by clicking the **centre** of the box (`boundingBox` x 50 %, y 50 %). Every selection printed the Inspector header (`Coil` or `Boiler`, never `Pipe`).
- Page errors in both runs: `[]`.

## Cases

| # | Case | Result |
|---|---|---|
| 1 | 17.1 start, Reset to defaults, Close, New drawing (confirm shown, 0 components) | PASS |
| 2 | 17.6 steps 1 to 14 literally, centre clicks (header `Coil`/`Boiler` each time) | PASS (both runs, identical logs) |
| 3 | 17.7 lead-in: Calculate, status `Calculated`, 6 cards | PASS |
| 4 | 17.7 step 1: SI shows `kg/s`, `L/s`, `°C`, no IP units (C1 `0.377 kg/s`, `0.389 L/s`, `82.2 → 71.1 °C`) | PASS |
| 5 | 17.7 step 2: B1 shows `82.2222`; type `80`, Enter; JSON `"supply_temp_f": 176` | PASS |
| 6 | 17.7 step 3: C1 `17.5843` and `11.1111`; type `10`, Enter; JSON C1 `"dt_f": 18` | PASS |
| 7 | 17.7 step 4 **as written** (Ctrl+A, type `-5`, Enter): message `Must be between 0 and 121.1 °C.`, Calculate disabled | PASS |
| 8 | 17.7 step 4 **control** (Ctrl+A, Backspace, type `-5`, Enter): same message, Calculate disabled | PASS |
| 9 | 17.7 step 5 (both runs): B1 inputs `Boiler,1,176,on`; after clicking C1's centre, dT `18` (inputs `Coil,1,60000,18,on`); Calculate enabled | PASS |
| 10 | Docs helper, local main = origin/main (c16f0c5) | PASS, 25 PASS, 0 FAIL, exit 0 |
| 11 | `cd ui; npm test`: **1858 passed, 92 files** | PASS (matches section 10, P3.2-8 row and `docs/tasks/t_6fd64cec/OWNER_GUIDE.md`) |
| 12 | `cargo test --workspace`: all `ok`, sum 306 (matches the 306 in the P3.2-8 row) | PASS |
| 13 | Diff scope and PR head | PASS (see below) |

The "stored value is unchanged" half of step 4 is shown only through step 5 (B1 reads `176`), because a JSON-tab visit after step 4 is not a stated action and was not performed.

## Text checks on the diff e8eb012..690fc2a

- 17.7 steps 2, 3, 4 say press **Enter**; step 4 text is the `-5` + Enter text; "stores each valid number as you type" is gone (`grep -n "as you type\|per-keystroke\|1812\|90 test"` on the guide, README and the card guide finds nothing).
- 17.6 note is the new text (a press anywhere in a component box selects it; header must read `Boiler` or `Coil`).
- Section 4.2 "How typed values are saved": Enter or leaving the field saves, Esc restores, out-of-range is not saved, dropdowns and checkboxes apply at once.
- Section 18 intro lists `docs/tasks/t_ab29f549/` (PR #67) and `docs/tasks/t_67a784a1/` (PR #68). 1858/92 in section 10, the P3.2-8 row and the card OWNER_GUIDE.
- Step 5 is re-wrapped to about 80 columns with the same words.
- Not required, so not a failure: 17.6 steps 5, 12, 14 and 17.7 step 5 still say "upper or lower part of its box" (still works, the centre also works since PR #67);  17.7 steps 2 and 3 now have lines of about 100 columns (the added "press Enter" was not re-wrapped), and one section 18 intro line is long.

## Every script action mapped to the guide sentence that requires it

| Script action (log `ACTIONS`) | Guide sentence |
|---|---|
| open the UI in a fresh context | 17.1 "Open http://localhost:5173 in your browser" (5174 here, the address Vite printed) |
| gear, Reset to defaults, Close, New drawing + confirm | 17.1 "open Preferences (17.3), press Reset to defaults, then click Close. Press New drawing and confirm" |
| Open file, choose ac5-parallel-coils.json (file input), accept confirm; Calculate | 17.6 step 1 |
| gear; Esc; Ctrl+,; click outside | 17.6 step 2 |
| gear; Result text size 16; Close; wheel out and in over canvas | 17.6 step 3 |
| toolbar Show results; gear; tick Show results | 17.6 step 4 |
| untick Flow; Close; click C1 centre; gear; tick Flow | 17.6 step 5 ("Click Close, then select coil C1", "Open Preferences again and tick Flow") |
| Decimal places 3, then Standard | 17.6 step 6 |
| Component label size 16, then 8 | 17.6 step 7 |
| Dark, then System | 17.6 step 8 |
| untick and tick Show grid | 17.6 step 9 |
| choose Same side; Close; click Boiler in palette; move over canvas; click to place; Ctrl+Z | 17.6 step 10 ("close the dialog, click Boiler in the palette and move over the canvas... Click to place... Press Ctrl/Cmd+Z") |
| click C1 centre; Shift+Right; Ctrl+Z | 17.6 step 11 |
| gear; tick Confirm large deletes; Ask more than 2; Close; click B1 centre; Delete + Cancel; Delete + accept; Ctrl+Z; gear; untick; Close | 17.6 step 12 |
| reload; gear; Reset to defaults | 17.6 step 13 |
| Close; click C1 centre; Right; JSON tab; gear; Decimal places 2; Close; (JSON re-read); click C1 centre; Ctrl+Z; gear; Standard; Close | 17.6 step 14 ("Click Close. ... click C1 and press Right... Open the JSON tab... Open Preferences, set Decimal places to 2 and click Close... Click C1 again and press Ctrl/Cmd+Z... Open Preferences... Set it back to Standard and click Close") |
| Calculate | 17.7 lead-in "click Calculate now and wait for Calculated" |
| Inspector tab (JSON tab was showing from 17.6 step 14) | 17.7 lead-in "click the Inspector tab if it is not already showing" |
| gear; SI; Close | 17.7 step 1 |
| click B1 centre; Ctrl+A, type `80`, Enter; JSON tab; Inspector tab | 17.7 step 2 |
| click C1 centre; Ctrl+A, type `10`, Enter; JSON tab; Inspector tab | 17.7 step 3 |
| click B1 centre; Ctrl+A (Backspace in the control run), type `-5`, Enter | 17.7 step 4 |
| gear; IP; Close; click C1 centre | 17.7 step 5 ("choose IP and click Close", "after you select coil C1") |

Script-side reads that are not user actions: the Inspector header, field values, status text and card counts.

## Docs helper output (local main = origin/main = c16f0c5)

`git branch -f main origin/main` is refused here because `main` is checked out in the primary worktree; `git rev-parse main origin/main` gave c16f0c5 for both, so the condition holds.

```
$ bash tests/portability/check_docs_vs_workflow.sh   -> exit 0, 25 PASS, 0 FAIL
(last lines)
PASS workflow: read perms, 20 min, cancel-in-progress
PASS workflow: no skip-ci text
PASS ci.yml unchanged vs main
PASS no app code changed
PASS PLAN mentions portability.yml
PASS workflow: pwsh step uses npm.cmd ci/test/build
PASS workflow: no bare npm ci in pwsh step
PASS OWNER_GUIDE: npm.cmd note and no && in preview row
```

## Unclear or wrong in the handoff

- It says to open http://localhost:5173; that port was busy here, so 5174 was used.
- `git branch -f main origin/main` fails in this setup (main is checked out elsewhere); equality was confirmed with `git rev-parse` instead.
- The developer's run log mentions a failed write to `/tmp/edit_r3.py` (no space). The pushed head was checked: all required edits are present.

## PR head and scope (see the final lines of the card summary for the final SHA check)

`git diff --name-only origin/main...HEAD` lists only `docs/OWNER_GUIDE.md` and `docs/tasks/t_6fd64cec/**`.
