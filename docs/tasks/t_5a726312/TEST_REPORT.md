# T3 Water properties: tester report

Card: `t_5a726312`

PR: `https://github.com/jwiens-agent/fluid/pull/4`

## Independent automated coverage

`engine/tests/water_tester.rs` contains six independent integration tests. They exercise the real public API and numeric reference values rather than implementation details.

| Case | Acceptance coverage | Result |
|---|---|---|
| `tester_ac1_reproduces_all_if97_table5_oracle_values` | AC1: three IF97 Table 5 points; `v`, `h`, and `cp` each at relative error `< 1e-8` | **PASS** in CI |
| `tester_ac2_matches_iapws95_density_and_cp_reference_table` | AC2: all eight section 3 density/cp reference rows; density `< 0.01%`, cp `< 0.1%` | **PASS** in CI |
| `tester_ac3_inverts_enthalpy_at_off_grid_temperatures` | AC3: 218 off-grid temperatures; each inverse error `< 1e-9 F` | **PASS** in CI |
| `tester_ac4_enthalpy_is_strictly_increasing_across_fine_grid` | AC4: strict increase on a 0.05 F grid across the inclusive range | **PASS** in CI |
| `tester_ac5_rejects_all_nonfinite_and_outside_inputs_but_accepts_boundaries` | AC5: outside range, NaN, both infinities, enthalpy bounds, and inclusive endpoints | **PASS** in CI |
| `tester_units_follow_plan_constants_and_round_trip_conversions` | Required unit constants and F/K/GPM conversion behavior | **PASS** in CI |

The developer's existing `engine/tests/water.rs` also maps all five acceptance criteria and the required units coverage: `if97_table5_points` (AC1), `matches_iapws95_table` (AC2), `enthalpy_round_trip` (AC3), `enthalpy_strictly_increasing` (AC4), and `out_of_range_inputs` plus `enthalpy_out_of_range` (AC5).

## Commands and results

```text
cargo fmt --all --check
cargo test -p fluid-engine --test water_tester -- --nocapture
cargo test -p fluid-engine --test water -- --nocapture
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Local execution was unavailable because `cargo` is not installed:

```text
bash: line 7: cargo: command not found
```

Static checks completed locally:

```text
git diff --check ea63b44...1b2c1b8
git diff --name-only ea63b44...1b2c1b8
```

Result: no whitespace errors; changed files are the three allowed implementation files, the two test files, and card documentation only. No `Cargo.toml`, `Cargo.lock`, or package-lock file changed.

CI run `46776562263` on implementation/test head `1b2c1b8dfa89c8b16d863d9d7c8037acd4e8c371` passed:

```text
cargo fmt --all --check                            PASS
cargo clippy --workspace --all-targets -D warnings PASS
cargo test --workspace                             PASS (18 Rust tests: 10 water, 6 water_tester, 2 API)
npm ci; npm run lint; npm run typecheck            PASS
npm test                                           PASS (7 UI tests)
npm run build                                     PASS
```

## Full-suite result

Local: **not run — `cargo` unavailable in this sandbox.**
CI: **PASS**. `cargo test --workspace` passed all 18 Rust tests; the complete UI CI sequence also passed.

## Acceptance-criterion coverage

| Criterion | Covered by |
|---|---|
| AC1 | `tester_ac1_reproduces_all_if97_table5_oracle_values`; developer `if97_table5_points` |
| AC2 | `tester_ac2_matches_iapws95_density_and_cp_reference_table`; developer `matches_iapws95_table` |
| AC3 | `tester_ac3_inverts_enthalpy_at_off_grid_temperatures`; developer `enthalpy_round_trip` |
| AC4 | `tester_ac4_enthalpy_is_strictly_increasing_across_fine_grid`; developer `enthalpy_strictly_increasing` |
| AC5 | `tester_ac5_rejects_all_nonfinite_and_outside_inputs_but_accepts_boundaries`; developer range tests |

Uncovered acceptance criteria: **none.**

## Handoff clarity

The handoff procedure is followable. Its final counts and scope inventory agree with the CI result: 18 Rust tests total (10 `water`, 6 `water_tester`, 2 API); `engine/tests/water_tester.rs` is explicitly listed. No unresolved handoff discrepancy remains.
