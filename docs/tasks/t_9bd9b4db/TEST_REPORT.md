# TEST_REPORT: P3-T10 Owner guide and traceability (docs only)

Card t_9bd9b4db, PR #50, developer commit 5180d97. Verdict: **PASS**.

## Method
Fresh clone of the PR branch (`git clone`, `git checkout docs/p3-t10-owner-guide`, `npm ci`, `cargo build -p fluid-api`), real Rust engine (`target/debug/fluid-api` on :8080), Vite on :5173, headless Chromium (Playwright). Section 15 of `docs/OWNER_GUIDE.md` was followed literally by `tester/walkthrough.py` (Open file… through the real file input, real mouse and key events, the real Calculate round trip). Section 15.2's table and every reference of section 16 were checked by `tester/static_checks.py`.

Commands:
```
cd <clone> && target/debug/fluid-api            # engine
cd <clone>/ui && npx vite --port 5173 --strictPort --host 127.0.0.1
REPO=<clone> python3 docs/tasks/t_9bd9b4db/tester/walkthrough.py    # 64/64 passed
REPO=<clone> python3 docs/tasks/t_9bd9b4db/tester/static_checks.py  # see below
bash tests/portability/check_docs_vs_workflow.sh                    # 25 PASS, no FAIL, exit 0
cd ui && npm test                                                   # 72 files, 1501 passed
cargo test --workspace                                              # 306 passed, 0 failed
git diff --name-only origin/main                                    # scope
```

## Cases (handoff numbering)
| # | Case | Result |
|---|---|---|
| 1 | 15.1 steps 1 to 7 on `ac5-bent.json`: thick halo and pipe in Inspector; `3 objects selected`; drag moves coil and both segments, highlights stay, pipes stay orthogonal; one undo restores exactly; click narrows to only the coil; Shift+click removes a segment; Right twice moves two vertical segments one square per press, undo twice returns them; Right on a horizontal segment is a no-op (no notice, no undo entry), Up moves it; Esc mid-drag changes nothing and adds no undo step | PASS (21 checks) |
| 2 | 15.2 steps 1 to 6: `all-layouts.json` has 12 distinct layouts, 24 triangles, 24 pipes, triangles visible in dark and light; ghost shows two right-pointing triangles and the placed boiler matches; Switch unticked, Opposite sides and Horizontal selected; Same side shows 4 pictures, Left selected; each side picture stores that side | PASS (15 checks) |
| 3 | 15.2 table of 12 spots against the app's own `spotOffset` (all 6 sides, switched and unswitched) | PASS (14 checks) |
| 4 | 15.3 steps 1 to 4: notice is exactly `Connector layout changed: 1 pipe section removed.`; one-segment pipe removed whole; one undo restores both; Switch keeps the pipe attached, no notice, triangles swap; pipe Ends row shows `B1 in ↔ C1 in` | PASS (9 checks) |
| 5 | 15.4 steps 1 to 5: `3 coils selected`, dT shared, Load empty with `mixed`; one edit changes all and one undo restores; `0` gives `Must be greater than 0.` and Calculate disabled, `25` clears it; Switch applies to all three and one undo reverts; boiler + coil gives `2 objects selected` with colour and Delete only | PASS (9 checks) |
| 6 | 15.5: reload returns the identical drawing; Save to file, New drawing, Open file gives an identical JSON tab (9500 chars) and a file equal to the example; copy and paste keeps layouts; Calculate on `ac5-layouts.json` shows the real engine's AC5 numbers (8,154 lb/hr and 16.78 GPM boiler, C1 2,996 and 6.17, C2 2,662 and 5.48, C3 2,495 and 5.13, return 164.7 F), matching the section 5 table to its stated tolerance | PASS |
| 7 | 15.6 contains Q-P3-1 to Q-P3-5, the Phase 2 build limit, the bottom-connector result-card limit and the same-side corner limit (read) | PASS |
| 8 | Section 16: rows P3-1 to P3-8 present in order; 30 cited paths exist; all 29 quoted test titles and Rust function names are found in the cited files; the 9 card ids all have `docs/tasks/<card>/` with TEST_HANDOFF, TEST_REPORT and OWNER_GUIDE (this card's TEST_REPORT is this file); cited `tester/` scripts exist | PASS (the only static "fail" before this file existed was this card's own missing TEST_REPORT) |
| 9 | `check_docs_vs_workflow.sh` | PASS: 25 PASS lines, no FAIL, exit 0 |
| 10 | Scope: only `docs/OWNER_GUIDE.md` and files under `docs/tasks/t_9bd9b4db/` changed; README.md and all code untouched | PASS |

Full suite (no code changed): UI 72 files, **1501 passed**; engine **306 passed, 0 failed**. Both match the numbers the guide states in section 10. No CI run is expected (Markdown-only PR); the gate is this walk-through plus the docs check.

## Uncovered criteria
None. P3-1 to P3-7 are covered by the section 15 walk-through steps and the section 16 test references (existence checked, and the suites pass); P3-8 (guide updated) is covered by cases 1 to 10.

## Observations (non-blocking, nothing failed)
1. 15.3 step 2/3 and 15.4 step 4 say "undo" after clicking the Switch checkbox. Ctrl/Cmd+Z does nothing while the checkbox keeps focus (shortcuts need canvas focus, as section 7.3 already says). A reader following 15.4 step 4 literally may think undo is broken; clicking the canvas first works. A one-line reminder would help.
2. 15.1 uses Open file…, which always asks `Replace the current drawing with <file>?` even on an empty canvas; the guide covers this in section 9 but not in 15.1, so the reader needs to click OK.
3. Open file… is itself an undo step (section 12 says so), so an extra Ctrl+Z after the steps in 15.1 returns to the empty drawing.
4. Test scripts here need Playwright and Chromium; the paths in the script header are for this sandbox (`CHROME` overrides).

Handoff accuracy: the handoff matched the guide; the Setup block's `main-check` branch lines are unnecessary for a plain clone but harmless.

Files: `tester/walkthrough.py`, `tester/static_checks.py`, `tester/results.json`, `tester/static_results.json`, `tester/shots/*.png`.
