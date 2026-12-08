# Test handoff: V2.1-T12 Results: rooms, ducts, Air side coils, SI

Branch `feat/v2-1-t12-results` (from origin/main 245f690). UI only: no engine, API or schema change.

## Setup
```
cd ui && npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean, **110 test files, 2280 tests pass**, build succeeds.

For the browser checks (AC6): `cargo run -p fluid-api` in one terminal, `cd ui && npm run dev` in another, open http://localhost:5173. Load drawings with **Open file…** from `schema/examples/v3/valid/`.

## Files this task changed
`ui/src/results/format.ts`, `ObjectResults.tsx`, `results.css` (one rule), `issues.ts` (type only), `ui/src/canvas/nodes/ComponentNode.tsx`, `JunctionNode.tsx`, `ui/src/canvas/PipeLayer.tsx` (label call site), `ui/src/units/messages.ts`, `ui/src/model/schema.ts` (one line: `CalculationResult.results` is `Record<string, AnyObjectResult>`; the file's own comment says T12 does this). New tests: `results/airsideFormat.test.ts`, `results/airsideCards.test.tsx`, `units/messages.air.test.ts`. No existing test was edited.

## Automated cases (what each covers)
| AC | Test | Expect |
|---|---|---|
| 1 | `airsideFormat.test.ts` "view omitted" | water objects and boiler/chiller are unchanged with `view` omitted or `'water'`; `format.test.ts` passes unedited |
| 1 | `airsideFormat.test.ts` room, duct, junction, Air side coil | lines and rows as in 60.5, IP and SI; decimals 0, 1, 2, 3 and `standard`; Card values checkboxes |
| 2 | `airsideCards.test.tsx` "RC-S cards per view" | Airside: R1 `4,994 lb/hr`, `1,080 CFM`, `55.0 → 75.0 F`, C1 `7,932 lb/hr`, `1,778 CFM`, `73.9 → 55.0 F`; Water: C1 `3,334 lb/hr`, `6.66 GPM`, `44.0 → 54.8 F`; Show results off hides all; SI `0.629 kg/s`, `509.7 L/s`, `12.8 → 23.9 °C` |
| 3 | `messages.air.test.ts` | one IP-verbatim and one SI test per template: both `coil_capacity_exceeded` limit forms, 57.2, 67.2.4 follower and governor, 67.2.5, 67.2.6 (User, Transfer, Calculated follower lead), 67.2.8 (both, "a net 6000 BTU/hr" → `1.76 kW`), 67.2.9, the 67.10.3 `reverse_flow`, both 67.3 inputs |
| 4 | `airsideCards.test.tsx` "No drawing effect" | `doc`, `history`, `result` references unchanged by display changes |
| 7 | `airsideCards.test.tsx` "Inspector Results rows" | RC-V4 R2 `Airflow mode: User airflow`, `Room temperature 76.3 F`, warning present; RC-V9 R2 `Transfer`, `74.8 F`; Calculated room keeps `Return temperature` |
| 7 | `messages.air.test.ts` "ΔT rule" | `within 0.1 F` → `within 0.1 K`; `0.1 F apart` → `0.1 K apart`; never `-17.7 °C`; absolute temperatures stay °C; a bare `0.1 F` is still `-17.7 °C` |

## Manual cases (AC 5 and 6, real browser)
Follow `OWNER_GUIDE.md` checks 1–8 for RC-S, RC-V4 and RC-V9, in IP and SI. Also do RC-K and RC-V1: Calculate, check room/duct/coil values and messages in both units. For AC6 hand-check three room CFMs, both coil GPMs and the chiller return temperature of RC-S against 62.4 in `TEST_REPORT.md`; produce each V2.1-7 error, screenshot the Issues panel message and tooltip in IP and SI; screenshots under `docs/tasks/t_aaf43a81/`.

## Edge cases and failure paths
- Direct load coil in the Airside view: dimmed, no result card (covered by a test).
- Card values all unticked: air cards show nothing (tested for room and junction).
- An unknown `airflow_mode` string does not throw (tested; shows the raw value).
- Window with Water view selected and an air result in the store: room and duct entries are not drawn there; nothing should error.
- Known limits: ducts have no direction arrow (not in T12's file list). An Air side coil's Inspector shows Air side, Water side and Coil groups in both views (round 1).

## CI
Final head needs green `ci` and `portability (windows)`. `portability (macos)` is ignored (owner decision). No `[skip ci]` in commit messages.

## Round 1 (architect changes, issuecomment-7532271357)
Run in `ui/`: `npm ci && npm run lint && npm run typecheck && npm test && npm run build` → **110 files, 2280 tests pass**.

### Existing tests edited (as the architect allows)
1. `airsideCards.test.tsx` "Air side coil, Water view: no groups" → replaced by IP and SI tests asserting the three groups and Water dT / Effectiveness / UA rows in the Water view.
2. `airsideFormat.test.ts` "Water view rows: today's rows only" → now asserts the three groups and 12 rows.
3. `airsideFormat.test.ts` "water objects are unchanged…": the `resultRows(c1)` line now expects 12 rows (three groups); the card-line assertions are unchanged.
4. `airsideFormat.test.ts`: dropped the third `view` argument from `resultGroups`/`resultRows` calls (the parameter no longer exists; `ObjectResults` no longer reads the view).
`format.test.ts` is unedited.

### Cases
| # | Test | Expected |
|---|---|---|
| R1 | `messages.air.test.ts` "engine-emitted samples" (13 cases, from `calculate_json` output) | IP verbatim; SI exact strings, e.g. RC-B `58.61 kW … 53.31 kW`, `between -73.2 and 150.0 °C`, `between 0.0 and 121.1 °C` |
| R2 | Same file: SI leaves no IP unit; ungrouped `12000 BTU/hr` → `3.52 kW`; `between 32 and 212 F` → `between 0.0 and 100.0 °C` | pass |
| R3 | `airsideCards.test.tsx` Water-view Inspector for RC-S C1, IP and SI | groups Air side/Water side/Coil; `10.8 F` / `6.0 K`; `2,451 BTU/hr·F` / `1,292.8 W/K` |
| R4 (live) | Re-run the SI reproductions with the live API and this UI: RC-B (`rc-k-110.json`, C1 parallel_flow, nominal 200000), nominal EWT 300, nominal EAT 400, `invalid/air-side-setpoint-too-hot.json` | Issues panel and tooltips show no IP unit |
| R5 (AC6) | Browser evidence as the architect lists in section 4 of the comment | in TEST_REPORT.md |
