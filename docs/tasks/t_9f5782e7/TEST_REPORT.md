# TEST REPORT: V2.1-T13 Owner guide and traceability (card t_9f5782e7)

PR #93, branch `feat/v2-1-t13-owner-guide`, developer head e0b7d66. Docs only.

**Verdict: FAIL (changes requested).** One instruction of the walk-through (step 24) does not give the stated result when followed literally. Everything else passed. Two smaller wording errors are listed too.

## Setup (fresh clone, real browser)

Fresh clone in `/root/fc13` of the branch (HEAD e0b7d66), `npm ci` in `ui/`, `fluid-api` built and started, Vite dev server started. Ports 8080 and 5173 were taken by other agents' servers in the same sandbox, so I used `FLUID_ADDR=127.0.0.1:18080` and `FLUID_API_URL=http://127.0.0.1:18080 npx vite --port 15173`. `curl .../api/v1/health` returned `{"status":"ok","engine_version":"0.1.0","schema_version":3}` (the guide's section 3 claim holds).
The browser tool refuses localhost, so I drove real Chromium with Playwright (scripts in `docs/tasks/t_9f5782e7/tester/`, run as `node sNN.js`). Every step was a real click, type or key press; numbers were read from the page. Screenshots `docs/tasks/t_9f5782e7/stepNN*.png`.

## T1 (AC2): walk-through section 19.16, step by step

| Step | Result | What I saw |
|---|---|---|
| 1 | PASS | Water pressed; chiller, 2 coils, pipes, no room/duct (cards show names, e.g. "AHU-1 CW coil"; ids appear in the Inspector) |
| 2 | PASS | `Calculated`, no issues; C1 3,334 lb/hr, 6.66 GPM, 44.0 → 54.8 F; chiller 5,229 lb/hr |
| 3 | PASS | Palette Room / Duct junction / Duct; R1 4,994 lb/hr, 1,080 CFM, 55.0 → 75.0 F; C1 7,932 lb/hr, 1,778 CFM, 73.9 → 55.0 F; D2 label `4,994 lb/hr · 1,080 CFM · 55.0 F`. Note: the drawing is not fitted to the window, so R1 sits partly under the toolbar and several duct labels overlap; I had to zoom the canvas with the wheel to click R1 (not in the guide, cosmetic) |
| 4 | PASS | Air side / Water side (Water dT 10.8 F) / Coil (0.632, UA 2,451 BTU/hr·F); same in Water view |
| 5 | PASS | SI: R1 0.629 kg/s, 509.7 L/s, 12.8 → 23.9 °C. Reset to IP |
| 6 | PASS with wording note | Typed 30000 without Enter: results stayed, Esc restored 24000; Enter then click on the Inspector **tab** then Ctrl+Z restored 24000 (checked in the JSON tab). The guide says "Inspector heading"; there is no heading, it is the **Inspector tab** |
| 7 | PASS | No issues; R1 5,876 / 1,271 CFM / 55.0 → 72.0; R2 5,876 / 1,313 CFM / 72.0 → 74.8; R2 User airflow, Airflow 1313, Room temperature 74.8 F |
| 8 | PASS | Two `flow_conflict` errors; R2's message identical to the guide, quotes 1312.6 CFM |
| 9 | PASS | Airflow field gone, hint shown; no issues; R2 74.8 F, mode Transfer |
| 10 | PASS | `Calculated`, one warning on R2 with the guide's exact text (76.3 F against 75.0 F), `has-warning` outline on R2 |
| 11 | PASS (wording) | Two `flow_undetermined`; after R1 set to Calculated: no issues. The guide quotes "Room R1: ..." for both errors; R2's actually starts "Room R2:" |
| 12 | PASS | Two `reverse_flow` (D6, D7), D6 text identical to the guide |
| 13 | PASS | R2 load 16000: `Calculated`, no issues; R3 1,665 lb/hr, 65.0 → 67.5 F (room temperature 67.5 F) |
| 14 | PASS | One `coil_capacity_exceeded` on C1, "…20.00 GPM (2 × nominal) … 116.1 F, short of its 120.0 F…". The file opens in the Airside view, not Water; harmless |
| 15 | PASS | Leaving air 110: Calculated; C1 7,218 lb/hr, 14.80 GPM, 170.0 → 156.7 F; Airside effectiveness 0.429 |
| 16 | PASS | Placeholder `2 × nominal = 20 GPM`; 14.5 gives "14.50 GPM (set on the coil) … 109.7 F, short of its 110.0 F"; cleared + Enter: placeholder back, Calculate solves |
| 17 | PASS | Water view: B1 and C1; Airside: C1 dimmed with "Direct load", boiler not shown |
| 18 | PASS | Coil type Air side: Mode, Leaving air 95, Nominal condition 40000/4/1000/180/60, Configuration, collapsed Advanced |
| 19 | PASS | C1 full strength, in/out markers; Room placed 14 squares right (zoom 1, 20 px/square) is R1; heating, 20000, 70 entered |
| 20 | PASS | Clicks as written produced D1 (C1 out → R1 in) and D2 (R1 out → C1 in) with the four bends; JSON tab shows `rooms` R1, `ducts` D1 and D2 |
| 21 | PASS | `Calculated`, no issues; R1 3,329 / 776 CFM / 95.0 → 70.0; C1 3,329 / 741 CFM / 70.0 → 95.0; D1/D2 labels as written; Water: C1 645 lb/hr, 1.33 GPM, 180.0 → 149.0; B1 645; Water dT 31.0 F, 0.281, UA 244 |
| 22 | PASS | Added R2 in Airside; in Water view clicked empty canvas, Ctrl+Z, back to Airside: R2 gone; Ctrl+Shift+Z: R2 back |
| 23 | PASS | Delete on C1 (Airside): C1, D1, D2 gone; Water: C1, P1, P2 gone (B1 stays); Ctrl+Z: C1, P1, P2, D1, D2 all back |
| 24 | **FAIL** | Save to file gives `fluid-drawing.json`, New drawing empties, Open file restores the same drawing. But **Calculate does not give the numbers of step 21**: it gives 2 errors, "Room R2: the `in` port (supply air) has no duct" and the same for `out`. The stray room R2 added in step 22 is still in the drawing (step 22 never removes it; step 23's undo restores the coil, not the room). Screenshot `step24.png` |

Cause and fix for step 24: step 22 should end with "now press Ctrl+Z to remove R2 again" (or select R2 and Delete it), before step 23 and 24. As written the drawing from step 22 on has an unconnected room, so Calculate fails.

## T2: traced names exist: PASS

`sed -n '/^## 20\. /,$p' docs/OWNER_GUIDE.md | grep -oE '[A-Za-z0-9_./-]+\.(rs|tsx?|json|md)' | sort -u` gave 62 names: every path with a directory exists in the clone, every bare file name exists somewhere in the repo; every `docs/tasks/t_xxxxxxxx` folder named in section 20 exists; 118 backticked identifiers all found (`grep -rw`); the only one that is not a Rust fn is `flow_undetermined`, an error code. Ran named tests: `cargo test -p fluid-engine --test series_rooms rc_v17` 1 passed; `--test proxy_rule` 15 passed; `--test coupled rc_k_max_at_14_5` 1 passed.

## T3: scope: PASS

`git diff --name-only origin/main...HEAD` (developer commit): `docs/OWNER_GUIDE.md`, `docs/tasks/t_9f5782e7/OWNER_GUIDE.md`, `docs/tasks/t_9f5782e7/TEST_HANDOFF.md`. Only the guide plus the card's own docs folder; my commit adds only evidence under that folder.

## T4: docs check: PASS

`main` = `origin/main` = 7d2b69d. `bash tests/portability/check_docs_vs_workflow.sh`: exit 0, 25 PASS, 0 FAIL.

## T5: content against the card's build list: PASS

Every Build bullet is present (two views, rooms, ducts/junctions, coils, Air side inputs with Maximum water flow, calculation order, limit and message, errors, units, attribution, 63.1 answers, Enter/Esc, limitations incl. RC-V19/T18, series and three modes with Q-V2.1-10…13, directions R19.4/R19.5 and `zero_flow` 40000/80000 example, id sentence). Traceability rows exist for R19–R24 and V2.1-1…10 (R19.4 → `series_rooms.rs`, `proxy_rule.rs`; R21.4 all-Transfer, R21.6, V2.1-10 → `series_rooms.rs`).

## Full suite (unchanged by this task)

`cargo test --workspace`: 597 passed, 0 failed. `cd ui && npm test`: 119 files, 2424 passed.

## Acceptance criteria

AC1 covered (T2, T5). AC2 FAIL at step 24 (T1). AC3 covered (T3, T4). Uncovered: none.

## Handoff notes

- Handoff said likeliest problems were steps 6, 20, 22, 23: step 6 needs only a wording fix ("Inspector tab"); 20, 22, 23 work as written. The real problem was step 24, which the handoff did not flag.
- Browser tool blocks localhost, as for the developer; Playwright Chromium in the sandbox was used instead.

## CI

See the final section of the card summary (filled in after the push).

## Round 2 (head e299c6f): re-walk of the fixed steps, PASS

Fresh `git pull` of the branch in `/root/fc13` (HEAD e299c6f), API and Vite restarted on 18080/15173, health ok. Script `tester/s22-round2.js` (real Chromium) follows steps 19-24 literally, with the new "click R2, press Delete" at the end of step 22.

- Step 22: nodes after adding R2 `[R1,R2,C1]`; after Water + Ctrl+Z `[R1,C1]`; after Ctrl+Shift+Z `[R1,R2,C1]`; after clicking R2 + Delete `[R1,C1]`. PASS.
- Step 23: Delete C1 removes coil and ducts in both views; Ctrl+Z restores coil, pipes P1/P2 and ducts D1/D2. PASS.
- Step 24: Save to file (`fluid-drawing.json`), New drawing (empty), Open file, Calculate: R1 `3,329 lb/hr | 776 CFM | 95.0 -> 70.0 F`, C1 `3,329 lb/hr | 741 CFM | 70.0 -> 95.0 F`. Equals the numbers in step 21 (guide lines 1931-1933). No errors. PASS.
- Step 6 now says "Inspector tab"; step 11 now distinguishes the "Room R1:" and "Room R2:" messages (read in the diff, wording only). PASS.
- Round-2 diff e299c6f vs b9f61b8 touches only `docs/OWNER_GUIDE.md`; check_docs_vs_workflow.sh passed per developer, and rerun below.
