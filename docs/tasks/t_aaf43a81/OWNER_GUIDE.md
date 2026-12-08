# Owner guide: V2.1-T12 Results: rooms, ducts, Air side coils, SI

## What changed and why
After Calculate, the app now shows air results as well as water results. This is UI only; the engine, API and schema are untouched.

- **Room** cards show mass flow, CFM (L/s in SI) and supply → return temperature.
- **Duct** labels read `lb/hr · CFM · F`.
- **Duct junction** cards show mass flow and temperature.
- **Air side coil**:
  - in the **Airside view** the card shows the air values: air mass flow, CFM, and air in → out;
  - in the **Water view** it shows the water values, as before;
  - a **Direct load** coil in the Airside view stays dimmed with no card.
- **Inspector Results** for a room gain an **Airflow mode** row (Calculated, User airflow, Transfer). In User airflow and Transfer modes, "Return temperature" is called **Room temperature**.
- An Air side coil in the Airside view gets three groups, **Air side**, **Water side** and **Coil** (Effectiveness, UA).
- **Issue messages in SI** now convert CFM (to L/s) and BTU/hr·F (to W/K). Temperature differences are converted as differences: "within 0.1 F" becomes "within 0.1 K", and "0.1 F apart" becomes "0.1 K apart", never an absolute temperature like -17.7 °C.

## Run it on the Mac
```
cargo run -p fluid-api            # terminal 1 (the engine)
cd ui && npm ci && npm run dev    # terminal 2, then open http://localhost:5173
```
Load a drawing with **Open file…** from `schema/examples/v3/valid/`, then press **Calculate**.

## Manual checks
| # | Do this | Expect (IP) | Expect (SI: switch Units to SI) |

> Rows 6 and 7 need T11 (PR #91: the room Inspector panel, the coil type and Air side fields) merged as well; the cards, canvas labels and `rc-s.json` rows work with T12 alone.
|---|---|---|---|
| 1 | Open `rc-s.json`, switch to **Airside**, Calculate | Room R1 card: `4,994 lb/hr`, `1,080 CFM`, `55.0 → 75.0 F`. Coil C1 card: `7,932 lb/hr`, `1,778 CFM`, `73.9 → 55.0 F`. Duct D2 is labelled `4,994 lb/hr · 1,080 CFM · 55.0 F`. | R1: `0.629 kg/s`, `509.7 L/s`, `12.8 → 23.9 °C`. C1: `0.999 kg/s`, `839.3 L/s`, `23.3 → 12.8 °C` |
| 2 | Switch to **Water** (same result) | Coil C1 card: `3,334 lb/hr`, `6.66 GPM`, `44.0 → 54.8 F` | `0.420 kg/s`, `0.420 L/s`, `6.7 → 12.7 °C` |
| 3 | Airside, click coil C1 | Results: group **Air side** (Air mass flow, Air flow, Entering air, Leaving air, Load), **Water side** (…, Water dT `10.8 F`), **Coil** (Effectiveness `0.632`, UA `2,451 BTU/hr·F`) | Water dT `6.0 K`, UA `1,292.8 W/K` |
| 4 | Untick **Show results** in the Display options | Every card and duct label disappears in both views | same |
| 5 | Change **Decimal places** to 2 | R1 card: `4,994.19 lb/hr`, `1,080.03 CFM`, `55.00 → 75.00 F` | |
| 6 | Open `rc-v4-setpoint-miss.json`, Airside, Calculate, click R2 | **Airflow mode: User airflow**, **Room temperature 76.3 F**. R2 has an amber outline. Issues panel lists the `room_setpoint_missed` warning | Room temperature `24.6 °C`; the warning says `airflow of 619.7 L/s it reaches 24.6 °C, not its 23.9 °C setpoint` |
| 7 | Open `rc-v9-series-transfer.json`, Calculate, click R2, then R1 | R2: **Airflow mode: Transfer**, **Room temperature 74.8 F**. R1: **Airflow mode: Calculated**, **Return temperature** | |
| 8 | Any air error mentioning "within 0.1 F ... at least 0.1 F apart" (for example a room whose setpoint equals its supply air), in SI | | `within 0.1 K`, `0.1 K apart`; the room's own temperatures in °C |

## Files worth reading, in order
1. `ui/src/results/format.ts`: the line, label and row builders, now with a `view` parameter (default Water = today's output).
2. `ui/src/results/ObjectResults.tsx`: the Inspector groups.
3. `ui/src/canvas/nodes/ComponentNode.tsx`, `JunctionNode.tsx`, `ui/src/canvas/PipeLayer.tsx`: pass the view; ducts get labels.
4. `ui/src/units/messages.ts`: CFM, BTU/hr·F, the `within ` prefix and ` apart` suffix.
5. `ui/src/model/schema.ts`, `ui/src/results/issues.ts`: `results` now typed as every result kind (type-only widening).
6. Tests: `ui/src/results/airsideFormat.test.ts`, `airsideCards.test.tsx`, `ui/src/units/messages.air.test.ts`.

## Known limits
- A flow arrow on ducts is not drawn (this task only adds the label; arrows are not in the T12 file list).
- The Inspector shows an Air side coil's three groups (Air side, Water side, Coil) in BOTH views (architect ruling on 60.5, round 1). Only the canvas card changes with the view; the Water-view card keeps the water lines.
- The Inspector is another task's (T11) file; `ObjectResults` is the part of it that shows results, and is tested directly.
- Real-browser checks of RC-S, RC-K, RC-V1, RC-V4 and RC-V9 are the tester's job; my tests use the engine-produced result fixtures in `schema/examples/v3/results/`.

## Round 1 (architect changes)
- `ui/src/units/messages.ts`: comma-grouped numbers (`200,000 BTU/hr`) and `between A and B F` ranges now convert in SI, so no IP leftovers.
- `ui/src/results/format.ts`: an Air side coil shows the Air side, Water side and Coil groups in both views.
- Tests: an engine-emitted sample for each new message template in `messages.air.test.ts`; Water-view Inspector tests in `airsideCards.test.tsx` and `airsideFormat.test.ts`.
- Room steps (rows 6-7) need T11 merged as well; the build-in-app walk moves to V2.1-T13.
