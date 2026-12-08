# Owner guide: V2.1-T15 Rooms in series and the room airflow modes

Card `t_b2c32b98` · branch `feat/v2-1-t15-series-rooms` · draft PR "V2.1-T15: Rooms in series and the room airflow modes".
This card needs **your approval before it merges**, because it adds to the v3 file format (two optional room fields, one result field, one warning code).

## What changed and why, in plain words

Until now the engine treated two rooms on the same duct stream like two coils in series: the first room fixed the air flow, and a second room had to need almost exactly the same flow, or the engine refused the drawing. That was wrong in two ways. It judged the second room by the air at the coil, not the air that really reaches it (the first room's return air), so a pair that matches exactly was refused. And 0.5 % was too loose for the return air to hit its setpoint.

Now, as you decided on 2026-12-08, every room has an **airflow mode**:

- **Calculated** (the default): the room needs the flow that brings its return air to its setpoint. This is what every existing drawing does.
- **User airflow**: you type the airflow, in CFM at the room's own supply-air temperature. The room's return air is whatever temperature results. If that misses the setpoint by more than 0.5 °F you get the warning `room_setpoint_missed`, and the numbers are still shown.
- **Transfer**: the room fixes no flow. It takes whatever flow the duct stream it sits in carries, set by the other rooms. It applies its load exactly like User airflow, shows the resulting room temperature, and gets the same 0.5 °F warning. It cannot cause a mismatch.

Rules for rooms in series (transfer air):

- The first Calculated or User airflow room of a stream **sets the flow**. Later ones must **match it within 0.5 CFM** (measured at the later room's supply-air temperature). If not, both rooms get a `flow_conflict` error that names the other and says the CFM that would match, and offers the fixes: set the downstream room to Transfer, or User airflow at that CFM, or give the difference another path such as a bypass duct.
- A Transfer room just before a Calculated room is handled in one energy balance, so it never causes divergence.
- A duct loop or branch whose rooms are **all** Transfer has nothing that sets its flow: each of those rooms gets a `flow_undetermined` error. A Transfer room whose flow the junction balance fixes (for example on the common return) is fine.
- Water coils in series are unchanged (same 0.5 % rule, same messages), and the old golden files are byte-identical.

**The UI does not show any of this yet** (that is V2.1-T11 and T12). The room Inspector has no Airflow mode field. What exists is the engine, the file format, the schema and the TypeScript types. The engine numbers do not reach an API response until V2.1-T7 either (a drawing with an Air side coil still ends in the temporary "Airside calculation is not available in this build yet" error). So you see the new behaviour through the **error responses** below and through **`cargo test`**, which prints nothing but checks every number against the hand-worked reference in `docs/reference/series_rooms_ref.out.txt`.

## How to run it on the Mac

```
cd <your fluid checkout>
git fetch origin && git checkout feat/v2-1-t15-series-rooms
cargo test --workspace            # 508 tests pass
cargo test -p fluid-engine --test series_rooms   # the 39 new tests
cd ui && npm ci && npm test       # 2153 tests pass (106 files)
```

Start the API in one terminal:

```
FLUID_ADDR=127.0.0.1:9123 cargo run -p fluid-api
```

## Manual checks, one per mode

Run these from `schema/examples/v3` in another terminal. Each ring is: Air side coil C1 (55 °F leaving air) → R1 → R2 → back to C1.

**1. Calculated (two Calculated rooms that need different flows).**
R1 = 24,000 BTU/hr cooling at 72 °F, R2 = 4,000 BTU/hr cooling at 75 °F.

```
curl -s -X POST -H 'Content-Type: application/json' \
  --data-binary @engine-invalid/rc-v2-series-calculated-mismatch.json \
  http://127.0.0.1:9123/api/v1/calculate
```

Expected: `status: invalid`, two `flow_conflict` errors, R1 first. R1 says it sets 5875.5 lb/hr but Room R2 needs a different flow; R2 says 1312.6 CFM at its 72.0 °F supply air, "but this room needs 5549.1 lb/hr to hold its 75.0 F setpoint", and offers "set this room to Transfer, or to User airflow at 1312.6 CFM, or give the difference another path, such as a bypass duct".

**2. User airflow.**
The same ring, R2 set to `"airflow_mode": "user", "airflow_cfm": 1250`.

```
curl -s -X POST -H 'Content-Type: application/json' \
  --data-binary @engine-invalid/rc-v3-series-user-mismatch.json \
  http://127.0.0.1:9123/api/v1/calculate
```

Expected: two `flow_conflict` errors; R2's field is `parameters.airflow_cfm` and it says "set this room's airflow to 1312.6 CFM". Now try the matching value: edit the file so R2 has `"airflow_cfm": 1313` (that is `valid/rc-v1-series-pair.json`):

```
curl -s -X POST -H 'Content-Type: application/json' \
  --data-binary @valid/rc-v1-series-pair.json http://127.0.0.1:9123/api/v1/calculate
```

Expected: only the temporary coil error ("Coil C1: it is an Air side coil, but the Airside calculation is not available in this build yet…"). That means the airflow matched (1313 CFM is 0.4 CFM from 1312.6). The cases `engine/tests/series_rooms.rs` check the numbers: stream 5875.523331 lb/hr, R2 return 74.83 °F, coil load 28,000 BTU/hr.
Leave the airflow out (`rc-v1…` with the `airflow_cfm` line deleted; or `engine-invalid/room-user-airflow-missing.json`): you get `invalid_parameter` on R2, "it is set to User airflow but has no airflow. Enter its airflow, or set it to Calculated or Transfer."

**3. Transfer.**
All-Transfer ring (nothing sets the flow):

```
curl -s -X POST -H 'Content-Type: application/json' \
  --data-binary @engine-invalid/rc-v12-all-transfer-ring.json \
  http://127.0.0.1:9123/api/v1/calculate
```

Expected: two `flow_undetermined` errors (R1, R2), field `parameters.airflow_mode`, "it is in Transfer mode, so it takes the air of its duct stream, but no room in Calculated or User airflow mode sets the flow of that stream…". Then a Transfer room after a Calculated one, `valid/rc-v9-series-transfer.json` (R2 Transfer):

```
curl -s -X POST -H 'Content-Type: application/json' \
  --data-binary @valid/rc-v9-series-transfer.json http://127.0.0.1:9123/api/v1/calculate
```

Expected: only the temporary coil error, so the Transfer room took the flow. Its numbers (checked in the tests): 1312.594514 CFM at its supply air, room temperature 74.83 °F, no warning.

**4. A bad value.**
`invalid/room-airflow-mode-unknown.json` (`"airflow_mode": "auto"`) gives HTTP 422 and one `schema_violation`. `invalid/room-airflow-cfm-zero.json` gives `invalid_parameter` "airflow must be a number greater than 0 CFM (got 0). Enter a positive airflow."

**5. Nothing else moved.** `git diff origin/main -- engine/tests/golden api` prints nothing, and any v1 or v2 file calculates exactly as before.

## Files worth reading in the diff, in order

1. `docs/PLAN.md` section 67 (already on main): the decisions.
2. `engine/src/drawing.rs`: `AirflowMode`, and the two optional room fields.
3. `engine/src/graph.rs`: the room's mode in the graph; `is_load()` is false for Transfer; `series_rule()` picks the water rule or the room rule by role.
4. `engine/src/flow.rs`: `series_streams`, `series_governors`, `lead_in`; a room follower carries its governor's flow with no comparison.
5. `engine/src/solve.rs`: the User airflow rule, the lead-in rule, the deferred followers in `iterate`, and `check_followers` with every message.
6. `engine/src/system.rs`: the `room_setpoint_missed` warning, `airflow_mode` in the room result, the all-Transfer error.
7. `engine/src/net.rs`, `orient.rs`, `thermal.rs`, `result.rs`, `units.rs`: input checks, proxies, one string each, the new code, one function.
8. `schema/*.v3.schema.json`, `schema/examples/v3/**`, `docs/SCHEMA.md` 8.1–8.3.1, `ui/src/model/schema.ts`: the contract.
9. `engine/tests/series_rooms.rs`: 39 tests, the hand-worked cases RC-V1…RC-V15.

## Known limits and what is not tested

- No UI: you cannot pick a mode in the Inspector yet (V2.1-T11), and results do not show the mode or the "Room temperature" label (V2.1-T12).
- Air numbers are not in API responses until V2.1-T7; the checks are the Rust tests.
- A file that uses the new fields is refused by a build from before T15 (closed objects). That is the additive-within-v3 decision of 67.4.5; no released build is affected.
- Two existing tests needed a one-line edit that 67.4.6 does not list (an expected-code list that needs `room_setpoint_missed`, and the "value error" fixture list that needs `room-airflow-cfm-zero.json`). I flagged both in the PR description and on the card; they are mechanical and need your OK.
- Not tested by a person: the Windows CI job (it runs on the PR).
