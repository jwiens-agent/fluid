# Test report: V2.1-T12 Results: rooms, ducts, Air side coils, SI (PR #92)

# Round 1 (developer head 26b271a)

Tester added `ui/src/units/messages.air.tester2.test.ts`, this report and `round1/` screenshots. No application code changed. The round 0 report (head 7283b86) follows below for history.

## Commands and results (in `ui/`)
- `npm ci && npm run lint && npm run typecheck && npm test && npm run build` on 26b271a: lint and typecheck clean; **110 files / 2280 tests pass**; build OK. Reproduces the handoff.
- After adding my file: lint and typecheck clean; `npm test` **111 files / 2295 tests pass** (15 new); my file alone 15/15.

## Automated cases (tester file, all PASS)
| Case | Result |
|---|---|
| 7 engine messages captured live (RC-B grouped capacity, nominal EWT range, nominal EAT range, setpoint-too-hot, wrong side on RC-S C1, max-water-below-nominal 11/12 GPM, unusable entering water): IP verbatim, exact SI, no IP unit left | PASS (7) |
| SI conversion is idempotent for all of them | PASS |
| `1,000,000 BTU/hr` → `293… kW`; grouped with decimals; `12,000` equals `12000` → `3.52 kW` | PASS (3) |
| `between -40 and 104 F` → `between -40.0 and 40.0 °C.`; existing `from -40 to 104 F` unchanged | PASS (2) |
| IP verbatim for grouped/between/to forms; message without quantities untouched in SI | PASS (2) |

## Live reproductions (Playwright Chromium; live `fluid-api` :8080; `vite` of this branch at 26b271a)
Each case: Open file…, Calculate in the Airside view, read the Issues panel text and the `title` (tooltip) text of every node with issues, in IP then SI. Three cases are schema-invalid (nominal EWT 300, nominal EAT 400, `invalid/air-side-setpoint-too-hot.json`) and the UI refuses to load them, so the calculate request body was replaced in the browser with the invalid drawing; the UI showed the engine's real reply. Screenshots: `round1/<case>-<IP|SI>-issues.png`. A native `title` tooltip does not render in a headless screenshot, so tooltip text was read from the DOM; it equals the Issues text in every case.

| Case (fixture) | IP (excerpt) | SI (Issues panel and tooltip) | Result |
|---|---|---|---|
| RC-B: `rc-k-110`, C1 parallel_flow, nominal 200,000 | `200,000 BTU/hr … at most 181,910 BTU/hr` | `58.61 kW … at most 53.31 kW` | PASS |
| nominal EWT 300 | `between 32 and 250 F` | `between 0.0 and 121.1 °C` | PASS |
| nominal EAT 400 | `between -99.67 and 302 F` | `between -73.2 and 150.0 °C` | PASS |
| `air-side-setpoint-too-hot` | `between -99.67 and 302 F`; `from -99.67 to 302 F (got 400)` | `between -73.2 and 150.0 °C`; `from -73.2 to 150.0 °C (got 204.4 °C)` | PASS |
| wrong side (RC-S C1 heating, setpoint 55) | `55.0 F … already 73.9 F` | `12.8 °C … already 23.3 °C` | PASS |
| cannot reach setpoint (`rc-k-capacity-exceeded`) | `20.00 GPM (2 × nominal) … 116.1 F … 120.0 F` | `1.262 L/s (2 × nominal) … 46.7 °C … 48.9 °C` | PASS |
| no air flow (rc-k-110, ducts removed) | `Coil C1: no air flows through it …` | identical (no quantity) | PASS |
| room with no coil (two rooms joined by ducts, no coil) | `Room R8 is not connected to any Air side coil …`; `Duct D8 is in a part of the Airside drawing with no Air side coil …` | identical | PASS |
| coils in series (`airside-coils-in-series`) | `Coil C1 … in series with Air side coil C2 …` | identical | PASS |
| unusable entering water | `58.0 F … 55.0 F` | `14.4 °C … 12.8 °C` | PASS |
| max water below nominal | `11.00 GPM … 12.00 GPM` | `0.694 L/s … 0.757 L/s` | PASS |
| water warmer than air | `90.0 F water, 78.0 F air` | `32.2 °C water, 25.6 °C air` | PASS |

A DOM check over every SI tooltip found no `<number> F|BTU/hr|GPM|CFM|lb/hr`. All four of the architect's failing strings now read as ruled; the ungrouped control passes (unit test). Non-convergence cannot be drawn: unit test only, as the architect allowed.

## RC-S checked by hand against PLAN 62.4 (live engine, IP, 3 decimals)
| Quantity | Shown | 62.4 reference | Result |
|---|---|---|---|
| R1 mass / CFM at 55 F | 4,994.195 lb/hr, 1,080.031 CFM | 4994.194831, 1080.03097 | PASS |
| R2 mass | 2,937.762 lb/hr (635.312 CFM) | 2937.761665 | PASS |
| R3 (C2's room) mass | 4,624.254 lb/hr (1,001.972 CFM at 56 F) | m_air 4624.254473 | PASS |
| C1 air mass, return CFM, mixed return | 7,931.956 lb/hr, 1,778.298 CFM, 73.889 F | 7931.956496, 1778.29807, 73.88888889 | PASS |
| C1 water | 3,334.002 lb/hr, 6.658 GPM, 44.000 → 54.776 F | 3334.001759, 6.658111723, 54.77612021 | PASS |
| C2 water | 1,895.449 lb/hr, 3.785 GPM, 44.000 → 54.530 F | 1895.448777, 3.785273864, 54.53012201 | PASS |
| Chiller | 5,229.451 lb/hr, return 54.687 F | 5229.450536, 54.6869554 | PASS |
| C1 effectiveness / UA (Inspector) | 0.632 / 2,451 BTU/hr·F | 0.6319702602 / 2450.603788 | PASS |

## Display options and views (RC-S, `round1/rc-s-*`)
- Water and Airside, IP and SI: SI R1 `0.629 kg/s / 509.7 L/s / 12.8 → 23.9 °C`; water C1 `0.420 kg/s / 0.420 L/s / 6.7 → 12.7 °C`. PASS
- Decimals 0 and 3, both views and units: SI 3 decimals `0.629 kg/s / 509.718 L/s / 12.778 → 23.889 °C`; decimals 0 rounds everything (SI small kg/s shows `0` or `1`: the chosen precision, not a defect). PASS
- Show results off: every card and duct/pipe label disappears in both views, names stay; on again: identical to before. PASS

## Water-view Inspector, RC-S C1
Selecting C1 in the **Water** view shows **Air side** (air mass flow, air flow, entering/leaving air, load), **Water side** (… **Water dT**) and **Coil** (**Effectiveness**, **UA**), identical to the Airside view.
- IP: `Water dT 10.8 F`, `Effectiveness 0.632`, `UA 2,451 BTU/hr·F`, `Load 36,000 BTU/hr`, `Air flow 1,778 CFM`.
- SI: `Water dT 6.0 K`, `Effectiveness 0.632`, `UA 1,292.8 W/K`, `Load 10.55 kW`, `Air flow 839.3 L/s`.
Screenshots `round1/rc-s-<IP|SI>-<water|airside>-C1-inspector.png`. PASS.

## Acceptance criteria coverage
AC1 (airsideFormat view omitted, untouched `format.test.ts`); AC2 (airsideCards, browser); AC3 (developer's 13 engine samples, my 7 live samples, 12 live browser cases); AC4 (airsideCards); AC6 (this report); AC7 (airsideCards, messages tests). AC5 (owner-guide walk) is partly deferred as below. No criterion lacks a test.

## Deferred by the architect
"Build RC-S in the app" and the room Inspector rows in a real browser need T11 (#91): moved to V2.1-T13. Fixture loading was used.

## Notes on the handoff
- Accurate: counts (110 files / 2280 tests), the 4 existing-test edits, the file list.
- The task folder `.worktrees/t_aaf43a81` is not a git worktree (it holds a stray Vite cache); the real worktree is `.worktrees/t_1cc3dc4a`. I worked there.
- Cosmetic, owner backlog: short duct labels can overlap.

## CI (round 1)
See the end of this file (filled in after the push).

---

# Round 0 (developer head 7283b86, history)

Tester added `ui/src/units/messages.air.tester.test.ts`, this report and screenshots. No application code changed.

## Commands and results
- `cd ui && npm ci && npm run lint && npm run typecheck && npm test && npm run build` on 7283b86: lint and typecheck clean, 109 files / 2257 tests pass, build OK.
- After adding my file: lint and typecheck clean; `npm test` 110 files / 2262 tests pass (my file: 5 new).
- `npx vitest run src/units/messages.air.tester.test.ts`: 5/5 pass.

## Automated cases (all PASS)
| Case | Result |
|---|---|
| Developer suites `airsideFormat.test.ts`, `airsideCards.test.tsx`, `messages.air.test.ts` (AC1, 2, 3, 4, 7) | PASS (in full suite) |
| Tester: IP message verbatim | PASS |
| Tester: SI CFM to L/s (`1313.0 CFM` -> `619.7 L/s`) | PASS |
| Tester: ΔT rule (`within 0.1 F` -> `within 0.1 K`, `0.1 F apart` -> `0.1 K apart`, never -17.x) | PASS |
| Tester: absolute temps stay °C (`76.3 F` -> `24.6 °C`) | PASS |
| Tester: BTU/hr·F -> W/K | PASS |

## Real browser (Playwright Chromium, API `target/debug/fluid-api` and `npm run dev` from this branch)
Loaded each file with Open file…, Calculate in Airside and Water views, IP and SI. Screenshots are in this folder (`<file>-<IP|SI>-<airside|water>.png`, `*-inspector.png`).
| Drawing | Observed | Result |
|---|---|---|
| RC-S IP Airside | R1 `4,994 lb/hr · 1,080 CFM · 55.0 → 75.0 F`; C1 `7,932 lb/hr · 1,778 CFM · 73.9 → 55.0 F`; duct labels `lb/hr · CFM · F` | PASS (matches guide check 1) |
| RC-S IP Water | C1 `3,334 lb/hr · 6.66 GPM · 44.0 → 54.8 F`, chiller `54.7 → 44.0 F` | PASS (check 2) |
| RC-S SI | R1 `0.629 kg/s · 509.7 L/s · 12.8 → 23.9 °C`; C1 air `0.999 kg/s · 839.3 L/s · 23.3 → 12.8 °C`; water `0.420 kg/s · 6.7 → 12.7 °C` | PASS |
| RC-S coil Inspector IP/SI | Groups Air side / Water side / Coil; Water dT `10.8 F` / `6.0 K`; Effectiveness `0.632`; UA `2,451 BTU/hr·F` / `1,292.8 W/K` | PASS (check 3) |
| RC-K (rc-k-110) IP/SI both views | Room `8,879 lb/hr · 2,125 CFM · 110.0 → 65.0 F` / `1.119 kg/s · 1,003.0 L/s · 43.3 → 18.3 °C`; coil and ducts consistent; no issues | PASS |
| RC-V1 IP/SI both views | R1/R2/coil/ducts shown, no issues; SI `0.740 kg/s`, `599.7 / 619.5 L/s` | PASS |
| RC-V4 IP/SI | R2 `72.0 → 76.3 F` / `22.2 → 24.6 °C`; Issues: `room_setpoint_missed` warning, IP `1313.0 CFM ... 76.3 F, not its 75.0 F`, SI `619.7 L/s ... 24.6 °C, not its 23.9 °C` | PASS |
| RC-V9 IP/SI | Calculates with no issues; R2 `72.0 → 74.8 F` / `22.2 → 23.8 °C`; duct labels consistent | PASS |
| Show results unticked | not driven in browser; covered by developer test | covered by unit test only |

Hand check of RC-S (consistency, not an independent engine): the duct `1,080 CFM` at 55 F and `1,122 CFM` at 75 F for the same 4,994 lb/hr have ratio 1.039 = (534.7/514.7), i.e. CFM follows density at the duct temperature; room-to-duct and coil values match the engine's result fixtures. SI GPM→L/s and °F→°C values match: 44.0 F=6.7 °C, 54.8 F=12.7 °C.

## Gaps / things that need a note
1. **Room Inspector rows are not visible in a real browser on this branch.** Selecting R1/R2 (RC-V4, RC-V9) shows an empty Inspector (screenshots `*-R1/R2-inspector.png`). The Inspector's room panel belongs to T11, which is not merged here. `Airflow mode` / `Room temperature` rows are therefore verified only by developer component tests of `ObjectResults` (they pass). Expected to be completed by T11 plus a later browser pass.
2. I did not produce each V2.1-7 error in the browser (only the `room_setpoint_missed` warning). The remaining message templates (and the `within`/`apart` rule) are verified by unit tests in IP and SI only.
3. Cosmetic: in a screenshot of RC-V4 Airside, short duct labels overlap one another. This is not an acceptance criterion; noted for the owner.
4. TEST_HANDOFF accurately described the files and counts (109 files, 2257 tests reproduce). Two small edits outside the strict T12 list (`schema.ts` type, `issues.ts` type, one CSS rule) were disclosed and are type/style only.

## Acceptance criteria coverage
AC1 water output unchanged (airsideFormat view omitted + untouched format.test.ts), AC2 cards per view (airsideCards + browser), AC3 SI messages (messages.air.test.ts + tester file), AC4 no drawing effect (airsideCards), AC5/AC6 owner-guide and browser checks (above; gaps 1, 2), AC7 Airflow mode/Room temperature/ΔT (airsideCards + messages tests + tester file). No criterion lacks a test; AC6 browser coverage is partial as stated.

## CI
See final head below (filled in after push).
