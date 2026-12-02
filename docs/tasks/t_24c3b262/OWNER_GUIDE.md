# T5 Engine flow solver: owner guide

## What changed and why

The engine can now work out how much water (lb/hr) runs through every pipe, component and junction, given how much each coil needs. It decides who sets the flow: a coil sets the flow of the pipe run it sits on, series coils must agree, and junctions must balance (what comes in goes out). When the layout does not pin the flows down (two boilers sharing a header, a bypass with no coil) it says so with `flow_undetermined`, instead of guessing. Pipes drawn against the flow get `reverse_flow`, dead branches get `zero_flow`.

This is only the flow half. Temperatures, water properties and the `calculate` function arrive in T6, which calls this code. Nothing user-visible changes yet. The linear-equation helper (`linalg.rs`) is shared: T6 reuses it for temperatures.

## How to run it on the Mac

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_24c3b262
cargo test -p fluid-engine --test flow
cargo test -p fluid-engine --lib linalg
cargo test --workspace
```

Expected: 28 passed, 11 passed, and 155 passed in total (112 before this task; 155 = 112 + 28 flow + 11 linalg + 4 tester tests (2 in `flow_tester.rs`, 2 in `flow_round1_tester.rs`)). There is no UI or API change to look at.

## Manual checks

1. `cargo test -p fluid-engine --test flow -- --nocapture parallel_coils_mains_carry_the_sum`: passes. Three parallel coils: the mains and boiler carry the sum.
2. `cargo test -p fluid-engine --test flow series_coils`: passes 5 tests. Series 1000 and 1004 solve at 1000 (0.4%); 1000 and 1010 give a conflict on the second coil.
3. `cargo test -p fluid-engine --test flow undetermined`: passes 3 tests (two boilers on one header; bypass; coil-less ring).
4. `cargo test -p fluid-engine --test flow -- injection reverse dead`: passes. In the injection loop the boiler flow equals coil A minus coil B.
5. `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings` print nothing.

## Files worth reading, in order

1. `engine/src/flow.rs`: the module doc lists the five steps; `solve_flows` is the entry point.
2. `engine/src/linalg.rs`: `eliminate` (Gaussian elimination with partial pivoting, rank, row provenance) and its unit tests.
3. `engine/tests/flow.rs`: the layouts (`parallel`, `series`, `injection`) and one test group per acceptance criterion.
4. `docs/tasks/t_24c3b262/TEST_HANDOFF.md`: the case table.

## Decisions to know about

- Interface: `solve_flows(&Graph, &[f64])` with one flow per component (only coils read). It returns the issues instead of partial numbers. `FlowSolution.series_governor` tells T6 which coils were set by an upstream coil, so T6 can emit `series_dt_adjusted` (that warning needs temperatures, so it is not produced here).
- Undetermined means every pipe of the stream gets the issue, and a stream that merely shares the unknown with another (the supply side of a bypass) is also reported, since its flow is not fixed either.
- A junction conflict is reported on every junction in the row's provenance, with the coils on the fixed streams touching it in `related_ids`.
- Series coils farther than 0.5% from the upstream coil get `flow_conflict`; the coil that conflicts is not treated as governed.
- The card text says branch `feat/t5-flow`; the work is on the card's worktree branch `wt/t_24c3b262`.

## Known limits, not tested

- Dense elimination: fine for the 200-coil target (the test runs in well under a second), not meant for thousands of junctions.
- No water properties are involved, so coil flows from load and dT are not computed here (T6).

## Review round 1 changes

- Conflict check is now per junction row: a zero row is a `flow_conflict` only if its residual exceeds 1e-9 x max(1, sum of the fixed flows of the rows it came from). A big unrelated loop no longer hides a real imbalance. Test: `small_loop_conflict_is_not_hidden_by_a_large_unrelated_loop` (A=1000, B=500, C=1500.0005, with and without a 1,000,000 lb/hr ring; C=1500 with the ring solves).
- Closed ring with no branching junction: the entry is the out pipe of the source whose id sorts first (byte-wise), else the pipe whose id sorts first. Same flows and governor whatever the pipe order. Test: `closed_ring_entry_does_not_depend_on_pipe_order`.
- A bad coil flow now gives a system-level `internal_error` (no object id, coil id in the message).
- `linalg` pivot scaling is unchanged; noted for T6.
