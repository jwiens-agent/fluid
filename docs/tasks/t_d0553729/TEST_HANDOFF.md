# Test handoff: V2.1-T6 Air network: rooms and coil air outlets

Card: t_d0553729. Branch: `feat/v2-1-t6-air-network`. Base: origin/main e792c96 (T1 to T5), with origin/main 4393de1 (PR #73, plan text only) merged in.
Read `docs/PLAN.md` sections 56, 58.1, 58.2, 59.4 and 62.4, and V2.1-T6 (acceptance criteria 1 to 6). `docs/SCHEMA.md` 8.5 and 8.7 describe the new behaviour.

## What to know first

- The air solve exists for rooms, ducts, duct junctions and Air side coils. The **water stage that couples the coils is V2.1-T7**, so a drawing whose air solve succeeds still returns `status: "invalid"` with **one interim `invalid_parameter` per Air side coil** (field `parameters.coil_type`, "… the Airside calculation is not available in this build yet. …"), and no numbers. This is PLAN 59.4 and is not a defect. The room, duct and duct junction numbers are therefore checked through the engine API `fluid_engine::system::solve_air(&Drawing)`, which `engine/tests/airside_network.rs` calls. They are not in the HTTP response yet.
- **Exception to "existing tests pass unedited" (owner decision, card comment of 2026-12-07 23:39).** PLAN 58.2 and 59.4 say the interim error shrinks to the coil in T6. Three tests in `engine/tests/contract_v3.rs` asserted the old interim and could not pass any more. Only these three tests were edited, only in their expectations and names:
  1. `a_v3_drawing_with_a_room_is_invalid_with_the_interim_message_and_no_numbers` is now `a_v3_drawing_with_an_unconnected_room_gets_the_air_port_errors_and_no_numbers`: water-only plus one room with no ducts gives two `port_unconnected` errors on R1 (`ports.in`, `ports.out`).
  2. `every_airside_object_of_rc_s_gets_one_interim_error` is now `rc_s_ends_in_the_interim_error_on_its_two_air_side_coils_only`: rc-s gives the interim error on C1 and C2 only.
  3. `an_air_side_coil_alone_is_interim_too` is now `an_air_side_coil_with_no_air_objects_has_no_air_flow`: the two coils of rc-s with the air arrays emptied give `coil_no_air_flow` on C1 and C2.
  The fixture `schema/examples/v3/results/interim-airside-not-available.result.json` was regenerated from the engine (two errors, C1 and C2). The architect can overrule this exception. Verify it with `git diff origin/main -- engine/tests` (only `contract_v3.rs`, only those three tests and their comment block, plus the new `airside_network.rs`).
- Files outside PLAN 62.1's T6 list that the build needed: `engine/src/lib.rs` (one line, `pub mod system;`), `engine/src/drawing.rs` (the dispatch in `calculate_drawing`, and the cross-network checks moved into reusable functions; no id-attribute edits, so nothing for T14 to collide with), `engine/src/flow.rs` (air wording of the flow errors), `README.md`, `docs/SCHEMA.md`, `engine/tests/contract_v3.rs` (above). `graph.rs` and `validate.rs` are untouched.

## Setup (exactly as typed)

```
cd <repo>
git checkout feat/v2-1-t6-air-network
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt clean, clippy clean, **448 tests passed, 0 failed** (the sum of every `test result:` line). New in this card: `engine/tests/airside_network.rs` with **27** tests (421 before). `contract_v3.rs` still has 28, `golden.rs` 9, `net_core.rs` 14, `api/tests/http.rs` 18.

Never use [skip ci]. Ignore `portability (macos)`; the final head needs green `ci` and `portability (windows)`.

Unchanged and must stay green: `git diff origin/main -- engine/tests/golden engine/tests/golden.rs` must be empty.

## Test cases

Run one file with `cargo test -p fluid-engine --test airside_network`. Expected `27 passed`.

### AC1 RC-R1: one cooling room (`rc_r1_cooling_room_matches_the_reference`)
Input `schema/examples/v3/valid/rc-r1.json`: chiller 44 F, Air side coil C1 (cooling, setpoint 55 F), room R1 24,000 BTU/hr cooling at 75 F, ducts D1 (C1.out to R1.in) and D2 (R1.out to C1.in).
Expected (1e-6 relative): R1 mass flow **4994.194831 lb/hr**, **1080.03097 CFM** at 55 F; supply 55 F; return 75 F within 1e-9 F; load 24,000. D1: 4994.194831 lb/hr, 55 F, 1080.03097 CFM. D2: 4994.194831 lb/hr, 75 F, 1122.0008 CFM. Coil C1: air flow 4994.194831 lb/hr, entering 75 F, leaving 55 F, load 24,000 (1e-9).
Recompute by hand: m = 24000 / (0.240278972 x (75 - 55)).

### AC2 RC-R2: one heating room (`rc_r2_heating_room_matches_the_reference`)
Input `rc-r2.json`: boiler 180 F, coil C1 heating (setpoint 95 F), room R1 30,000 BTU/hr heating at 70 F.
Expected: m **4994.194831 lb/hr**, **1163.970657 CFM** at the 95 F supply; return 70 F within 1e-9 F; coil entering 70 F, leaving 95 F, load 30,000. Hand: m = 30000 / (0.240278972 x (95 - 70)).

### AC3 RC-N: two cooling rooms on one coil (`rc_n_two_rooms_match_the_reference_and_the_balances_hold`)
Input `rc-n.json`: R1 24,000 at 75 F, R2 12,000 at 72 F, coil setpoint 55 F, duct junctions DJ1 (supply split) and DJ2 (return mix).
Expected: R1 4994.194831 lb/hr; R2 **2937.761665**; total **7931.956496**; DJ2 mixed return **73.88888889 F**; coil air flow 7931.956496 lb/hr, entering 73.88888889 F; return duct D6 **1778.29807 CFM**; duct CFMs equal mass flow / density(T) / 60; mass balance at DJ1 and DJ2 within 1e-9 relative; coil load = 36,000 = m x cp x (T_in - T_set) within 1e-9; each room returns at its own setpoint within 1e-9 F.
Hand: 73.8889 = (4994.19 x 75 + 2937.76 x 72) / 7931.96.

Also: `the_rc_s_air_network_matches_the_coupled_reference_air_flows` (rc-s: C1 7931.956496, C2 4624.254473 lb/hr, C2 entering 74 F, 13 air results), `the_air_solve_does_not_depend_on_the_order_of_the_records` (arrays reversed and two duct ends swapped give the same numbers, the swapped duct reads `b_to_a`).

### AC4 errors (each test checks code, object_id, field and the exact message)
Every case also checks through `calculate_json` that the response is `invalid`, version 3, with no results and the same issues. Mutate the named fixture in memory:

| Test | Change | Expected |
|---|---|---|
| `setpoint_wrong_side_for_a_cooling_room` | rc-r1: R1 `setpoint_f` 50 | `setpoint_wrong_side`, R1, `parameters.setpoint_f`, "Room R1: it is set to cooling at 50.0 F, but the supply air reaching it is 55.0 F, which is warmer than the room. Lower the leaving air temperature of the coil that feeds it below the room setpoint, or set the room to heating." |
| `setpoint_wrong_side_for_a_heating_room` | rc-r2: R1 `setpoint_f` 100 | same code and field; "… set to heating at 100.0 F, but the supply air reaching it is 95.0 F, which is cooler than the room. Raise …" |
| `setpoint_wrong_side_for_a_coil` | rc-r1: C1 mode heating, nominal EWT 180 | `setpoint_wrong_side`, C1, `parameters.leaving_air_temp_f`, "Coil C1: it is set to heating with a leaving air temperature of 55.0 F, but the air entering it is already 75.0 F. Raise the leaving air temperature above the entering air temperature, or set the coil to cooling." Second half: rc-r2 with a cooling coil. |
| `room_dt_too_small` | rc-r1: R1 `setpoint_f` 55.05 | `room_dt_too_small`, R1, `parameters.setpoint_f`; 55.1 (exactly 0.1 F apart) is accepted |
| `no_source_for_a_room_with_no_coil` | rc-r1 plus rooms R2, R3 feeding each other through D3, D4 | four `no_source`: R2, R3 ("Room R2 is not connected to any Air side coil. Connect it with ducts to a coil's air ports."), D3, D4 ("Duct D3 is in a part of the Airside drawing with no Air side coil. Connect it, through ducts and duct junctions, to a coil's air ports."); a duct junction says "Duct junction DJ9 is in a part of the Airside drawing with no Air side coil. Connect it, through ducts, to a coil's air ports." |
| `coil_no_air_flow_with_no_ducts_is_one_error_not_two_port_unconnected` | rc-r1: `rooms` and `ducts` empty | exactly one `coil_no_air_flow`, C1, field null |
| `coil_no_air_flow_for_a_loop_without_rooms` | rc-r1: no rooms, C1.out to DJ1 to C1.in | one `coil_no_air_flow`, C1, `related_ids` ["D1","D2"] |
| `invalid_port_for_a_duct_on_a_direct_load_coil` | rc-r1 plus a Direct load coil C2 and a duct D3 from C2.out | `invalid_port`, D3, field `a`, "Duct D3 ends at coil C2, which is a Direct load coil and has no air ports."; a duct end on chiller CH1: "Duct D1 ends at chiller CH1, which has no air ports." |
| `invalid_port_for_a_pipe_on_a_room` | rc-r1: P1 end `b` is R1 | `invalid_port`, P1, field `b`, "Pipe P1 ends at room R1, which has no water ports." |
| `duplicate_id_across_a_room_and_a_pipe` | rc-r1: room id renamed P1 | `duplicate_id`, P1, field `id`, "A room `P1` uses an id that already belongs to a pipe. …" |
| `temperature_out_of_range_uses_the_air_range_and_words` | rc-r1 plus R2 282,000 BTU/hr at 290 F in series after R1 | `temperature_out_of_range`, R2, "… the air leaving it would be outside the supported -99.67 to 302 F range (duct D3). …" |
| `rooms_in_series_that_need_different_flows_…` | R1 then R2 (12,000 at 72 F) in series | `flow_conflict`, R2, related ["R1"], air wording |
| `ducts_that_join_two_out_ports_…` | D1 C1.out to R1.out, D2 R1.in to C1.in | two `direction_conflict` (D1, D2) with "no air can flow through it" |
| `an_unconnected_room_port_and_a_branching_port_…` | last duct removed; a second duct on C1.out | `port_unconnected` ("Room R1: the `out` port (return air) has no duct. …"), `port_multiple_pipes` |
| `problems_in_both_drawings_are_reported_together` | rc-r1: pipe P2 removed and R1 setpoint 400 | `port_unconnected` on CH1 and C1 (water) and `invalid_parameter` on R1 `parameters.setpoint_f` (air), in one response |
| `not_converged_names_a_room_in_air_words` | rc-n with an iteration limit of 0 | `not_converged`, air wording |

Decision to confirm (the plan does not say which wins): a room whose supply air is within 0.1 F of its setpoint is `room_dt_too_small` even when it is on the wrong side by that little (so exactly equal is `room_dt_too_small`, not `setpoint_wrong_side`). `setpoint_wrong_side` needs the supply more than 0.1 F on the wrong side.

### AC5 same code (`airside_network.rs`, last tests)
- `the_air_solve_gives_what_flow_solve_flows_and_solve_thermal_give_on_the_same_network`: RC-N rebuilt by hand as a `Network` of `Room`/`CoilAirOutlet`, run through `validate_network`, `flow::solve_flows` and `thermal::solve_thermal`, equals the `system::solve_air` result (1e-12 mass, 1e-9 F).
- `there_is_no_air_specific_copy_of_the_solver`: `fn solve_flows(`, `fn solve_thermal(` and `fn iterate(` are each defined in exactly one source file; `solve.rs` calls both; `system.rs` defines none and uses `solve::iterate_or_reverse`. Read the diff of `system.rs`, `solve.rs` and `orient.rs` for the reviewer's reading.
- Golden files and `golden.rs` unchanged: see Setup. `git diff origin/main --stat -- engine/tests` lists only `contract_v3.rs` and `airside_network.rs`.

### AC6 CI
After your push: `ci` and `portability (windows)` finished green on the exact head (`gh pr view --json headRefOid` equals your local `git rev-parse HEAD`). Quote the job conclusions. Ignore macOS.

## The API, with the v3 room examples

```
cd <repo>
FLUID_ADDR=127.0.0.1:8080 cargo run -p fluid-api
```
In a second terminal, for each of `rc-r1.json`, `rc-r2.json`, `rc-n.json` and `rc-s.json` in `schema/examples/v3/valid/`:
```
curl -s -X POST http://127.0.0.1:8080/api/v1/calculate -H 'content-type: application/json' --data-binary @schema/examples/v3/valid/rc-r1.json
```
Expected: HTTP 200, `"version": 3`, `"status": "invalid"`, `"results": {}`, and exactly the interim error on the Air side coil(s): C1 for rc-r1, rc-r2, rc-n; C1 and C2 for rc-s. Nothing about rooms, ducts or duct junctions.

Error cases over HTTP (edit a copy of `rc-r1.json`): set `rooms[0].parameters.setpoint_f` to 50 (expect `setpoint_wrong_side` on R1); remove both `ducts` and `rooms` (expect `coil_no_air_flow` on C1); set `ducts[0].a.id` to `"CH1"` (expect `invalid_port` on D1, field `a`). All are HTTP 200 with `status: "invalid"`.

## Edge cases and failure paths to try beyond the list
- A room with `load_btu_hr` 0: `invalid_parameter` on `parameters.load_btu_hr` (`room_input_errors_are_invalid_parameter_with_the_field`).
- An air-only structure with a duct junction that only one duct touches: `junction_dead_end` with "Duct junction DJ1 has 1 duct(s); …".
- A duct with both ends on the same object: `invalid_pipe` ("Duct D1: both of its ends are on `C1`. Connect the duct to two different objects.").
- Reorder the `rooms`/`ducts` arrays in `rc-n.json`: the numbers must not change.
- A v1 or v2 request, or a v3 drawing with no Airside object: byte-identical to before (golden files).

## Round 1: exact 0.1 F gap

- `room_dt_too_small` now fires only when `|setpoint - supply| < 0.1 - 1e-9` (`ROOM_MIN_DT_TOLERANCE_F` in `engine/src/solve.rs`).
- Pass (no `room_dt_too_small`): cooling 55.1/55, 65.1/65, 75.1/75 (room/coil) and heating room 70/supply 70.1, room 95/supply 95.1. Test: `room_dt_exactly_point_one_is_allowed_for_any_setpoint`.
- Fail with the exact message: 65.099/65 cooling and room 70/supply 70.099 heating. Test: `room_dt_just_under_point_one_is_still_refused` (uses `solve_air` and `calculate_json`).
- Check order is unchanged (dT before wrong-side). Run `cargo test --workspace`: expected 450 passed, 0 failed.
- Owner guide: formula line uses `|...|`; the two-room `no_source` recipe is the R2/R3 ring (D3, D4).
