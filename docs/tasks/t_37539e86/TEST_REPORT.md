# TEST_REPORT V2.1-T3 (tester, card t_37539e86, PR #71)

Reviewed developer head ade7bda. Tester adds only `engine/tests/drycoil_tester.rs` and this report.

## Commands and results
- `cargo fmt --all --check`: clean. `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace`: 345 passed, 0 failed (342 developer + 3 tester). Dev cases (handoff 1-14: 7 unit + 14 integration) all pass.
- Licence diff (handoff command, legal.html from tag v14.0.0 vs THIRD_PARTY_NOTICES.md): 463 words each, `IDENTICAL`.
- `grep -c "Port of" engine/src/drycoil.rs` = 13 attribution lines (matches the handoff list).
- README ends with one line linking THIRD_PARTY_NOTICES.md.

## Tester cases (engine/tests/drycoil_tester.rs)
| Case | Result |
|---|---|
| hand_nominal_derivation_counterflow (Z, eps, NTU, UA computed by hand from the counter-flow equations) | PASS |
| hand_part_load_point (hA scaling n_w 0.85/n_a 0.8, UA series, counter-flow eps-NTU, Q; UA = 761.720486 ref) | PASS |
| max_water_cases_and_monotone_grid (default max = 2x nominal, CapacityExceeded q_max = operate at max, settable 3x, 2001-point monotone grid) | PASS |

## AC coverage
AC1-AC7 covered by developer tests (handoff table) plus tester cases above. AC8 verified manually (13 attribution lines, licence IDENTICAL, README line). AC9: golden files not present on this base (PR #69 unmerged), no existing tests edited; CI see final verdict. No uncovered criteria.

## Handoff notes
Handoff was followable. Extra `heating` field in Nominal is a documented deviation (needed for AC5); acceptable, flagged for T7. Handoff curl step needs network, which worked.
