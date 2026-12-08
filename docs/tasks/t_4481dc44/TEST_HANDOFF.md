# V2.1-T11 Test handoff: Inspector: rooms, coil type, Air side fields

Card: t_4481dc44. Branch: `feat/v2-1-t11-inspector` (PR title "V2.1-T11: Inspector: rooms, coil type, Air side fields"). UI only: no engine, api or schema change.

## Setup (exactly as typed)

```
cd ui
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Expected: lint and typecheck print no errors; `npm test` ends with `Test Files  111 passed (111)` and `Tests  2245 passed (2245)`; the build ends with `✓ built`.
Every test that existed before this card passes unedited (`git diff origin/main --stat -- '*.test.*'` shows only new files).

For the browser steps start both halves from this branch, each in its own terminal, in the repo root:

```
cargo run -p fluid-api
```
```
cd ui
npm run dev
```
Open http://localhost:5173. Type key by key (never `fill()`).

## Files of this card

- `ui/src/inspector/Inspector.tsx`, `SameTypeView.tsx`, `validation.ts`, `AirSideFields.tsx` (new), `airflowText.ts` (new, labels and hints), `inspector.css`
- `ui/src/model/ops.ts` (`setCoilType`, `setRoomAirflowMode`, `setRoomAirflow`, `setAirSideField`), `ui/src/model/defaults.ts` (Air side defaults)
- `ui/src/store.ts`: four thin actions (`setCoilType`, `setRoomAirflowMode`, `setRoomAirflow`, `setAirSideField`) that wrap the ops as one undo step each. Not in the 62.1 list, but the plan's "through `ops.…`" cannot make an undo step without them; no existing store code changed. `store.ts` is not in T12's list.
- New tests: `inspector/airside.test.tsx`, `room.test.tsx`, `validation.air.test.ts`, `maxWaterFlow.test.tsx`, `roomAirflow.test.tsx`, helper `testDocs.ts`.

## Test cases (automated ones are named; the tester repeats the browser ones)

| # | What | Input | Expected | AC |
|---|---|---|---|---|
| 1 | Same fields in both views | Select RC-S coil C1 in Water view, then in Airside view | Identical labels and values; an edit of Capacity in one view shows in the other; one undo step (`airside.test.tsx` "AC1") | 1 |
| 2 | Direct load → Air side | Coil type select | 60.6 defaults for the coil's mode (cooling: 55 F, 24,000 BTU/hr, 4.8 GPM, 800 CFM, 44 F, 78 F, counter flow, r 2/3, n_w 0.85, n_a 0.8, no `max_water_gpm`); one undo step; undo is deep-equal | 2 |
| 3 | Air side → Direct load with ducts | Coil type select on C1 (ducts D1 and D6 attached) | `{coil_type: direct_load, load_btu_hr: 10000, dt_f: 20, mode kept}`; D1 has no `a`, D6 has no `b`; routes unchanged; ducts on C2 untouched; undo restores everything | 2 |
| 4 | Validation | Air temperature `303` (IP); `160` °C; capacity/flows `0`, `-1`; r_nominal `1.5`; `abc` | `Must be between -99.67 and 302 F.`; `Must be between -73.1 and 150 °C.`; `Must be greater than 0.`; `Must be greater than 0 and at most 1.`; `Enter a number.`; nothing stored; Calculate disabled | 3 |
| 5 | Existing messages | Boiler supply `130` in °C | `Must be between 0 and 121.1 °C.` (unchanged) | 3 |
| 6 | SI input | 500 in Air flow (L/s); `20` °C room setpoint | Stores `500 / L_S_PER_CFM` CFM; stores 68 F | 4 |
| 7 | Maximum water flow | Heating Air side coil (nominal 4 GPM) | Empty, placeholder `2 × nominal = 8 GPM` (SI `2 × nominal = 0.5047 L/s`), hint `Default: 2 × nominal water flow. Leave empty to use it.`; nominal 5 gives `2 × nominal = 10 GPM`, doc still has no key | 5 |
| 8 | Set and clear | `15` + Enter; then empty + Enter; `0`; `-1`; 1 L/s in SI | Stores 15 (one step); empty removes the key (deep-equal to before, one step); `Must be greater than 0.`; stores `1 / L_S_PER_GPM` | 5 |
| 9 | Engine-only rule | Max flow below nominal, Calculate (fetch mocked) | Value stored; the coil's Issues show the engine's `invalid_parameter` text | 5 |
| 10 | Enter / blur / Esc | Type key by key in a room field, an Air side nominal field, Maximum water flow, Airflow | Nothing stored while typing; Enter and blur each one undo step; Esc reverts; invalid draft not stored, Calculate disabled | 6 |
| 11 | Multi-edit | Two rooms; two Direct load coils; one Air side + one Direct load coil | Rooms edit together (mixed fields empty with placeholder "mixed"); two Direct load coils as before; the coil mix shows "2 objects selected" | 7 |
| 12 | Airflow mode | New room; User airflow; 1313; 500 L/s; 0 / -1; Transfer; Calculated; same mode again; two rooms | See `roomAirflow.test.tsx`: neither field on a new room, select reads Calculated with the options Calculated, User airflow, Transfer; User airflow writes `airflow_mode: 'user'` and shows an empty Airflow with the hint; 1313 stored; Transfer removes `airflow_cfm`, shows the Transfer hint and no field; Calculated removes both keys; re-entering User airflow is empty (also with a result); same mode is a no-op (no undo step); undo is deep-equal; multi-edit shows Airflow only when both rooms are in User airflow | 10 |

## Tester, real browser (AC 9)

1. Enter the RC-S coils and rooms through the Inspector only (IP), Save, and compare with `schema/examples/v3/valid/rc-s.json` (same parameters, no `max_water_gpm`). Repeat one coil in SI.
2. Check the Advanced section, and the type change with ducts attached.
3. RC-K coil at the 110 F setpoint: set Maximum water flow to 14.5, Calculate, screenshot the `coil_capacity_exceeded` message quoting "14.50 GPM (set on the coil)"; clear the field and Calculate again (it solves).
4. Type key by key: nothing is stored before Enter or blur; Esc reverts.
5. Rooms in series: build RC-V1 (67.6) through the Inspector, Calculate, check R2's room temperature 74.8 F and the coil load; set R2's airflow to 1250, screenshot both `flow_conflict` messages; set R2's load to 6,100 and screenshot `room_setpoint_missed` (numbers still shown); set R2 back to 4,000 and to Transfer (RC-V9): the Airflow field disappears, Calculate gives no issue, R2's room temperature is 74.8 F; set R1 to Transfer too (RC-V12): `flow_undetermined` on R1 and R2, screenshot; repeat one step in SI (L/s).
6. Check that switching the airflow mode empties the Airflow field, and that Transfer shows no Airflow field.

Screenshots go under `docs/tasks/t_4481dc44/`. Name tester test files `*.tester.test.ts(x)`.

## Edge cases and failure paths

- Switch Air side → Direct load → Air side: the Air side values are the defaults again, not the old ones.
- Typing in Airflow, then switching the mode without leaving the field: the draft is not written to the room (the op only writes `airflow_cfm` in User airflow mode; tested).
- A coil of the Water view and Airside view show the same Inspector (same `Details`).
- Esc inside a field must not close anything else.
- An empty Airflow field in User airflow mode is not an error in the UI; the engine reports it on Calculate.

## Full suite

```
cd ui && npm test
```
Expected: `Test Files  111 passed (111)`, `Tests  2245 passed (2245)`. CI: `ci` and `portability (windows)` green on the final head; ignore `portability (macos)`.

## Round 1 additions (architect fix round)

- R1-1: select RC-S C1 + C2 (both Air side), Water view and Airside view: Inspector shows "2 objects selected", no Coil type, no Load, no Connectors. Same for a Direct load + Air side pair. Two Direct load coils still show "2 coils selected" with Load.
- R1-2: on an Air side coil open Advanced, type `0` in Maximum water flow, collapse Advanced: the summary reads "Advanced — fix the value below" and Calculate is disabled.
- Owner guide steps 2, 5, 7, 8, 9, 10 were corrected; replay them literally.
- Full suite: `cd ui && npm ci && npm test` expects 113 files, 2288 tests passing (plus lint, typecheck, build clean).
