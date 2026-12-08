# Owner guide: V2.1-T5 Generic network core

Card t_c055fafc, branch `feat/v2-1-t5-net-core`.

## What changed and why

The engine used to know one fluid: water. Part of the air-side work (rooms, duct networks) needs the same network solver for air. This task is the groundwork: it moves the solver onto a medium-neutral network (`engine/src/net.rs`) and makes it ask a `Medium` (water or air) for every property, instead of calling the water functions directly.

**Nothing you can see changes.** Version 1 and 2 drawings give exactly the same answers, byte for byte. The golden files (recorded in V2.1-T1) prove it.

New in the code, not yet used by the app:

- `net.rs`: the neutral network, a builder for water from a v1 or v2 document or from the water part of a v3 drawing, and a hand-builder for any other network.
- `ComponentData` has three new kinds: `RatedCoil`, `CoilAirOutlet`, `Room`. They cannot appear in a real document yet; tests build them by hand.
- A test solves a small air network (one coil air outlet, two loads) with the same flow and thermal code as water, and checks that the mass and energy balance match a hand calculation.

## One exception to "no existing test edited"

Adding the new kinds makes three existing tests stop compiling, because they list the kinds exhaustively. Each got one added line, as you decided: `_ => unreachable!("water-only test: air kinds are never built here")` in `engine/tests/acceptance.rs`, `topology.rs` and `mixing.rs`. If an air kind ever shows up there, the test fails loudly. The golden files and `golden.rs` are untouched.

## How to run it on the Mac

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_c055fafc
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: no output from the first two; the third ends with every `test result: ok`, 421 tests in total (14 of them new, in `engine/tests/net_core.rs`).

## Manual checks

1. **Goldens unchanged.** `git diff origin/main...HEAD --stat -- engine/tests/golden engine/tests/golden.rs` prints nothing.
2. **Only expected test edits.** `git diff origin/main...HEAD --stat -- engine/tests api/tests` shows the new `net_core.rs` and one added line in each of the three tests above.
3. **Air network by hand.** `cargo test -p fluid-engine --test net_core air_network_mass` passes. By hand: 55 F supply air, two cooling loads of 24000 BTU/hr (dT 20 F) and 12000 BTU/hr (dT 17 F) need 4994.19 and 2937.76 lb/hr (7931.96 in total); the mixed return is 73.89 F; and 7931.96 lb/hr x 0.24028 x (73.89 - 55) = 36000 BTU/hr, the sum of the two loads.
4. **The app still works.** Start the engine (`cargo run -p fluid-api`) and the UI as in the README Quickstart, open a saved drawing and calculate: the numbers are the same as before this change.
5. **Water formulas live in one place.** `grep -rn "water::" engine/src` outside `water.rs` shows only `medium.rs` (and one re-export line in `air.rs`).

## Files worth reading, in order

1. `engine/src/net.rs`: the new neutral network, its builders, and the id and parameter checks both `orient` and `validate` now share.
2. `engine/src/graph.rs`: the new `ComponentData` kinds, the role helpers (`is_source`, `is_load`, `load_btu_hr`, `source_temp_f`), and `Graph.medium`.
3. `engine/src/validate.rs`: `validate` (v1 entry, signature unchanged) now builds a network and calls `validate_network`.
4. `engine/src/orient.rs`: same idea; `analyze` builds a network and calls `analyze_network`. The `Topology` owns its network (no lifetime).
5. `engine/src/flow.rs`, `thermal.rs`, `solve.rs`: use the helpers and `graph.medium`; messages come from kind names and `Medium::range_text`.
6. `engine/tests/net_core.rs`: the 10 new tests.

## Moved and replaced functions

- `validate.rs` and `orient.rs` each had a copy of `check_ids`, `check_parameters`, `component_label`, `object_label` and `port_name`. Both copies are gone; one version each lives in `net.rs` (`Network::check_ids`, `Network::check_parameters`, `Network::component_label`, `Network::object_label`, `net::port_name`).
- `validate.rs::build_graph` now reads a `Network` instead of a v1 document; `validate` is split into `validate` + `validate_network` + `check_network`.
- `orient.rs::analyze` is split into `analyze` + `analyze_network`.
- `flow.rs::comp_label`, the component-name match in `thermal.rs`, and the source/coil matches in `solve.rs` (`seed_temperature`, `required_flow`, `build`) now use the role helpers and `ComponentKind::name()`.
- `thermal.rs` and `solve.rs` no longer call `water::` directly; they use `graph.medium`.

## Known limits, not tested

- Air wording is only partly there: parameter, duplicate-id, reachability and thermal-range messages follow the medium; the port and pipe-end messages still say "pipe" and "boiler or chiller". Air networks arrive with V2.1-T6.
- `solve::solve` (the full iteration and result building) is still water only; rooms, rated coils and coil air outlets return an `internal_error` there. Flow and thermal solves do accept air networks.
- No builder produces `RatedCoil`, `CoilAirOutlet` or `Room` from a document yet (V2.1-T6 and T7).
- CI on the exact head is checked by the tester; `portability (macos)` is ignored per your decision.
