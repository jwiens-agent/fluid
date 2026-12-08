# Test handoff: V2.1-T2 Air medium (card t_ad3f9de4)

Branch: `feat/v2-1-t2-air-medium` (from origin/main 9ad0688). Rust only; no UI change.

## Setup
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ad3f9de4
cargo --version && cargo fmt --version && cargo clippy --version
```

## Full suite
```
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
Expected: no fmt diff, no clippy warnings, 0 failures. Sum of "passed" over all test binaries = 313 on this branch (306 before; +7 from `engine/tests/air.rs`).
Only air: `cargo test -p fluid-engine --test air` (package name is in `engine/Cargo.toml`) → 7 passed.

## Cases (all in `engine/tests/air.rs`; also recompute by hand)
1. **AC1 RC-P values** (`rc_p_air_reference_values`): cp 0.240278972 = 1006/4186.8; R 287.0525369 = 8.314510/0.0289651159; ρ(55/60/68/75 F) = 0.0770686979 / 0.07632718215 / 0.07516998645 / 0.07418584688 lb/ft³; h(55) = 5.526416356, h(75) = 10.3319958 BTU/lb; all within 1e-9 relative. Hand check ρ(55 F): T = 285.9278 K, 101325/(287.0525369·T) = 1.23454 kg/m³, × 0.062427960576145 = 0.077069.
2. **AC1 round trip** (`enthalpy_round_trip`): T(h(t)) = t within 1e-12 F, 1,000 seeded values.
3. **AC2 range** (`range_edges`): −99.67 and 302 accepted; −99.68, 302.01, NaN give `Err(OutOfRange)` for h, cp, ρ; T(h) rejects h just outside [h(−99.67), h(302)] and NaN.
4. **AC3 water delegation** (`water_delegation_bit_identical`): 200 seeded temps, `Medium::Water` h, T(h), cp, ρ equal `water::` by `to_bits()`; `range_text()` = "32 to 250 F"; GPM identical.
5. `air_medium_delegates`: `Medium::Air` equals `air::` functions; range text "-99.67 to 302 F".
6. **AC4 CFM** (`cfm_example`): `cfm_from_mass_flow(4994.194831, ρ(55 F))` = 1080.03097 (1e-6).
7. `constants_match_plan`: constants per PLAN 55.3; 200 K and 423.15 K ends.

## AC5 checks
- `git diff origin/main -- engine/src/water.rs` is empty.
- `git diff origin/main --stat` lists only: `engine/src/{air,medium,units,lib}.rs`, `engine/tests/air.rs`, docs/tasks/t_ad3f9de4/*.
- Nothing outside `air.rs`, `medium.rs` and the tests references `Medium` (`grep -rn "medium::" engine/src engine/tests`).
- `engine/tests/golden*` and `.gitattributes` untouched.
- CI: `ci` and `portability (windows)` green on the final head sha (macOS ignored per owner).

## Edge notes
- `OutOfRange` is the one type from `water.rs`, re-exported by `air` and `medium` (message text still says "water"; no caller yet).
- Boundary checks are on the F values −99.67 and 302.0, which are 200 K and 423.15 K to within 1e-9.
