# T3 Water properties: tester report

Card: `t_5a726312`
PR: `https://github.com/jwiens-agent/fluid/pull/4`
Test commit: pending creation at report-writing time

## Independent automated coverage added

Added `engine/tests/water_tester.rs`. The tests exercise real public APIs and independent reference values; they do not inspect implementation details.

| Case | Acceptance coverage | Result |
|---|---|---|
| `tester_ac1_reproduces_all_if97_table5_oracle_values` | AC1: all three Table 5 points, `v`, `h`, and `cp`, each relative error `< 1e-8` | Awaiting CI (local Rust toolchain unavailable) |
| `tester_ac2_matches_iapws95_density_and_cp_reference_table` | AC2: all eight section 3 density/cp table rows; density `< 0.01%`, cp `< 0.1%` | Awaiting CI (local Rust toolchain unavailable) |
| `tester_ac3_inverts_enthalpy_at_off_grid_temperatures` | AC3: inverse round trip at 218 off-grid temperatures, each error `< 1e-9 F` | Awaiting CI (local Rust toolchain unavailable) |
| `tester_ac4_enthalpy_is_strictly_increasing_across_fine_grid` | AC4: strict increase on a 0.05 F grid over the complete inclusive range | Awaiting CI (local Rust toolchain unavailable) |
| `tester_ac5_rejects_all_nonfinite_and_outside_inputs_but_accepts_boundaries` | AC5: below/above range, `NaN`, positive and negative infinity, enthalpy bounds, and inclusive endpoints | Awaiting CI (local Rust toolchain unavailable) |
| `tester_units_follow_plan_constants_and_round_trip_conversions` | Required unit-constant tests and F/K/GPM conversions | Awaiting CI (local Rust toolchain unavailable) |

The developer's existing `engine/tests/water.rs` also maps all five acceptance criteria and the required units coverage: `if97_table5_points` (AC1), `matches_iapws95_table` (AC2), `enthalpy_round_trip` (AC3), `enthalpy_strictly_increasing` (AC4), and `out_of_range_inputs` plus `enthalpy_out_of_range` (AC5).

## Commands run

```text
cargo fmt --all --check
cargo test -p fluid-engine --test water_tester -- --nocapture
cargo test -p fluid-engine --test water -- --nocapture
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Local result: the first command could not start because this tester sandbox has no `cargo` executable:

```text
bash: line 16: cargo: command not found
```

`command -v cargo` and checks of standard Rust toolchain locations returned no executable. Therefore no local focused-test, lint, or full-suite result is claimed. The pushed test commit must be verified by the PR's `ci` job before approval.

Additional static checks completed:

```text
git diff --check
```

Result: passed (no whitespace errors). Scope inspection before tester additions found only the three implementation files plus the task documentation; there were no `Cargo.toml` or `Cargo.lock` changes.

## Full-suite result

Local: **not run — `cargo` unavailable in this sandbox.**
CI: pending at report-writing time; the final tester verdict is contingent on a green `ci` run for the pushed tester-test commit.

## Acceptance-criterion coverage

| Criterion | Covered by |
|---|---|
| AC1 | `tester_ac1_reproduces_all_if97_table5_oracle_values`; developer `if97_table5_points` |
| AC2 | `tester_ac2_matches_iapws95_density_and_cp_reference_table`; developer `matches_iapws95_table` |
| AC3 | `tester_ac3_inverts_enthalpy_at_off_grid_temperatures`; developer `enthalpy_round_trip` |
| AC4 | `tester_ac4_enthalpy_is_strictly_increasing_across_fine_grid`; developer `enthalpy_strictly_increasing` |
| AC5 | `tester_ac5_rejects_all_nonfinite_and_outside_inputs_but_accepts_boundaries`; developer range tests |

Uncovered acceptance criteria: **none.**

## Handoff clarity and discrepancies

The handoff procedure is clear. Its recorded test counts are no longer final after the six independent tester tests were added: it says 10 water tests and 12 workspace tests, while the final expected counts must include this new test target. `TEST_HANDOFF.md`, `OWNER_GUIDE.md`, and the PR body must be updated by the implementer to counts from the final CI head before this card can pass its documentation-consistency constraint.
