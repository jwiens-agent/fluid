# TEST_HANDOFF: V2.1-T5 Generic network core (refactor, no behaviour change)

Card t_c055fafc, branch `feat/v2-1-t5-net-core`, base `origin/main` 9f97b8a.

## What this is

A pure refactor. A medium-neutral `engine/src/net.rs` now sits under `validate`, `orient`, `flow`, `thermal` and `solve`. The `Graph` carries a `Medium`. `ComponentData` gains `RatedCoil`, `CoilAirOutlet` and `Room` (no builder creates them yet; `net_core.rs` builds them by hand). The golden files are byte-identical.

## Authorised exception to AC1 ("tests unedited")

Adding variants to `ComponentData` breaks three existing exhaustive `match` blocks (E0004). By decision of the orchestrator (card comment, 2026-12-07 23:02) the **only** test edits are one added arm in each:

- `engine/tests/acceptance.rs` (around line 111)
- `engine/tests/topology.rs` (around line 111)
- `engine/tests/mixing.rs` (around line 110)

```rust
_ => unreachable!("water-only test: air kinds are never built here"),
```

AC1 reads: existing tests behaviourally unchanged; the only edits are these three arms. `engine/tests/golden/**` and `engine/tests/golden.rs` are untouched. Visibility changes outside the allowed files: none.

## Setup

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_c055fafc
git fetch origin
git status            # expect: on feat/v2-1-t5-net-core
```

## Full suite

```
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt and clippy print nothing; **421 tests pass, 0 fail** (407 before this card + 14 new in `net_core.rs`). Count with:
`cargo test --workspace 2>&1 | grep "test result" | awk '{p+=$4; f+=$6} END {print p, f}'` -> `421 0`.

## Test cases

### TC1 (AC1): golden files byte-identical
```
git diff origin/main...HEAD --stat -- engine/tests/golden engine/tests/golden.rs
```
Expected: empty output. Then `cargo test -p fluid-engine --test golden` passes.

### TC2 (AC1): only net_core.rs is added, plus the three arms
```
git diff origin/main...HEAD --stat -- engine/tests api/tests
```
Expected: `net_core.rs` (new, ~300 lines) and exactly 1 added line each in `acceptance.rs`, `mixing.rs`, `topology.rs`. Check the three lines with `git diff origin/main...HEAD -- engine/tests/acceptance.rs engine/tests/mixing.rs engine/tests/topology.rs`: each is the `unreachable!` arm above, nothing else.

### TC3 (AC2): `water::` only from medium.rs
```
grep -rn "water::" engine/src | grep -v "^engine/src/water.rs" | grep -v "^\S*:[0-9]*:\s*//"
```
Expected: only `engine/src/medium.rs` lines, plus `engine/src/air.rs:16` (`pub use crate::water::OutOfRange;`, a re-export of the error type, no formula). Also `cargo test -p fluid-engine --test net_core water_is_called_only_from_medium_rs` passes (it also forbids `air::` outside those files).
No property formula outside medium/water/air: `grep -rln "powf\|1004\|1006\|IAPWS\|region1" engine/src` lists only `water.rs`, `air.rs` and `drycoil.rs` (the separate dry-coil model, unchanged).

### TC4 (AC3a): hand-built air network, balance by hand
`cargo test -p fluid-engine --test net_core air_network_mass_and_energy_balance_match_the_hand_calculation` passes. Recompute by hand: one `CoilAirOutlet` at 55 F feeds two cooling loads in parallel (L1 Q=24000 BTU/hr dT=20 F; L2 Q=12000 BTU/hr dT=17 F, the RC-N inputs), cp = 0.240278972 BTU/(lb F).
- m1 = 24000/(0.240278972*20) = 4994.19 lb/hr; m2 = 12000/(0.240278972*17) = 2937.76 lb/hr; total 7931.96 lb/hr (pipes D0 and D5).
- L1 leaves at 75 F, L2 at 72 F; return (D5) = (4994.19*75 + 2937.76*72)/7931.96 = 73.8889 F.
- Energy: 7931.96 * 0.240278972 * (73.8889 - 55) = 36000 BTU/hr = Q1 + Q2.

### TC5 (AC3b): same water network through net and through the old entry point
`cargo test -p fluid-engine --test net_core every_valid_v1_fixture_gives_the_same_graph_and_result_through_net` and `invalid_water_documents_give_the_same_issues_through_net` pass.

### TC6 (AC4): clippy
`cargo clippy --workspace --all-targets -- -D warnings` clean. `grep -rn "allow(dead_code)" engine/src` shows nothing new (compare with `git diff origin/main...HEAD | grep dead_code`: empty). The new variants are used by `net_core.rs` through the pub constructors `ComponentData::rated_coil`, `coil_air_outlet`, `room`.
`ci` and `portability (windows)` must be green on the exact head. `portability (macos)` is ignored (owner decision).

### TC7 (AC5): moved functions
The PR description lists them. Cross-check with `git diff origin/main...HEAD`: each listed function is gone from `validate.rs`/`orient.rs` and present once in `net.rs`. No flow or heat-transfer logic exists twice: `flow.rs` and `thermal.rs` hold the only flow and thermal solves, `solve.rs::required_flow` is the only per-load flow rule.

### TC8: API binary, v2 and v3 fixtures against the goldens
```
cargo run -p fluid-api &        # listens on http://127.0.0.1:8080
for f in schema/examples/v2/valid/*.json schema/examples/v3/valid/*.json; do
  curl -s -X POST http://127.0.0.1:8080/api/v1/calculate -H 'content-type: application/json' --data-binary @"$f" | head -c 200; echo; done
```
Expected: each response equals the corresponding golden in `engine/tests/golden/` (the `golden` test already proves this for every fixture; this is the manual spot-check). Stop the server afterwards (`kill %1`). If the route differs, see `api/src` for the path.

## Edge cases and failure paths

- `cargo test -p fluid-engine --test net_core new_variants_are_checked_with_the_air_range_text`: Room and CoilAirOutlet parameters give `invalid_parameter` with text `-99.67 to 302 F`.
- `duplicate_ids_use_the_kind_and_link_words_of_the_medium`: air wording is `Duct X`, water wording stays `Pipe X`.
- `air_thermal_range_error_uses_the_air_range_and_words`: out-of-range air temperature names `-99.67 to 302 F range (duct D1)`; water messages stay `32 to 250 F ... (pipe P)` (covered by the golden test).
- Solving an air network through `solve::solve` is out of scope (air results come in V2.1-T6/T7); `flow::solve_flows` and `thermal::solve_thermal` are the supported air entry points here.

## Note for the tester

No `[skip ci]` is used on the commit that matters; confirm `headRefOid` equals your final local HEAD and quote the finished job conclusions of `ci` and `portability (windows)` on that sha.

## Round 1 additions (architect changes 1-3)
- `a_room_is_a_load_for_the_flow_solver`: air ring AO -> R1 -> AO, R1 flow 4994.194831, both ducts carry it (1e-12 relative). `flow.rs` now uses the load role, so a Room counts.
- `a_room_with_zero_flow_is_an_internal_error_naming_the_room`: same ring, flow 0 gives `internal_error` naming `Room R1`.
- `water_from_drawing_projects_the_water_part_of_a_mixed_drawing`: `water-only.json` gives `Some`; adding a room, a duct junction and a duct gives an equal network.
- `water_from_drawing_is_none_for_an_air_side_coil`: `rc-s.json` gives `None`.
- AC3a now checks the RC-N literals: 4994.194831, 2937.761665, 7931.956496 lb/hr, 73.88888889 F, 36000 BTU/hr.
Command: `cargo test -p fluid-engine --test net_core` -> 14 passed. Full suite: 421 passed, 0 failed.
