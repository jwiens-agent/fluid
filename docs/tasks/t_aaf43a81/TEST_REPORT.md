# Test report: V2.1-T12 Results: rooms, ducts, Air side coils, SI (PR #92)

Developer head 7283b86; tester added `ui/src/units/messages.air.tester.test.ts`, this report and screenshots. No application code changed.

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
