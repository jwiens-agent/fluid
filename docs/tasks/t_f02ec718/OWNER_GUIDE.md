# Owner guide: V2.1-T7 Coupled solve and Air side coil results

Card `t_f02ec718`, branch `feat/v2-1-t7-coupled-solve`.

## What changed and why

Until now an Air side coil (a coil with air ports, rated by its nominal capacity, flows and temperatures) was only half calculated. The engine could work out how much **air** every room needs and how much air passes each coil, but it stopped there and answered every drawing with an Air side coil with a temporary "the Airside calculation is not available in this build yet" error.

Now the engine finishes the job in one call. It solves the air first (how much air, at what temperature), then solves the water for the whole drawing, where each Air side coil asks for exactly the water flow that its own heat-exchanger model needs to bring the air to its leaving-air setpoint. You get one answer: every room, duct, pipe, coil, boiler and chiller, with the Air side coils showing their water side and an `air_side` block (air flow, entering and leaving air, effectiveness, UA).

If a coil cannot reach its setpoint, the engine says so clearly: it names the coil, the limit it hit and what to change (`coil_capacity_exceeded`, `coil_water_temp_unusable`). Two Air side coils in series on the water side are refused (`airside_coils_in_series`); put them in parallel.

**Your principle R19.4 (no one-off cases).** The coil joins the water loop through the roles it declares (it is a load, so its flow comes from its own rule), not through its name. The loop code (`orient.rs`, `flow.rs`, `thermal.rs`, `validate.rs`) does not mention the Air side coil at all. The orientation guess (stage 3) calls the same seed-flow function as the first iteration pass, so there is no coil formula for it. The tests `coupled.rs` (source-text checks) and `system.rs` (`a_rated_coils_proxy_is_the_seed_steps_flow_bit_for_bit`) pin this.

The UI does not show any of this yet (that is T9 to T12). This is the engine and the HTTP answer.

## How to run it on the Mac

```
cd /Users/jwiens/hermes-workspace/repos/fluid
git checkout feat/v2-1-t7-coupled-solve
cargo build -p fluid-api
FLUID_ADDR=127.0.0.1:8080 ./target/debug/fluid-api
```

Leave that running, and in another terminal (from the same folder) use the commands below. `python3 -m json.tool` just makes the answer readable.

## Manual checks, with what you should see

### 1. An Air side coil solving with its chiller (RC-S)

```
curl -s -X POST --data-binary @schema/examples/v3/valid/rc-s.json \
  http://127.0.0.1:8080/api/v1/calculate | python3 -m json.tool | less
```

RC-S is one chiller at 44 F feeding two Air side coils in parallel, which serve three rooms. Expected: `"version": 3`, `"status": "ok"`, no errors and no warnings, and (rounded):

| Object | What to look at | Expected |
|---|---|---|
| `C1` | `mass_flow_lb_hr` / `gpm` | 3334.0 / 6.658 |
| `C1` | `outlet_temp_f`, `load_btu_hr` | 54.78 F, 36,000 |
| `C1.air_side` | `effectiveness`, `ua_btu_hr_f`, `leaving_air_temp_f` | 0.632, 2450.6, 55.0 (its setpoint) |
| `C2` | `mass_flow_lb_hr` / `gpm`, `outlet_temp_f` | 1895.4 / 3.785, 54.53 F |
| `CH1` (chiller) | `mass_flow_lb_hr`, `inlet_temp_f`, `load_btu_hr` | 5229.45, 54.69 F, 56,000 |
| `R1`, `R2`, `R3` | `mass_flow_lb_hr` | 4994.19, 2937.76, 4624.25 |

You can check the two simple facts by hand: the chiller flow is the two coil flows added (3334.0 + 1895.4 = 5229.4), and the chiller load is the two coil loads added (36,000 + 20,000 = 56,000).

### 2. A capacity-exceeded case (RC-K)

```
curl -s -X POST --data-binary @schema/examples/v3/engine-invalid/rc-k-capacity-exceeded.json \
  http://127.0.0.1:8080/api/v1/calculate | python3 -m json.tool
```

This is a heating coil on a 170 F boiler, asked to heat a 96,000 BTU/hr room's air to 120 F. Expected: `"status": "invalid"`, no results, and exactly one error, `coil_capacity_exceeded` on `C1` (field `parameters.leaving_air_temp_f`):

> Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) it can only heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise the supply water temperature, increase the nominal capacity or the maximum water flow, or lower the setpoint.

"2 × nominal" means the coil has no `max_water_gpm` of its own, so the limit is twice its 10 GPM nominal flow. Now ask for 110 F instead, which the coil can reach:

```
curl -s -X POST --data-binary @schema/examples/v3/valid/rc-k-110.json \
  http://127.0.0.1:8080/api/v1/calculate | python3 -c "import json,sys; r=json.load(sys.stdin); c=r['results']['C1']; print(r['status'], c['gpm'], c['air_side']['effectiveness'], c['outlet_temp_f'])"
```

Expected: `ok 14.80... 0.4285... 156.70...` (status `ok`, `gpm` 14.80, `effectiveness` 0.4286, `outlet_temp_f` 156.71). Note that 1.485 is the *mass-flow* ratio to the coil's nominal flow, while 14.80 is the operating flow in GPM.

Then set a maximum on the coil: `schema/examples/v3/engine-invalid/rc-k-max-14-5.json` is the same drawing with `max_water_gpm: 14.5`. It gives `coil_capacity_exceeded` again, now saying "14.50 GPM (set on the coil)" and "it can only heat the air to 109.7 F, short of its 110.0 F". `valid/rc-k-max-15.json` (15 GPM) solves with the same numbers as 110 F without a limit.

### 3. The other errors

| File (in `schema/examples/v3/engine-invalid/`) | Expected |
|---|---|
| `coil-water-temp-unusable.json` | `coil_water_temp_unusable` on `C1`, `related_ids` `["CH1"]`: "its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature." |
| `airside-coils-in-series.json` | `airside_coils_in_series` on both `C1` (related `C2`) and `C2` (related `C1`): "...Air side coils in series are not supported yet; put them in parallel." |
| `rc-k-max-9-99.json` | `invalid_parameter` on `parameters.max_water_gpm`: the maximum (9.99) is below the 10 GPM nominal |

### 4. Rooms in series, end to end

Post `valid/rc-v1-series-pair.json`, `valid/rc-v4-setpoint-miss.json` and `valid/rc-v9-series-transfer.json`. All are `ok`. RC-V4 carries one warning (`room_setpoint_missed` on R2: 76.3 F against 75.0 F). The result files are `schema/examples/v3/results/rc-v1-series-pair.result.json`, `rc-v4-setpoint-miss.result.json` and `rc-v9-series-transfer.result.json`. `engine-invalid/rc-v12-all-transfer-ring.json` gives two `flow_undetermined` errors (R1 and R2).

### 5. The full test suite

```
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: no formatting or lint output, and 594 tests passed, none failed (final head of fix round 2; the developer head of round 1 had 587, and 592 with the tester's five live-binary tests). The new ones are `engine/tests/coupled.rs` (39 tests: 31 first round, 6 fix round 1, 2 fix round 2), two in `engine/src/system.rs`, and the tester's five live-binary tests in `api/tests/v3_live_binary_tester.rs`.

### 6. Fix round 1: the rated coil sets the flow, a saturated coil reports its own error

Two rules were tightened after review (the architect's ruling on the pull request):

- **A rated coil sets the flow of a mixed stream.** When an Air side coil and a Direct load coil share one water stream, the Air side coil is the one that runs at the flow its model needs, wherever it sits; the Direct load coil follows it under the old 0.5 % rule (`flow_conflict` beyond that). Before, a Direct load coil in front could pull the Air side coil up to 0.5 % off its own flow, which could push it past `max_water_gpm`. To see it, run `cargo test -p fluid-engine --test coupled a_rated_coil_governs`.
- **A saturated coil reports its coil error.** A coil that cannot reach its setpoint (0.5 GPM / 15,000 BTU/hr nominal in RC-K, or a 249 F chiller) now gives `coil_capacity_exceeded` or `coil_water_temp_unusable` as before, instead of a misleading `temperature_out_of_range` that came from an in-between pass. Run `cargo test -p fluid-engine --test coupled a_saturated_coil` to see it.

## Files worth reading in the diff, in order

1. `engine/src/solve.rs`: the Air side coil's flow rule (`rated_state`, inside `required_flow`), the clamp, the errors at convergence (`saturated_coil_issues`), the per-coil `not_converged`, and the `air_side` block in `build`. This is the heart of the card.
2. `engine/src/system.rs`: `solve_coupled` (air, then water, one result), the coil rating (`coil_models`) and the water network built after the air solve (`water_network`).
3. `engine/src/orient.rs`: the series rule (`check_exclusive_series`) and the stage-3 proxy now using the shared seed function with the coil's data.
4. `engine/src/graph.rs`, `net.rs`, `validate.rs`: small plumbing. The coil's model and air side travel in a table (`RatedLoad`).
4a. `engine/src/flow.rs` (`split_governor`): the rated coil governs its stream. `engine/src/thermal.rs`: a saturated coil's heat in a pass is what it can actually give, so no invented temperature.
5. `engine/src/drawing.rs`, `lib.rs`: the interim error and its text are gone.
6. `engine/tests/coupled.rs`: the acceptance tests, with the reference values.
7. `schema/examples/v3/**` and `docs/SCHEMA.md` section 8.5 and 8.7: the new fixtures and the description of the calculation.

## Known limits, and what was not tested

- **Files outside the plan's list.** The card's file list (62.1) names `system.rs`, `solve.rs`, `orient.rs`, `lib.rs`, `coupled.rs`, the fixtures and `docs/SCHEMA.md`. Carrying the coil's model into the loop and removing the interim also needed small edits in `graph.rs`, `net.rs`, `thermal.rs`, `validate.rs` and `drawing.rs`, plus a README paragraph. They are plumbing only and are listed in the review summary.
- **Slow mixing loops.** The iteration stops after 50 passes (an old rule). A water arrangement where the water entering a coil depends on how much that coil takes (a bypass that feeds back, as in the test `a_mixing_loop_through_air_side_coils_solves_and_balances`) settles slowly and can end as `not_converged`, naming the coil. The same drawing solves with 100 passes. Ordinary parallel layouts such as RC-S settle in a few passes.
- **Nominal capacity check is part of the preflight.** A coil whose nominal capacity its configuration cannot give is reported together with the structure errors of both networks (fix round 1). If the structure is fine, the air side is still solved first, so a pure air-side error (such as a wrong-side setpoint) is reported before the rating error; the rating error then appears once that is fixed.
- **A route-only fault no longer stops a drawing.** The engine never reads duct or pipe routes (as for v2), so the invalid fixture `duct-route-one-point.json` now calculates. Before, the interim error hid this. That test was adjusted (listed in `TEST_HANDOFF.md`).
- **RC-V19** is not part of this card (T16 was dropped, 67.10.12). Nothing here pins its behaviour.
- **Not tested:** the UI (untouched, so its checks were not run), the Windows and macOS runs (CI does those), and anything with real equipment data beyond the plan's reference cases.

### 7. Fix round 2: a bad rating is reported on its own, and a coil that saturates mid-solve invents no temperature

- **Rating first.** If the structure of the drawing is fine and only a coil's nominal rating is wrong (for example a parallel flow coil rated 200,000 BTU/hr in `rc-k-110.json`), the engine now reports that one `invalid_parameter` on `parameters.nominal.capacity_btu_hr` and stops: the air solve does not run, so an air error such as `room_dt_too_small` can no longer hide it. Check: `cargo test -p fluid-engine --test coupled a_bad_rating`. Standalone `solve_air` is unchanged.
- **Saturation inside a pass.** A coil that first reaches its limit inside an iteration pass now gives the heat it can give at the flow that pass actually uses, so its outlet stays between its water and air inlet temperatures. The reviewer's case (boiler 249 F, C1 nominal 175,000, a heating Direct load C0 before C1) now ends in exactly one `flow_conflict` on C0 (related C1), not `temperature_out_of_range`. Check: `cargo test -p fluid-engine --test coupled first_saturates`.
- Files: `engine/src/system.rs` (the early return), `engine/src/thermal.rs` (`saturated_duty` takes the pass flow), `engine/tests/coupled.rs` (2 new tests), `engine/tests/airside_network.rs` (one input edit, below).
- Existing test touched, input only: `airside_network.rs::setpoint_wrong_side_for_a_coil` gives its cooling case a valid nominal capacity (30,000 BTU/hr), because the flipped mode had made the old rating invalid. Assertions and messages are unchanged.
- Not tested beyond the suite: the live binary (the tester replays both reproductions).
