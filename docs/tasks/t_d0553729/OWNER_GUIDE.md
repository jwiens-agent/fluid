# Owner guide: V2.1-T6 Air network: rooms and coil air outlets

Card t_d0553729, branch `feat/v2-1-t6-air-network`.

## What changed and why

Before this card the engine could draw rooms, ducts and duct junctions (schema v3) but refused to calculate any of them: every Airside object got a "not available in this build yet" error. Now the engine calculates the **air network**: how much air each room needs, what temperature the air has in every duct, and how much air each Air side coil must move. It uses the same flow and temperature code as the water side (one engine, two fluids), so air is solved exactly the way water is.

The rule for a room is the one from the plan (section 56): the room's setpoint fixes the temperature of the air leaving it, so the air flow is

    air flow = room load / (cp x |room setpoint - supply air temperature|)

(the absolute value: the difference is positive for a cooling room and negative for a heating room)

with cp = 0.240279 BTU/(lb F) for dry air. Each Air side coil is a source of air at its leaving-air setpoint.

**What you still do not see yet.** The water side of an Air side coil (how much water it needs) is the next card (V2.1-T7). So a drawing with an Air side coil still ends with one "not available in this build yet" error **on the coil only** (rooms, ducts and duct junctions no longer get it), and the response has no numbers. The air numbers below are checked by the tests inside the engine, not yet in the HTTP response.

## The three reference cases, in plain numbers

The fixtures are `schema/examples/v3/valid/rc-r1.json`, `rc-r2.json` and `rc-n.json`. Air flow is in lb/hr; CFM is cubic feet per minute of air.

**RC-R1: one cooling room (the Office).** 24,000 BTU/hr, room at 75 F, coil supplies 55 F.
- Air flow: 24,000 / (0.240279 x 20) = **4,994.19 lb/hr**.
- In the supply duct (55 F): **1,080.03 CFM**. In the return duct (75 F): 1,122.00 CFM.
- The air returns to the coil at 75 F, exactly the room setpoint. The coil takes 24,000 BTU/hr out of it.

**RC-R2: one heating room (the Lobby).** 30,000 BTU/hr, room at 70 F, coil supplies 95 F.
- Air flow: 30,000 / (0.240279 x 25) = **4,994.19 lb/hr** (the same as RC-R1, because 30,000 / 25 = 24,000 / 20).
- Supply duct (95 F): **1,163.97 CFM**. Return duct (70 F): 1,111.51 CFM.
- The coil puts 30,000 BTU/hr into the air.

**RC-N: two cooling rooms on one coil.** Office 24,000 BTU/hr at 75 F, Conference 12,000 BTU/hr at 72 F, coil supplies 55 F. A duct junction splits the supply and another mixes the return.
- Office: 4,994.19 lb/hr (1,080.03 CFM). Conference: 12,000 / (0.240279 x 17) = **2,937.76 lb/hr** (635.31 CFM at 55 F).
- Total through the coil: **7,931.96 lb/hr**.
- The return air mixes to (4,994.19 x 75 + 2,937.76 x 72) / 7,931.96 = **73.889 F**. The return duct carries **1,778.30 CFM**.
- The coil takes 7,931.96 x 0.240279 x (73.889 - 55) = **36,000 BTU/hr**, which is 24,000 + 12,000: every BTU the rooms add, the coil removes.

## How to run it on the Mac and what to look at

1. In the repo folder, run the whole check: `cargo test --workspace`. Expected: every test passes (448; 27 of them are the new `engine/tests/airside_network.rs`).
2. Run only the new tests, with their names: `cargo test -p fluid-engine --test airside_network`. The names read as sentences, for example `rc_n_two_rooms_match_the_reference_and_the_balances_hold`.
3. Start the engine: `cargo run -p fluid-api`, then in another terminal send a drawing:
   `curl -s -X POST http://127.0.0.1:8080/api/v1/calculate -H 'content-type: application/json' --data-binary @schema/examples/v3/valid/rc-n.json`
   Expected: `"status": "invalid"`, no results, and exactly **one** error, on coil `C1`, saying the Airside calculation is not available in this build yet. Before this card the same file returned an error on every room, duct and duct junction.

## Manual checks, with the expected result

Edit a copy of `rc-r1.json` (the file is plain JSON) and send it as in step 3.

| Edit | Expected error |
|---|---|
| Room R1 `setpoint_f` from 75 to 50 (a cooling room cooler than the 55 F supply air) | `setpoint_wrong_side` on R1: "…it is set to cooling at 50.0 F, but the supply air reaching it is 55.0 F, which is warmer than the room…" |
| Room R1 `setpoint_f` 55.05 | `room_dt_too_small` on R1 (the supply is within 0.1 F of the room) |
| Delete the rooms and the ducts | `coil_no_air_flow` on C1 ("no duct is connected to its air ports") |
| Change duct D1's `a` end to `{"id": "CH1", "port": "out"}` (the chiller) | `invalid_port` on D1: "Duct D1 ends at chiller CH1, which has no air ports." |
| Add two rooms R2 and R3 (cooling, load 12000, setpoint 75) joined only to each other: duct D3 from R2 `out` to R3 `in`, and duct D4 from R3 `out` to R2 `in` | `no_source` on R2, R3, D3 and D4, one issue each: "Room R2 is not connected to any Air side coil. Connect it with ducts to a coil's air ports." |
| Set C1 to heating (mode `heating`, `entering_water_temp_f` 180) while the room is cooling | `setpoint_wrong_side` on C1: the coil is set to heat air that is already warmer than its setpoint |

Every error names the object, and the messages tell you what to change.

## Files worth reading, in order

1. `engine/src/system.rs` (new): the whole air stage in one place: checks across both drawings, structure of both networks, the air solve, the coil check, the result building, and the `coil_no_air_flow` mapping.
2. `engine/src/solve.rs`: the room flow rule (`room_flow`, `ROOM_MIN_DT_F`) and the not-converged wording for air.
3. `engine/src/net.rs`: `air_from_drawing` (the air network a drawing describes) and `water_structure_from_drawing` (the water network, used for structure checks).
4. `engine/src/orient.rs` and `engine/src/flow.rs`: the same checks as before, with air wording (rooms, ducts, "Air side coil") where the fluid is air. Water text is byte for byte what it was.
5. `engine/src/drawing.rs`: the dispatch (`calculate_drawing`) and the cross-drawing checks.
6. `engine/tests/airside_network.rs`: the 27 tests. Read the three `rc_…` tests first.
7. `docs/SCHEMA.md` 8.5 and 8.7: what a v3 request returns now.

## Decisions you may want to look at

- **Three existing tests were edited**, with your approval (the card comment of 2026-12-07): `engine/tests/contract_v3.rs`, the three tests that asserted the old "every air object gets the interim error". They now assert the new outcomes (an unconnected room gives two port errors; rc-s gives the interim error on its two coils only; a coil with no ducts gives `coil_no_air_flow`). The result fixture `interim-airside-not-available.result.json` was regenerated and now holds just those two coil errors. The golden files and `golden.rs` are byte-identical. The architect can overrule the exception.
- **When a room's supply air is within 0.1 F of the room setpoint**, even by being a hair on the wrong side, the error is `room_dt_too_small`, not `setpoint_wrong_side`. The plan lists both without saying which wins in that sliver.
- **A coil with no duct at all** gets one `coil_no_air_flow`. A **room** with no duct at all gets the two port errors (`port_unconnected` on its `in` and `out` ports), because the plan only names the coil for the single-error rule.
- The first orientation of an air network guesses each duct's direction from the ports (a room's `in` is supply). If a pass of the solve needs a duct to run the other way the engine re-orients, exactly as the water side does.

## Known limits and not tested

- No water numbers, no coil effectiveness, no `air_side` block yet: V2.1-T7.
- The air results (rooms, ducts, duct junctions) are not in any HTTP response yet; they are tested through `fluid_engine::system::solve_air`.
- `not_converged` on the air side is tested only with an iteration limit of 0; no hand-made drawing needs more than a few passes (air flows only depend on temperatures through mixing).
- The id-pattern check (V2.1-T14, PR #73) is not built; this card adds no ids that break it.
- Windows numbers: the new tests use tolerances (1e-6, 1e-9), never exact float equality on computed numbers.
