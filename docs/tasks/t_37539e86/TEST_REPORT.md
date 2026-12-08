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

---

# Round 1 re-test (card t_61cdb9d2, PR #71)

Developer head under test: `deda989` (includes the `origin/main` merge commit `e0bf229`). Tester adds only
`engine/tests/drycoil_tester_r1.rs` and this section.

## Commands and results (Linux sandbox toolchain)
- `cargo fmt --all --check`: clean. `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace`: **370 passed, 0 failed** (361 developer head + 9 tester). RC-E (`drycoil::tests::rc_e_function_vectors`) passes.
- `git diff origin/main...HEAD --stat -- engine/tests/golden engine/tests/golden.rs`: empty. `origin/main` is an ancestor of HEAD.
- `git diff origin/main HEAD -- engine/src/lib.rs`: only the single `pub mod drycoil;` line.
- Negative control: with `engine/src/drycoil.rs` from `5d2df39` swapped in, 6 of the 9 tester cases fail (the three regime-5 cases, `z1_eps_1e11`, `z1_eps_near_one`, `z1_boundary`), so the tests detect the old defects. The file was restored afterwards.

## Tester cases (engine/tests/drycoil_tester_r1.rs)
| Case | Change | Result |
|---|---|---|
| r5_z_is_in_guard_band (Z = 0.015) | 1 | PASS |
| r5_eps_08_reproduces_nominal: Ok, NTU = exact raw-Z inverse (1e-9), Q = Q_nom within 1e-9 (was +3.1e-4) | 1 | PASS |
| r5_eps_09923_reproduces_nominal_probe_was_nan: reviewer probe, now Ok, finite positive UA, Q = Q_nom within 1e-9 | 1, 2 | PASS |
| r5_above_raw_z_bound_is_too_high: 1.0001 × bound gives `EffectivenessTooHigh` with max = (1−e^−Z)/Z·CMin·ΔT within 1e-9; 0.9999 × bound is Ok | 1 | PASS |
| z1_eps_1e11_rejected_not_finite (also 1e-14): reviewer probe, now `NotFinite` | 3 | PASS |
| z1_eps_near_one_rejected_too_high (1 − 1e-10) | 3 | PASS |
| z1_control_builds_and_reproduces (ε 3e-10, 1e-6, 1e-3, 0.5): Ok, Q = Q_nom (1e-6 below 1e-8, else 1e-9) | 3 | PASS |
| z1_boundary_near_1p5e10_is_consistent (1e-10 NotFinite, 3e-10 Ok) | 3 | PASS |
| all_configs_near_limit_never_ok_with_bad_values: 5 configurations × 4 flow pairs × 12 ε values from 1e-14 to 1−2⁻⁵³; every outcome is `EffectivenessTooHigh` (finite positive max), `NotFinite`, or Ok with finite positive NTU/UA and finite positive Q | 2 | PASS |

## Changes 1–5
1. Regime-5 exact inverse, doc sentence present, regimes 1–4 untouched: verified in the diff and by tests. PASS.
2. Finite-positive guard on ntu/UA/hA, returns `EffectivenessTooHigh`: verified by the sweep above. PASS.
3. Regime-3 two-endpoint bracket check, `eps_limit = ε(1e6, Z)`, `NotFinite` below ε(1.5e-10, Z), enum still four variants, doc comment extended: PASS.
4. `density_pTX.mo` is in the notice inventory (line 35); the licence text is unchanged (the diff touches one line only). PASS.
5. `origin/main` merged with a merge commit; golden diff empty; README and owner-guide count say 361. PASS for the developer head.

## Notes
- The developer's Z = 1 control holds Q = Q_nom to 1e-6, not 1e-9, at ε ≈ 3e-10. This comes from the Modelica `1e-10·deltaCMin` term in epsilon_C. I reproduced it and accept the explanation. The architect's wording (1e-9) cannot hold at ε that small, so the owner can note it.
- The owner guide keeps its 3-point "what to check" list and adds the Modelica-difference note as a separate paragraph. The architect's text had that as point 4. The content is present; the numbering differs. This is a presentation choice, not a defect.
- README and owner guide say 361, the count on the developer head. The tester's 9 added tests make the workspace total 370 on the final head. The count is only stale by the tester files, as in the earlier round. The tester did not edit README (out of scope for the tester).
- Handoff was followable.
