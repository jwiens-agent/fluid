# V2.1-T11 Test report (tester)

Branch `feat/v2-1-t11-inspector`, PR #91. Developer head 7aff3fb; this report adds tester files only (no application code changed).

## Commands run (all in `ui/`, sandbox)

```
npm ci && npm run lint && npm run typecheck && npm test && npm run build   -> all clean (developer head)
npx vitest run src/inspector/t11.tester                                       -> 2 files, 40 tests pass
npm test (with tester files)                                                  -> Test Files 113 passed, Tests 2285 passed
```
Earlier tests are unedited (`git diff origin/main --stat` shows only new test files).

Live browser: `cargo run -p fluid-api` (127.0.0.1:8080) and `npm run dev` from this branch, driven by headless Chromium (Playwright, typed key by key). The scripts and screenshots are in `docs/tasks/t_4481dc44/browser/` and `docs/tasks/t_4481dc44/*.png`. The sandbox browser tool refused localhost, so I used Playwright from the terminal; the engine replies below are the real `/api/v1/calculate` responses.

## Tester automated tests (`ui/src/inspector/t11.tester.test.ts`, `t11.tester.test.tsx`)

| Case | Result | AC |
|---|---|---|
| IP validation messages for every new field, boundaries accepted (18 cases + boundaries) | pass | 3 |
| SI messages round inward (`-73.1 and 150 °C`, `0 and 121.1 °C`), 20 °C -> 68, 500 L/s -> 500 / L_S_PER_CFM, 1 L/s -> 1 / L_S_PER_GPM | pass | 3, 4, 5 |
| Room mode ops: Transfer drops airflow_cfm, Calculated drops both, User starts empty, same mode no-op, one undo deep-equal, other rooms untouched, setRoomAirflow only in User mode | pass | 10 |
| Coil type: Air side -> Direct load opens duct ends (D1 no `a`, D2 no `b`), routes kept, mode kept; Direct load -> Air side gives 60.6 cooling defaults without max_water_gpm; same type is a no-op; input not mutated | pass | 2 |
| Max water flow: set 15, clear -> deep-equal doc | pass | 5 |
| Airflow field in DOM: typing stores nothing, Enter = 1 undo step, Esc reverts, blur commits | pass | 6, 10 |
| 0 and -1: message, not stored, Calculate disabled | pass | 3, 10 |
| Transfer: no Airflow field, Transfer hint, undo restores; User again empty | pass | 10 |
| Draft typed then mode switched: draft not written | pass | 10 |
| SI Airflow (L/s) 500, Transfer has no field | pass | 4, 10 |
| Two rooms (R1 Calculated, R2 User) -> Transfer together | pass | 7, 10 |
| Max water flow placeholder `2 × nominal = 20 GPM`, hint, set 14.5, clear = deep-equal, 2 undo steps | pass | 5 |
| Water and Airside views render identical Inspector HTML | pass | 1 |

Developer tests (`airside`, `room`, `validation.air`, `maxWaterFlow`, `roomAirflow`) were run unedited and pass; I rely on them for the mocked-fetch Issues case (AC5 last bullet, also seen live below), AC1 one-undo-step and multi-edit of coils (AC7).

## Browser steps (AC 9, 10), real engine

| Step | Result |
|---|---|
| RC-V1 (rc-v1-series-pair.json) Calculate | pass: status ok; stream 5875.52 lb/hr; R2 return (room) temperature 74.8333 F; C1 entering air 74.8333, load 28,000 (shot 01) |
| R2 airflow 1250 + Enter, Calculate | pass: invalid, two `flow_conflict` (R1 on `airflow_mode`, R2 on `airflow_cfm`) with the plan's texts (shot 02; R2's Inspector shows its own, the Calculate response has both) |
| R2 load 6,100, airflow 1313 | pass: ok, one `room_setpoint_missed`, R2 76.3208 F, C1 30,100, numbers still shown (shot 03) |
| R2 load 4,000 and Transfer (RC-V9) | pass: Airflow field gone, Transfer hint shown, Calculate ok with no issue, R2 room temp 74.8333 F (shots 04, 05) |
| R1 Transfer too (RC-V12) | pass: invalid, exactly two `flow_undetermined` (R1, R2) (shot 06) |
| Mode switch empties Airflow | pass: Transfer -> User shows empty field; typed 1313, then Calculated -> User also empty (shot 07) |
| SI step: Airflow 500 L/s, setpoint 20 °C | pass: stores 1059.44 CFM (= 500 / 0.47194744) and 68 F; 0 / -1 give "Must be greater than 0." and Calculate is disabled; `abc` gives "Enter a number."; setpoint 160 °C gives "Must be between -73.1 and 150 °C."; Transfer in SI shows no Airflow (L/s); Calculate ok (shots 14-16) |
| RC-K 110 F, Maximum water flow 14.5 + Enter | pass: placeholder `2 × nominal = 20 GPM`; nothing in storage before Enter, stored after; Calculate gives `coil_capacity_exceeded` "...maximum water flow of 14.50 GPM (set on the coil) it can only heat the air to 109.7 F..." (shot 10); cleared + Enter removes the key, Calculate ok, C1 14.80 GPM (shot 11) |
| Same fields Water and Airside view | pass: identical field list and values (shots 08, 09) |
| Type change with ducts (rc-k-110) | pass: Direct load gives `{direct_load, 10000, 20, heating}`, D1 loses `a`, D2 loses `b`, routes kept; back to Air side gives the 60.6 heating defaults (95 F, 40,000, 4, 1,000, 180, 60); two undos return a document equal to the original (shots 12, 13) |
| New room | pass: select shows Calculated with Calculated / User airflow / Transfer, no Airflow field, stored params only mode, load, setpoint (shot 17) |
| RC-S coil C1 built only through the Inspector (Add Coil, type Air side, mode cooling, typed values, IP) | pass: parameters are deep-equal to `rc-s.json` C1, no `max_water_gpm` (shot 18) |
| Esc reverts | pass (typed 999, Esc, field back to 1250) |

Limits of my browser run (not failures):
- RC-V1 and RC-K were opened from the shared example files (Open file) rather than drawn by hand, because T11 is about the Inspector fields. Only coil C1 of RC-S was built through the Inspector; I did not draw the whole RC-S drawing, Save it and diff the full file. Rooms R1 to R3 of RC-S and the SI repeat of an RC-S coil are covered by the field tests above, not by a Save/compare.
- "Nothing stored before Enter" in the browser was read from localStorage, which is saved with a debounce. The jsdom tests assert it on the store directly and pass.
- The room Inspector's Results still show no "Room temperature" / "Airflow mode" rows (that is T12). I read 74.8 F from the engine response, not from the Inspector.

## Observations on the handoff

- Test case 3 and the guide say ducts keep routes "with open ends"; confirmed.
- Changing the mode of an existing Air side coil (heating to cooling) keeps the other values (180 F EWT, 40,000 BTU/hr); 60.6 defaults apply only on a type change. This matches 60.3 but may surprise a user. Not a defect.
- The handoff lists four thin store actions added to `ui/src/store.ts` outside the 62.1 Files list; they do not collide with T12's list.

## Acceptance criteria coverage

1 (same fields, both views): tester DOM test and developer airside test. 2 (type change): tester ops tests, developer tests, browser. 3 (validation): tester. 4 (SI): tester, browser. 5 (max water flow): tester, developer, browser. 6 (Enter/blur/Esc): tester, developer. 7 (multi-edit): tester (rooms) and developer (coils). 8 (no regressions): full suite 2285 pass, lint, typecheck, build clean; CI below. 9 and 10: browser table above. No uncovered criterion.

## CI

See the verdict comment on the card; the final job conclusions are quoted there (`ci`, `portability (windows)`; `portability (macos)` ignored per the owner).

---

# Round 1 (fix round) — tester

Head under test: developer `2ce7047`; this round adds tester files only (no application code changed).

## Commands (in `ui/`)

```
npm ci && npm run lint && npm run typecheck && npm test && npm run build   -> clean; Test Files 114 passed, Tests 2296 passed
npx vitest run src/inspector/t11.round1                                      -> 8 passed
```
Mutation check: with `Inspector.tsx` temporarily using the old `mixedCoilTypes` predicate, the two "C1+C2 both Air side" tests fail (restored afterwards; nothing of it is committed). Earlier tests are unedited (`git diff db62b9a HEAD` touches only the new tests in `airside.test.tsx`).

## New automated tests (`ui/src/inspector/t11.round1.tester.test.tsx`)

| Case | Result |
|---|---|
| Fixture: RC-S C1 and C2 both Air side | pass |
| C1+C2 both Air side, Water view: "2 objects selected", no Coil type, Load, Design dT, Connectors, no inputs | pass |
| Same, Airside view | pass |
| Air side + Direct load pair (either order) -> mixed view | pass |
| All Direct load pair -> "2 coils selected", Load edit applies to both | pass |
| Single Air side coil still has the full editor | pass |
| Type `0` in Maximum water flow, collapse Advanced: summary "Advanced — fix the value below", Calculate disabled; marker gone after clearing the field | pass |

## Real browser (headless Chromium via Playwright, typed key by key, real `fluid-api`; script `round1/pw_round1.py`, `pw_si.py`)

| Check | Result |
|---|---|
| RC-S C1 + C2 (both Air side), Water view | pass: "2 objects selected", no fields (`round1/01`) |
| RC-S C1 + C2, Airside view | pass: same (`02`) |
| Mixed pair (C1 Air side, C2 Direct load) | pass: "2 objects selected", no fields (`06`) |
| All Direct load pair, Airside and Water view | pass: "2 coils selected", Load / Design dT / Mode shown (`07`) |
| Guide step 2: R1 -> User airflow, type 1313 Enter, click Inspector heading, Ctrl+Z | pass: field empty, mode still User airflow; second Ctrl+Z: Calculated, field gone (`03`) |
| Step 5: click R1, Ctrl-click R2 | pass: "2 rooms selected" (`04`) |
| Step 7: C1 -> Direct load, heading, Ctrl+Z; then Direct load -> Air side | pass: RC-S values back (60000 / 12 / 2500); then defaults 55 / 24000 / 4.8 / 800 / 44 / 78 |
| Step 8: placeholder RC-S C1 "2 × nominal = 24 GPM"; after defaults "2 × nominal = 9.6 GPM"; type 0, Enter, collapse | pass: summary "Advanced — fix the value below", Calculate disabled (`05`) |
| Step 9 (SI) | pass: placeholder "2 × nominal = 0.6057 L/s" (`08`) |
| Step 10 | pass (covered by the rows above) |

Every other T11 AC (1 to 10) is covered by the unchanged earlier tests (full suite green) and my round 0 browser table above; nothing in this round touched those paths.

## Criteria coverage

Architect required changes 1 (multi-edit rule), 2 (Advanced marker), 3 (guide steps 2, 5, 7, 8, 9, 10) each have a test or a literal browser replay above. No uncovered criterion. Handoff: clear and correct; the sandbox had ports 5173 and 8080 occupied, so I ran vite on 5199 and the API on 8091 (`FLUID_API_URL`, `FLUID_ADDR`).
