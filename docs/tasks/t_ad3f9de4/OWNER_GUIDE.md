# Owner guide: V2.1-T2 Air medium

Kanban card: t_ad3f9de4

## What changed and why
The engine now knows dry air as well as water. `engine/src/air.rs` has the air properties (constant cp 1006 J/(kg·K), ideal-gas density at 101,325 Pa, h = 0 at 32 F, valid −99.67 to 302 F). `engine/src/medium.rs` adds a `Medium` enum (Water or Air) that answers the same property questions for either fluid; Water just calls the existing `water.rs`, which is unchanged. `units::cfm_from_mass_flow` converts air mass flow to CFM. Nothing uses `Medium` yet: this is a pure addition for the later air-side tasks, so no behaviour changes.

## Run it
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ad3f9de4
cargo test --workspace
```
Expect all green (8 tests in `engine/tests/air.rs`, plus 5 tester tests in `engine/tests/air_tester.rs`).

## Manual checks
1. `cargo test -p fluid-engine --test air`, the air tests: expect 8 passed.
2. `git diff origin/main -- engine/src/water.rs`: expect empty output.
3. Open `engine/tests/air.rs` and compare the numbers with `docs/reference/airside_ref.out.txt` (cp 0.240278972, ρ(55 F) 0.0770686979, h(55 F) 5.526416356, CFM 1080.03097).

## Files to read, in order
1. `engine/src/air.rs`: constants and four property functions, each with its Modelica source in the doc comment.
2. `engine/src/medium.rs`: the Water/Air switch.
3. `engine/src/units.rs`: the one new function.
4. `engine/tests/air.rs`: acceptance tests.
5. `engine/src/lib.rs`: two `pub mod` lines.

## Known limits
- `temperature_from_enthalpy_f` clamps its result to the valid range, only to absorb round-off at the bounds; out-of-range enthalpies still return an error.
- Humidity is ignored (sensible only).
- The out-of-range error type is water's, so its message mentions water; no caller shows it yet.
- `THIRD_PARTY_NOTICES.md` is not here: it belongs to V2.1-T3; the `air.rs` header already points to it.
- No UI or schema change, so nothing to try in the app.
