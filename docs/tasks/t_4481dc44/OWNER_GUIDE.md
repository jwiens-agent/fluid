# Owner guide: V2.1-T11 Inspector: rooms, coil type, Air side fields

Kanban card: t_4481dc44

## What changed and why

The Inspector (the side panel for the selected object) can now edit everything an Air side model needs. A **room** has Mode, Sensible load, Room setpoint and an **Airflow mode**: Calculated, User airflow (you type the Airflow) or Transfer (the room takes the air another room sends it). A **coil** has a **Coil type** (Direct load or Air side). Air side coils show the leaving air temperature, the nominal rating, the configuration, and under *Advanced* r_nominal, n_w, n_a and the **Maximum water flow**. The same fields show in the Water and the Airside view. Every typed field still saves only when you press Enter or leave the field.

This is UI only. The engine, the API and the file format are unchanged.

## How to run it on the Mac

```
cargo run -p fluid-api        # terminal 1
cd ui && npm run dev          # terminal 2
```
Open http://localhost:5173. Click **Open file…** and choose `schema/examples/v3/valid/rc-s.json` (two Air side coils, three rooms).

## Manual checks

1. **Room fields.** Switch to the Airside view, click room R1 "Office". *You should see* Name, Mode (Cooling), Sensible load 24000, Room setpoint 75, Airflow mode "Calculated", and no Airflow field.
2. **User airflow.** Set Airflow mode to User airflow. *An empty Airflow (CFM) field appears with the hint "At the room's supply-air temperature. Rooms in series must carry the same flow."* Type `1313` key by key: nothing is saved until you press Enter (or click elsewhere). Click the Inspector heading (outside any field), then press Ctrl/Cmd+Z: *the Airflow field is empty again and the mode is still User airflow.* Press Ctrl/Cmd+Z again: *Airflow mode is back to Calculated and the field disappears.*
3. **Transfer.** Set Airflow mode to Transfer. *The Airflow field disappears and a hint "Takes the airflow of its duct stream…" shows.* Back to User airflow: the Airflow field is empty again (it never pre-fills).
4. **Bad values.** In Airflow type `0` and press Enter. *"Must be greater than 0." shows, nothing is saved and Calculate is greyed out.* Press Esc: the field goes back. Room setpoint `400`: *"Must be between -99.67 and 302 F."*
5. **Two rooms.** Click R1, then Ctrl-click (Cmd-click on a Mac) R2. (Shift-click removes from the selection.) *"2 rooms selected"; fields with different values are empty ("mixed"). Setting Airflow mode applies to both; Airflow shows only when both are User airflow.*
6. **Same fields in both views.** Click coil C1 in the Water view and note its fields, then switch to the Airside view: *the same fields with the same values.* Change Capacity to 65000 + Enter in one view; it shows in the other.
7. **Coil type with ducts.** In the Airside view select C1 and set Coil type to Direct load. *Load / Design dT fields appear; the ducts D1 and D6 stay drawn but their ends on C1 are open (Calculate will report the open ends).* Click the Inspector heading, then press Ctrl/Cmd+Z: *C1 is Air side again with its RC-S values and the ducts are attached.* Now set Coil type to Direct load and then back to Air side: *the cooling defaults (leaving air 55 F, 24,000 BTU/hr, 4.8 GPM, 800 CFM, 44 F, 78 F).*
8. **Maximum water flow.** Open *Advanced* on C1 (still showing the cooling defaults from step 7). *The field is empty with the placeholder "2 × nominal = 9.6 GPM" (it follows the Water flow field; RC-S C1 as loaded, at 12 GPM, shows "2 × nominal = 24 GPM").* If you type `0` and collapse Advanced, the summary reads "Advanced — fix the value below" and Calculate stays disabled. Type `15`, Enter: saved. Clear it, Enter: removed. `0` shows "Must be greater than 0.". A value below the nominal flow is saved; Calculate then reports it as the engine's invalid-parameter message on the coil.
9. **Units.** In Preferences choose SI. *Labels become kW, L/s, °C; the placeholder reads "2 × nominal = 0.6057 L/s" for a 4.8 GPM coil; limits read "Must be between -73.1 and 150 °C."*
10. **Mixed coils.** Select one Direct load and one Air side coil: *"2 objects selected", no fields.* Two Air side coils (RC-S C1 and C2) also show "2 objects selected". Two Direct load coils still edit together.

## Files worth reading, in order

1. `ui/src/inspector/validation.ts`: one rule per field, SI limits rounded inward.
2. `ui/src/model/defaults.ts`: the Air side defaults (60.6).
3. `ui/src/model/ops.ts` (bottom): `setCoilType`, `setRoomAirflowMode`, `setRoomAirflow`, `setAirSideField`.
4. `ui/src/store.ts`: four thin actions that make each op one undo step.
5. `ui/src/inspector/AirSideFields.tsx`: the Air side fields and the shared typed field.
6. `ui/src/inspector/Inspector.tsx`: room fields, coil type select, view-aware lookup.
7. `ui/src/inspector/SameTypeView.tsx`: multi-edit of rooms and Direct load coils.
8. Tests: `ui/src/inspector/airside.test.tsx`, `room.test.tsx`, `roomAirflow.test.tsx`, `maxWaterFlow.test.tsx`, `validation.air.test.ts`.

## Known limits

- `store.ts`, `inspector.css`, `airflowText.ts` and the README paragraph are outside the 62.1 list; the architect granted them (PR #91 assessment).
- The cross-field rules (maximum flow at least the nominal flow, nominal temperatures, ε bound) are the engine's, as planned; the UI only checks single fields.
- Room results ("Airflow mode" row, "Room temperature" label) belong to V2.1-T12.
- The live engine steps (RC-K, RC-V1, RC-V9, RC-V12 with a real Calculate) are the tester's browser steps; I tested with a mocked engine response.
