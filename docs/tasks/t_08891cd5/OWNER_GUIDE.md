# V2.1.1-T7: Results show the derived duty (owner guide)

Kanban card: t_08891cd5 · Branch: `feat/v2-1-1-t7`

## What changed and why

Coils and rooms no longer have a Mode field, so the Results now say what each one is doing (R31.4). After Calculate you see **Duty: Cooling**, **Duty: Heating** or **Duty: None** in two places: as the last line of the result card under each coil and room on the canvas, and as the first line of **Results** in the Inspector when you click one.

- **Room and Direct load coil:** from the sign of the load you typed. Positive is Cooling, negative is Heating, 0 is None.
- **Air side coil:** from the calculated air temperatures. Leaving air below entering air is Cooling, above is Heating, equal is None.

No calculated number changes. The engine, the API and the file format are untouched.

## Run it

Start the API **before** you press Calculate. From the repo root, in one terminal:

```
cargo run -p fluid-api
```

In a second terminal:

```
cd ui
npm ci
npm run dev
```

Open the address it prints (usually http://localhost:5173).

## Manual checks

All files are in `schema/examples/v4/valid/`. Rooms are in the Airside view.

1. **Cooling.** Open `rc-s.json` and press Calculate. Switch to **Airside** and open the **Inspector** tab. Click C1, C2, R1, R2 and R3 in turn. Expected: each shows "Duty: Cooling". Switch to **Water** and click CH1 (the chiller is not shown in Airside). Expected: Results, but no Duty line.
2. **Direct load, heating.** Open `ac5-parallel-coils.json` and press Calculate. Click C1, C2 and C3. Expected: "Duty: Heating" on each (their loads are negative). Load in the Results still shows a positive number, as before.
3. **Direct load, cooling.** Open `ac5-two-rooms.json` and press Calculate. Click C2 and C3. Expected: "Duty: Cooling".
4. **Air side coil, heating.** Open `rc-r2.json` and press Calculate. Click C1. Expected: "Duty: Heating"; the air goes from 70.0 F to 95.0 F. Click R1. Expected: "Duty: Heating".
5. **None.** Open `rc-s.json`. Click R2, set Airflow mode to User airflow, the airflow to `600` and the load to `0`, then press Calculate. Expected: R2 shows "Duty: None", and C1 still shows "Duty: Cooling".
6. **On the canvas.** Open `rc-s.json`, press Calculate and choose the Airside view. Expected: the cards under both coils and all three rooms end with "Duty: Cooling". In the Water view, both coils show it and the chiller does not.
7. **It behaves like the rest of the card.** Zoom in and out. Expected: the duty keeps its size and stays right below the other lines. Press **Show results** in the toolbar. Expected: the cards and duties disappear; press again and they return.

## Files worth reading (in order)

1. `ui/src/results/duty.ts`: the two rules, and which one applies to which object; `useDuty` looks the object up in the drawing.
2. `ui/src/results/ObjectResults.tsx`: the new line in the Inspector.
3. `ui/src/canvas/nodes/ComponentNode.tsx`: the new line on the canvas card.
4. `ui/src/canvas/canvas.css`: `.node-duty`, which places it below the other lines at every zoom.
5. `ui/src/results/format.ts`: the three labels.
6. `ui/src/results/duty.test.ts`: the acceptance criteria against the pinned examples.
7. `ui/src/results/dutyDisplay.test.tsx`: what the Inspector shows.
8. `ui/src/canvas/nodes/dutyCard.test.tsx`: what the canvas cards show.

## Known limits

- **Cards are one line taller.** Where objects sit close together, a pipe, duct or component below a card can cover its duty, for example the Conference room (R2) in `rc-s.json`. Cards already ran into things below them on crowded drawings; moving cards is outside this task.
- **No Duty checkbox in Preferences.** The duty shows whenever the card shows any other value. If you untick every card value, the card and its duty both go. Whether Duty should get its own checkbox is an open question for the architect.
- **You will not see "Duty: None" on an Air side coil in the cases tried so far.** A coil that is off takes no water, and in the one-coil example tried the engine then reports `zero_flow` errors on its pipes instead of results (known risk 72.1-2 in the plan). The rule is in place and tested with a made-up result.
- The main `docs/OWNER_GUIDE.md` is not updated here. V2.1.1-T14 adds signed loads and duty to it.
- Checked in headless Chromium at zoom 0.5, 1 and 2, in the light theme only. Not checked by me: the dark theme, Safari, and Windows (CI runs the tests there).
