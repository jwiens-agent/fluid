# V2.1.1-T7: Results show the derived duty (owner guide)

Kanban card: t_08891cd5 · Branch: `feat/v2-1-1-t7`

## What changed and why

Coils and rooms no longer have a Mode field, so the Results now say what each one is doing (R31.4). After Calculate, click a coil or a room: the first line of **Results** in the Inspector is **Duty: Cooling**, **Duty: Heating** or **Duty: None**.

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

1. **Cooling.** Open `rc-s.json` and press Calculate. Click C1, C2, R1, R2 and R3 in turn. Expected: each shows "Duty: Cooling". Click the chiller CH1. Expected: Results, but no Duty line.
2. **Direct load, heating.** Open `ac5-parallel-coils.json` and press Calculate. Click C1, C2 and C3. Expected: "Duty: Heating" on each (their loads are negative). Load in the Results still shows a positive number, as before.
3. **Direct load, cooling.** Open `ac5-two-rooms.json` and press Calculate. Click C2 and C3. Expected: "Duty: Cooling".
4. **Air side coil, heating.** Open `rc-r2.json` and press Calculate. Click C1. Expected: "Duty: Heating"; the air goes from 70.0 F to 95.0 F. Click R1. Expected: "Duty: Heating".
5. **None.** Open `rc-s.json`. Click R2, set Airflow mode to User airflow, the airflow to `600` and the load to `0`, then press Calculate. Expected: R2 shows "Duty: None", and C1 still shows "Duty: Cooling".

## Files worth reading (in order)

1. `ui/src/results/duty.ts`: the two rules, and which one applies to which object.
2. `ui/src/results/ObjectResults.tsx`: the new line in the Inspector.
3. `ui/src/results/format.ts`: the three labels.
4. `ui/src/results/duty.test.ts`: the acceptance criteria against the pinned examples.
5. `ui/src/results/dutyDisplay.test.tsx`: what the Inspector shows.

## Known limits

- **The duty is in the Inspector, not on the small cards on the canvas.** The plan says "Result cards show" the duty, but it also says the existing results tests pass unedited, and those tests fix the exact lines of the canvas cards. The plan's file list has only the Inspector's results component. Showing it on the canvas too would be a separate decision.
- **You will not see "Duty: None" on an Air side coil in the cases tried so far.** A coil that is off takes no water, and in the one-coil example tried the engine then reports `zero_flow` errors on its pipes instead of results (known risk 72.1-2 in the plan). The rule is in place and tested with a made-up result.
- The main `docs/OWNER_GUIDE.md` is not updated here. V2.1.1-T14 adds signed loads and duty to it.
- Not tested: the look in a real browser (the tester does that), and Windows (CI does that).
