# Test handoff: P3.2-T9 Owner guide and traceability (docs only)

Kanban card: t_6fd64cec. Branch: `wt/t_6fd64cec`. The only file changed outside this folder is `docs/OWNER_GUIDE.md`. No code changed, so there are no new unit tests.

## Setup (exactly as typed, from a fresh clone)

```
git clone https://github.com/jwiens-agent/fluid.git fluid-t9
cd fluid-t9
git fetch origin wt/t_6fd64cec
git checkout wt/t_6fd64cec
git fetch origin main
git branch -f main origin/main
```

## T1. Diff scope (criterion 3)

```
git diff --name-only main...HEAD
```

Expected: only `docs/OWNER_GUIDE.md` and files under `docs/tasks/t_6fd64cec/`. Confirm with `gh pr view <PR> --json headRefOid` that `headRefOid` equals `git rev-parse HEAD`. The PR is Markdown-only, so CI is skipped by design and it has no checks.

## T2. Docs helper (criterion 3)

```
tests/portability/check_docs_vs_workflow.sh
```

Expected: every line `PASS`, exit code 0.

## T3. Follow sections 17 and 18 literally in a real browser (criteria 1 and 2)

Open `docs/OWNER_GUIDE.md`. Do exactly section 17.1 (start the engine API in terminal 1 and the UI in terminal 2, as written), then every numbered step of 17.6 and 17.7 in Chromium. Record each step and its observed result in `docs/tasks/t_6fd64cec/TEST_REPORT.md`. Every step must give the "Expected" result as written; report any step that cannot be followed literally. Points to check on purpose:

- Section 17.1 starts both the API (`cargo run -p fluid-api`) and the UI before the first step that needs Calculate (17.6 step 1).
- 17.3 and 17.6 step 2: a click on the dark area outside the dialog closes it, and focus is on the gear afterwards.
- 17.7: switching units shows the stored values converted and never changes the drawing (step 5; the JSON tab is unchanged by the switch itself).
- 17.5 and 9.1: `localStorage.removeItem('fluid.preferences.v1')` then reload gives the defaults.
- Sections 5, 7.2, 7.3, 8, 9.1, 12: read the new text and check it matches the app (Shift+arrow, delete confirmation, theme in Preferences, the three Phase 3.1/3.2 limits).

## T4. Every file and folder section 18 cites exists on main (criterion 1)

For each backticked path starting `ui/src/`, `docs/tasks/` or `.github/` in sections 18 and 18.1, and each `tester/...` file named after a task folder, check it exists in the clone (`ls <path>`). Expected: none missing. Spot-check that two or three quoted test titles occur in the cited file (`grep -n "<title start>" <file>`). Also check that every SPEC item R15 to R18 (1 to 11) and P3.1-1 to P3.1-3 and P3.2-1 to P3.2-8 has a row in section 18 or 18.1.

## T5. Test count in section 10 (nit fix)

```
cd ui
npm ci
npm test
```

Expected: `Test Files 92 passed (92)`, `Tests 1858 passed (1858)`, matching section 10. (The engine count of 306 is unchanged; `cargo test --workspace` if you want to confirm.)

## Edge cases and failure paths

- The Preferences backdrop closes on click (not only pointer-down): confirm by clicking outside.
- If port 5173 is taken, the guide says to use the address Vite prints.
- Without the engine running, Calculate shows the `Engine not reachable` banner (17.1 says so).

## Acceptance criteria covered

1. Sections 17 and 18 describe or trace every R15 to R18 item and P3.1 / P3.2 criterion with real test files and `docs/tasks/<card>/` folders: T3, T4.
2. Instructions can be followed literally on a fresh clone: T3.
3. Diff touches only `docs/OWNER_GUIDE.md` (plus `docs/tasks/t_6fd64cec/`); the helper passes: T1, T2.

## Round 2 addition
Check the note at the start of 17.6: click the upper or lower part of a component box (not the middle, where a pipe passes through); the Inspector header must read Boiler/Coil. Steps 5, 11, 12 of 17.6 and 2, 3 of 17.7 then match.

## Round 3 (fix round 1 after architect assessment, AC2 re-test)
Changes are in `docs/OWNER_GUIDE.md` only: 17.1 (Close before New drawing), 17.6 steps 5, 12, 14 (Close/reopen the dialog as stated; step 14 now makes a real C1 edit and checks undo), 17.7 step 5 (Close after IP), and live numbers (`2,996 lb/hr`, `6.17 GPM`, `6.165 GPM`).

Setup: `cargo run -p fluid-api` (from this clone), `cd ui && npm ci && npm run dev`, open http://localhost:5173.

Test: walk 17.1, 17.6 steps 1-14 and 17.7 steps 1-5 literally in ONE fresh browser context. Add no closes or reopens that the guide does not state. Count result cards with `.node-result`. Expected: every step gives its stated result (no click is swallowed by the Preferences backdrop). Record each step in `docs/tasks/t_6fd64cec/TEST_REPORT.md`.

Also: `git fetch origin && git branch -f main origin/main` (or confirm local main equals origin/main), then `bash tests/portability/check_docs_vs_workflow.sh` must exit 0. Confirm PR headRefOid equals your final local HEAD and the diff touches only `docs/OWNER_GUIDE.md` and `docs/tasks/t_6fd64cec/`. No CI runs, by design.

## Round 4 (fix round 2, issuecomment-7500661431 changes 1 to 6; docs only)
`docs/OWNER_GUIDE.md`: 17.6 step 14 now ends "Open Preferences: Decimal places is still 2. Set it back to Standard and click Close." 17.7 lead-in says to click Calculate (the reload in 17.6 step 13 cleared results) and then the Inspector tab. 17.7 steps 2 and 3 return to the Inspector tab after the JSON check. Step 4 uses `-5` (typing `130` would store 13 C on the way); step 5 says the invalid `-5` is dropped.

Test (change 7, AC2): in ONE fresh Chromium context walk 17.1, 17.6 steps 1-14 and 17.7 steps 1-5 literally. Type every value key by key (`pressSequentially`, or `keyboard.type` after select-all), never `fill()`. The script may click a tab, Close, the gear or Calculate ONLY where the guide says so; any extra action is a FAIL of the guide. In `TEST_REPORT.md` list every script action next to the guide sentence that requires it. Count result cards with `.node-result`. Record the 17.7.5 IP values (expected B1 `176`, C1 dT `18`). Then `git fetch origin && git branch -f main origin/main` and `bash tests/portability/check_docs_vs_workflow.sh` (exit 0). Confirm PR headRefOid equals final local HEAD and the diff touches only `docs/OWNER_GUIDE.md` and `docs/tasks/t_6fd64cec/`. No CI, by design.

## Round 5 (tester finding on 17.7 step 5; docs only)
17.7 step 5 now says to select coil C1 (upper or lower part of its box) before reading its dT `18`. Re-walk in a fresh context from 17.1 through 17.7 step 5, key by key; selecting C1 is now a stated action. Then run the docs helper with local main = origin/main.

## Round 3 (final): re-walk after PR #67 and PR #68

Head is the merge of `origin/main` (c16f0c5) into e8eb012. Docs only.

- Fresh clone setup as above, then `git checkout wt/t_6fd64cec`; start API and UI from that head.
- Walk 17.1, 17.6 steps 1 to 14 and the 17.7 lead-in to step 5 literally in ONE fresh Chromium context. Type key by key (never `fill()`). Do no tab, Close, gear or Calculate action the guide does not state. Select components by clicking the **centre** of their box; the Inspector header must read Boiler or Coil.
- 17.7 steps 2 to 4: press Enter after each typed value. Step 4 (`-5` + Enter) must show `Must be between 0 and 121.1 °C.`, Calculate greyed, stored value unchanged. Run step 4 twice: as written, and as a control deleting with Backspace before typing `-5`. Step 5 must show B1 `176` and C1 dT `18` both times.
- Section 4.2 "How typed values are saved" must match README "Editing values in the Inspector". Section 18 intro lists `docs/tasks/t_ab29f549/` (PR #67) and `docs/tasks/t_67a784a1/` (PR #68).
- Counts: `cd ui; npm test` gives 1858 tests, 92 files (section 10, P3.2-8 row, `docs/tasks/t_6fd64cec/OWNER_GUIDE.md`).
- Map every script action to the guide sentence that requires it in TEST_REPORT.md.
- Run `git branch -f main origin/main` then `tests/portability/check_docs_vs_workflow.sh`: 0 FAIL. Confirm `headRefOid` equals local HEAD and `git diff --name-only origin/main...HEAD` lists only `docs/OWNER_GUIDE.md` and `docs/tasks/t_6fd64cec/**`.
