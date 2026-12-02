# T3 Water properties: tester handoff (card t_5a726312)

Branch: `wt/t_5a726312`. Files changed: `engine/src/units.rs`, `engine/src/water.rs`, `engine/tests/water.rs`, plus tester-added `engine/tests/water_tester.rs` (+ docs). No dependency changes.

## Setup
```bash
git fetch origin && git checkout wt/t_5a726312
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
Expected: fmt and clippy clean (one pre-existing cargo `unused_dependencies` warning for `serde_path_to_error` is a warning, not an error; T2 will use it). `cargo test --workspace`: **18 passed, 0 failed** (10 in `engine/tests/water.rs`, 6 in tester-added `engine/tests/water_tester.rs`, 2 api tests: 1 api `http.rs`, 1 api `scaffold_contract.rs`).

Run just T3: `cargo test -p fluid-engine --test water -- --nocapture` → 10 passed; prints `worst round-trip error: ~4.5e-13 F`.

## Test cases (all in `engine/tests/water.rs`)
| Test | What | Expected | Criterion |
|---|---|---|---|
| `if97_table5_points` | `water::region1_si(T_K, p_MPa)` at (300 K, 3 MPa), (300, 80), (500, 3) | v, h, cp within relative 1e-8 of the IF97 Table 5 values | AC1 |
| `matches_iapws95_table` | density and cp at 32,68,104,140,176,212,248,250 F | density within 0.01%, cp within 0.1% of PLAN section 3 table | AC2 |
| `enthalpy_round_trip` | T→h→T for 32..250 F in 0.5 F steps (437 points) | error < 1e-9 F each | AC3 |
| `enthalpy_strictly_increasing` | h(T) every 0.1 F, 32..250 | each value > previous | AC4 |
| `out_of_range_inputs` | h/cp/density at 31.999999, -10, 250.000001, 400, NaN, inf; and exactly 32, 250 | first set `Err(OutOfRange)`; 32 and 250 `Ok` | AC5 |
| `enthalpy_out_of_range` | `temperature_from_enthalpy_f` at h(32)−1e-6, h(250)+1e-6, NaN, inf; exactly h(32), h(250) | Err for the first four; exactly 32.0 and 250.0 for the ends | AC5 |
| `constants` | `T_MIN_F`, `T_MAX_F`, `P_REF_PSIA` | 32, 250, 50 | API 2.3 |
| `unit_constants` | each section 2.2 constant | exact values | units |
| `temperature_conversions` | F↔K | 32 F=273.15 K, 212 F=373.15 K, round trips | units |
| `derived_conversions` | BTU/lb↔kJ/kg, cp, density, psia→MPa, GPM formula | match to 1e-12 | units |

## Edge cases to check by reading
- Boundary values 32 and 250 are accepted (inclusive).
- NaN returns `Err(OutOfRange)` in all four functions.
- Constraint: diff touches only the three allowed files, the tester-added `engine/tests/water_tester.rs`, plus `docs/tasks/t_5a726312/`: `git diff --stat origin/main...HEAD`.
- No `Cargo.toml`/`Cargo.lock` change.
- CI: the final head must show a green `ci` run.
