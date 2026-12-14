# T3 owner guide: Air side coil duty from temperatures

## What changed and why
An Air side coil now decides heating or cooling from its leaving-air setpoint against the air entering it, on every pass of the solve. The `mode` field is still read from v3 files but ignored, and the engine no longer has a coil mode in its working types (the old type is `LegacyMode`, used only to read old files). Equal temperatures mean the coil is off: no water, air unchanged, no new issue kind. The nominal check no longer cares which side is warmer; it only refuses equal temperatures.

## Run it
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ad2d5ff3/engine
cargo test -q --workspace        # expect 635 passed, 0 failed (52 result lines)
cargo test -q --test airside_duty
```

## Manual checks
1. Open `schema/examples/v3/valid/rc-r1.json`, change C1 `mode` to `heating`, run: result is byte-identical.
2. Set CH1 `supply_temp_f` to 60 (water warmer than the 55 F setpoint): one `coil_water_temp_unusable` on C1: "the entering water (60.0 F) cannot move the air towards the setpoint (55.0 F)", no word "mode".
3. Set C1 nominal water and air temperatures equal: `invalid_parameter` "its nominal entering water and entering air temperatures must differ".

## Files to read, in order
1. `engine/src/graph.rs`: `Duty::of_temps`, `RatedLoad::duty`, `Graph::duty`; the rated coil no longer stores a duty.
2. `engine/src/drycoil.rs`: direction-free nominal check (`EqualTemperatures`), per-call water check, zero duty gives zero flow.
3. `engine/src/solve.rs`, `thermal.rs`: use the per-pass duty; new R31.1 text.
4. `engine/src/system.rs`, `drawing.rs`: nominal check, dropped the coil wrong-side check: with the duty taken from the temperatures, a coil's setpoint can no longer be on the wrong side of its entering air. The room checks are separate and unchanged.
5. `engine/src/model.rs`, `net.rs`: `CoilMode` renamed `LegacyMode`.
6. `engine/tests/airside_duty.rs`: the new tests.

## Changes in output (70.4.4) for the PR
Two engine-invalid fixtures differ; every other example output is byte-identical:
- `engine-invalid/coil-water-temp-unusable.json`: text only. Before: "its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving air temperature." After: "the entering water (58.0 F) cannot move the air towards the setpoint (55.0 F)." (R31.1 wording.)
- `engine-invalid/air-coil-water-warmer-than-air-cooling.json`: its `mode` (cooling) contradicted its nominal temperatures (90 F water, 78 F air, a heating rating). Before: "it is set to cooling, so its nominal entering water must be colder than its nominal entering air" on `parameters.nominal`. After: still invalid, but because 60,000 BTU/hr is more than the counter flow coil can give at those flows (max 31,907), on `parameters.nominal.capacity_btu_hr`. Why: the mode no longer matters, so the rating is read as a heating rating and fails the capacity check.

## Risk records
- 72.1-2, RC-S with C1 at zero duty (setpoint = its 73.89 F entering air): the result is `invalid` with the existing `setpoint_wrong_side` on room R2 (supply air 73.89 F is not below its 72 F setpoint). No coil issue, no panic.
- 72.1-1, crossing (architect ruling R2): the staged solver pins the coil outlet to its setpoint and never uses the duty, so the duty cannot flip inside one Calculate. The test sweeps the converged entering air across the setpoint (RC-R1, User airflow 1000 CFM, loads 1e-6 to 1000, 44 and 180 F water) and asserts the exact issues at the default limit, and the same issues or one `not_converged` at max_iter 1 and 2.

## Known limits
- The two mode-contradicting-setpoint tests (`setpoint_wrong_side_for_a_coil` and a coupled twin) were removed because the check they covered is gone with the mode.
- UI is untouched (T9 in flight). CI (`ci` and `portability (windows)`) was green on head 53cc026; it is re-run on the fix-round head.
