# V2.1-T18a spike: result so far (card blocked, not ACCEPT)

Code: branch `spike/v2-1-t18-settled-flows` (never merged). Probe: `engine/tests/zz_sweep_probe.rs`
(576-drawing sweep through `system::solve_air`, public API only, so it also runs on main), `engine/tests/zz_one.rs`
(one drawing, `ZZ_ONE=q1,sp1,q2,sp2,q3`). Knobs are env variables (`FLUID_SPIKE_MECH`, `_REFUSE`, `_ALPHA`, `_RHO`,
`_WINDOW`, `_TRIGGER`, `_TRIGGER_LOG`, `_DEBUG`) and exist only in the spike. Owner answers built in: Q-V2.1-17 (a), Q-V2.1-18 (b).

## Class 4 (327 valid forward drawings): outcome counts (classes 1-3 match main: 28 ZeroFlow, 217 ReverseFlow, 4 ReverseFlow)

| Variant | ok | ReverseFlow | NotConverged | room errors / other |
|---|---|---|---|---|
| main | 103 | 171 | 40 | 3 RoomDtTooSmall, 10 SetpointWrongSide |
| (d) per-pass follow, refusing room keeps its flow, trigger rho 0.8 | 132 | 158 | 24 | 13 room |
| (d), trigger rho 0.3 | 176 | 134 | 0 | 13 room |
| (d), refusing room evaluated at nearest accepted supply, alpha 0.5 rho 0.3 | 226 | 96 | 1 | 4 TemperatureOutOfRange |
| (b) feasible start (one load's flow doubled until the drawn orientation's flow solve accepts), keep, rho 0.3 | 214 | 75 | 0 | 36 room, 1 ZeroFlow, 1 TemperatureOutOfRange |

"ok" counts include the 7-12 drawings that the trigger rescues; every ok number matched the closed form (0 off).
Best variant still fails 113 of 327 valid drawings, so criterion 2 fails. No variant reached 327.

## Why it stops

* S2a crux confirmed: the seeded first pass already needs R3 backwards (R3 -1664.7), so a restart from the seed alone cannot pass; a
  feasible start (b) fixes about 40 more drawings but the next pass often meets a refusing room (for example Q1 6000 @ 65, Q2 4000 @ 65,
  Q3 5000: R2 would receive 68.8 F against a 65 F setpoint at the start flows) and "a refusing load keeps its last flow" then reports
  that transient refusal as the answer, instead of continuing to the forward state. Evaluating the refusing room at the nearest accepted
  supply gives flows near 5e5 lb/hr (the room's dT goes to zero), which the trigger has to tame.
* G10 fails: with the trigger on, existing tests fail (`direction.rs`, `coupled.rs`, `series_rooms.rs` (source text, expected),
  `airside_network.rs`, `contract_v3.rs`) and the trigger fires on `the_water_only_example_calculates_ok...`,
  `a_mixing_loop_through_air_side_coils_solves_and_balances` (3x), the recirculation case (10x) and the random-order test (5x). Byte-identical
  goldens (Q-V2.1-18 (b)) are not met by the symptom tried (alternating sign, not shrinking over a full cycle).
* Mechanism (c) (bracketed unknown) was not built.

## State

Not done: G2-G9, G11 measurement, `settled_flow_sweep.rs`. Reproduce a row: `FLUID_SPIKE_MECH=2 FLUID_SPIKE_REFUSE=keep FLUID_SPIKE_RHO=0.3 cargo test -q --test zz_sweep_probe -- --nocapture`
(mech 0 = (d), 1 = (d)+restart from visited starts, 2 = feasible start). Defaults: clamp, trigger on, alpha 0.5, rho 0.8, window 4.
