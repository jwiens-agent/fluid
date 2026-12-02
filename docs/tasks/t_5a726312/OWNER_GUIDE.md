# T3 Water properties: owner guide

## What changed and why
The engine can now compute water properties for any temperature from 32 to 250 F at a fixed 50 psia: density, specific heat (cp), enthalpy, and the inverse (temperature from enthalpy). It uses the IAPWS-IF97 Region 1 equation (PLAN section 3). Later tasks (thermal solve, GPM) build on this. The temperature from enthalpy is found by Newton iteration, so converting back and forth is exact (error about 5e-13 F). Inputs outside the range (or NaN) return an `OutOfRange` error rather than a made-up number.

## How to run on the Mac
```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_5a726312
cargo test --workspace
cargo test -p fluid-engine --test water -- --nocapture
```

## Manual checks
1. `cargo test --workspace` → 18 passed, 0 failed (10 water, 6 water_tester, 2 api).
2. The water-only run → 10 passed, and a line `worst round-trip error: ...e-13 F`.
3. `cargo clippy --workspace --all-targets -- -D warnings` → no errors.
4. `git diff --stat origin/main...HEAD` → only `engine/src/units.rs`, `engine/src/water.rs`, `engine/tests/water.rs`, `engine/tests/water_tester.rs` (tester-added) and files under `docs/tasks/t_5a726312/`.

## Files worth reading, in order
1. `engine/src/units.rs`: the section 2.2 constants and conversion helpers.
2. `engine/src/water.rs`: the 34-term IF97 table, `region1_si` (SI formulas), the four public functions, Newton inverse.
3. `engine/tests/water.rs`: one test per acceptance criterion plus a units test per constant.

## Known limits
- Fixed 50 psia reference pressure (plan decision D7).
- The Table 5 check covers pressures up to 80 MPa through the SI function only; the US API is used only at 50 psia.
- Only the unit tests were run; the thermal and flow code that will use these functions does not exist yet.
