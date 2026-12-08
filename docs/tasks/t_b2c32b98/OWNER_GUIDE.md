# Owner guide: V2.1-T15 Rooms in series and the room airflow modes

Card `t_b2c32b98` · fix round 1 `t_59833bde` · branch `feat/v2-1-t15-series-rooms` · draft PR "V2.1-T15: Rooms in series and the room airflow modes".
This card adds to the v3 file format (two optional room fields, one result field, one warning code), so it needed your approval before it merges. **Your blanket approval of 2026-12-08 covers T15**, including the round-1 change below (a water source stream whose first guessed flow is negative but whose real flow is positive now solves, as it did in v1).

## Round 1 in plain words (what is new since the first review)

The architect and the reviewer found that the engine decided some things by *what kind of part* it was looking at (a Transfer room, a Calculated room) instead of by *what the part does*. You asked for the opposite (SPEC R19.4): the loop logic should never have one-off cases; new parts should plug in by declaring their role. Round 1 does that:

- **Parts declare roles.** A load fixes a flow; a source fixes a temperature; a **pass-through** takes whatever flows and adds its heat (today: a Transfer room); a part that **sets its outlet state** brings its outlet to a fixed condition (today: a Calculated room). The lead-in rule, the "nothing sets the flow" rule and the orientation all use these roles. A mode or kind now appears only in a part's own flow rule, its input checks and its message wording.
- **A direction is judged on real flows, never on a guess.** Before, a Transfer branch could be refused because the *first rough guess* of its flow had the wrong sign (the reviewer's case, RC-V16). Now the first guess only picks directions for branches with nothing in them; every branch with a part in it is judged once real flows exist. RC-V16 solves.
- **One reverse-flow message.** If the real flows do need a part to run backwards, the error says which part, how much, and which junction forces it, in the same words for a boiler, a coil outlet or a room (RC-V17, below).
- **The setpoint warning is on every room.** A Calculated room that follows another room's flow can miss its setpoint (the flows match only within 0.5 CFM), and now says so (RC-V18).
- **The result contract wording** says exactly what `return_temp_f` is in each mode.

### The reverse-flow error, as a walkthrough (RC-V17)

`schema/examples/v3/engine-invalid/rc-v17-room-pulls-air-backwards.json` is a coil C1 feeding two rooms in parallel (R1 and R2) and a Transfer room R3 that takes whatever air is left. R1 gets 4994 lb/hr from the coil. R2 now needs 6243 lb/hr, which is more than R1 supplies, so the only way to get the extra 1249 lb/hr is to pull it *backwards* through R3. The error (on D6 and D7, the ducts either side of R3) reads: "Duct D6: the real flows need 1248.549 lb/hr to run backwards through Room R3 (out port to in port). At duct junction DJ2, … the other ducts take 6242.744 lb/hr out but bring only 4994.195 lb/hr in, and the difference can only come back through this stream. Reverse flow through a component is not allowed: lower the flow taken out at DJ2, or give DJ2 another supply."
What it means: the drawing is connected correctly, but the loads ask for impossible airflow. What to change: lower R2's load (RC-V16 is the same drawing with R2 at 16,000 instead of 30,000, and it solves) or give DJ2 another supply of air. Reconnecting R3 will not help.

## What changed (the original T15), in plain words

Until now the engine treated two rooms on the same duct stream like two coils in series: the first room fixed the air flow, and a second room had to need almost exactly the same flow, or the engine refused the drawing. That was wrong in two ways. It judged the second room by the air at the coil, not the air that really reaches it (the first room's return air), so a pair that matches exactly was refused. And 0.5 % was too loose for the return air to hit its setpoint.

Now, as you decided on 2026-12-08, every room has an **airflow mode**:

- **Calculated** (the default): the room needs the flow that brings its return air to its setpoint. This is what every existing drawing does.
- **User airflow**: you type the airflow, in CFM at the room's own supply-air temperature. The room's return air is whatever temperature results. If that misses the setpoint by more than 0.5 °F you get the warning `room_setpoint_missed`, and the numbers are still shown. (Round 1: the same warning now applies to *every* room, so a Calculated room that only follows another room's flow gets it too when it misses; a Calculated room that sets its stream's flow (the first flow-setting room of the stream) never does; a User airflow room can.)
- **Transfer**: the room fixes no flow. It takes whatever flow the duct stream it sits in carries, set by the other rooms. It applies its load exactly like User airflow, shows the resulting room temperature, and gets the same 0.5 °F warning. It cannot cause a mismatch.

Rules for rooms in series (transfer air):

- The first Calculated or User airflow room of a stream **sets the flow**. Later ones must **match it within 0.5 CFM** (measured at the later room's supply-air temperature). If not, both rooms get a `flow_conflict` error that names the other. Only the follower's message quotes the matching CFM (for example "1312.6 CFM at this room's 72.0 F supply air"); the first room's message just says the flow is different, because the number it would need depends on the follower's own supply air. The follower's message also offers the fixes: set the downstream room to Transfer, or User airflow at that CFM, or give the difference another path such as a bypass duct.
- A Transfer room just before a Calculated room is handled in one energy balance, so it never causes divergence. The closed form removes iteration on that run of Transfer rooms only; mixing of air from other branches upstream is still iterated as before.
- A duct loop or branch whose rooms are **all** Transfer has nothing that sets its flow: each of those rooms gets a `flow_undetermined` error. A Transfer room whose flow the junction balance fixes (for example on the common return) is fine.
- Water coils in series are unchanged (same 0.5 % rule, same messages), and the old golden files are byte-identical.

**The UI does not show any of this yet** (that is V2.1-T11 and T12). The room Inspector has no Airflow mode field. What exists is the engine, the file format, the schema and the TypeScript types. The engine numbers do not reach an API response until V2.1-T7 either (a drawing with an Air side coil still ends in the temporary "Airside calculation is not available in this build yet" error). So you see the new behaviour through the **error responses** below and through **`cargo test`**, which prints nothing but checks every number against the hand-worked reference in `docs/reference/series_rooms_ref.out.txt`.

## How to run it on the Mac

```
cd <your fluid checkout>
git fetch origin && git checkout feat/v2-1-t15-series-rooms
cargo test --workspace            # 519 tests pass
cargo test -p fluid-engine --test series_rooms   # 50 tests (39 from round 0, 11 new in round 1)
cd ui && npm ci && npm test       # 2156 tests pass (106 files, as CI ran on 90b1ee4; round 0 had 2153); the UI is untouched in round 2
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

**5. Round 1: the reverse-flow error.**

```
curl -s -X POST -H 'Content-Type: application/json' \
  --data-binary @engine-invalid/rc-v17-room-pulls-air-backwards.json \
  http://127.0.0.1:9123/api/v1/calculate
```

Expected: HTTP 200, `status: invalid`, exactly two `reverse_flow` errors (D6, then D7), each with `related_ids: ["R3"]` and the message quoted in the walkthrough above. Then `valid/rc-v16-transfer-branch-forward.json` (R2's load 16,000 instead of 30,000): only the temporary Airside error, because the engine now solves it (`cargo test -p fluid-engine --test series_rooms rc_v16` checks the numbers: R3 carries 1664.73 lb/hr forward).

**6. Nothing else moved.** `git diff origin/main -- engine/tests/golden api` prints nothing, and any v1 or v2 file that solved before calculates exactly as before; the only water changes are the plan-approved ones of PLAN 67.10.2: a source stream whose proxy flow is negative but whose real flow is positive now solves, and a source reversal uses the new reverse-flow text.

## Files worth reading in the diff, in order

1. `docs/PLAN.md` sections 67 and 67.10 (already on main): the decisions.
2. `engine/src/graph.rs`: the roles `is_load()`, `is_source()`, `series_rule()` and, new in round 1, `is_pass_through()` and `sets_outlet_state()`.
3. `engine/src/orient.rs`: `orient(flows, judge)` (the one place that decides a direction) and `reverse_flow_issues` (the one message).
4. `engine/src/lib.rs` and `engine/src/system.rs`: the two stage-4 loops, now identical in shape and with no reverse-flow decision of their own.
5. `engine/src/flow.rs` and `engine/src/solve.rs`: lead-in and iteration chosen by role (`is_pass_through()`, `sets_outlet_state()`).
6. `engine/src/system.rs` `setpoint_warning`: no mode condition any more.
7. `engine/src/drawing.rs`, `net.rs`, `thermal.rs`, `result.rs`, `units.rs`: the original T15 changes (mode, input checks, one string each, the new code).
8. `schema/*.v3.schema.json`, `schema/examples/v3/**` (new: RC-V16, RC-V17), `docs/SCHEMA.md` 8.2–8.3.1, `README.md`: the contract and the docs.
9. `engine/tests/series_rooms.rs`: 50 tests, the hand-worked cases RC-V1…RC-V18, the permutation and source-text tests.

## Scope note (what this PR also touches, and why)

Besides the engine, the PR carries the schema and SCHEMA.md, the README section on airflow modes and reverse flow, and two small test edits that the plan grants (PLAN 67.4.6: the serialized-strings list in `contract.rs` and the value-invalid fixture list in `contract_v3.rs`). It also carries the UI **parity test** (`ui/src/model/schema.v2.test.ts`, which checks the TypeScript airflow modes equal the schema's) and the TypeScript type changes in `ui/src/model/schema.ts`. Round 1 touches no UI file. It adds one arm to `contract_v3.rs` for RC-V17 and changes `lib.rs`, which the plan allows for `calculate_traced` only.

## Known limits and what is not tested

- No UI: you cannot pick a mode in the Inspector yet (V2.1-T11), and results do not show the mode or the "Room temperature" label (V2.1-T12).
- Air numbers are not in API responses until V2.1-T7; the checks are the Rust tests.
- A file that uses the new fields is refused by a build from before T15 (closed objects). That is the additive-within-v3 decision of 67.4.5; no released build is affected.
- **Known limitations kept on purpose (PLAN 67.10.5, 67.10.6):** RC-V19 (a branch that is forward at convergence but backwards on the very first pass at the seed temperatures is refused with `reverse_flow`; the proposed V2.1-T16 would fix it, pending your approval, Q-V2.1-15) and RC-V20 (two rooms whose first-guess flows cancel exactly give `zero_flow`; Q-V2.1-14). Neither is built or pinned by a test.
- Not tested by a person: the Windows CI job (it runs on the PR).
