# V2.1-T3 Test handoff (card t_37539e86)

Branch: `feat/v2-1-t3-drycoil` (PR title "V2.1-T3: Dry coil port and attribution", draft).
Scope: `engine/src/drycoil.rs` (new), `engine/src/lib.rs` (one `pub mod drycoil;` line),
`engine/tests/drycoil.rs` (new), `THIRD_PARTY_NOTICES.md` (new), `README.md` (notice line, test count 298 → 361).
No network or graph code. Rust only; no UI or API change.

## Setup (exactly as typed)

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_37539e86
git checkout feat/v2-1-t3-drycoil
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt and clippy print nothing and exit 0. `cargo test --workspace` passes **361** tests, 0 failed
(321 before this card, plus 7 unit tests inside `drycoil.rs` and 21 in `engine/tests/drycoil.rs`, 20 more from main (golden)).

Run only this card's tests:

```
cargo test -p fluid-engine --lib drycoil
cargo test -p fluid-engine --test drycoil
```

Expected: 7 passed, and 21 passed.

All expected numbers come from `docs/reference/airside_ref.out.txt` and `airside_ref_extra.out.txt`. Nothing was invented.

## Deviation from the plan sketch (please judge)

`Nominal` has an extra field `heating: bool` that 57.7 does not list. AC5 requires `WrongDirection` "for the mode",
and `water_flow_for` needs the mode for its water-temperature check, so the mode has to be an input. T7 will set it from the coil's `mode`.

## Test cases

| # | What | Input | Expected | AC |
|---|---|---|---|---|
| 1 | `rc_e_function_vectors` (unit, in `drycoil.rs`) | the 20 (regime, NTU, Z) rows of the "eps/NTU function vectors" block | ε within 1e-9 relative of the table; `ntu_epsilon_z(ε)` returns NTU within 1e-9 for every row (regime 3 by bisection) | AC1 |
| 2 | `reg_non_zero_power_branch_points`, `splice_function_branch_points`, `smooth_min_max_branch_points`, `reg_step_branch_points` (unit) | |x| = 0.1 ± 1e-9, 0, interior; splice at ±0.9999999999; smoothMin/Max and regStep inside and outside ±delta | equals the value computed by the `airside_ref.py` implementation within 1e-12; jump across each branch < 1e-9 | AC2 |
| 3 | `rc_c_nominal_and_part_load` | coil C (100,000 BTU/hr, 10 GPM, 2,000 CFM, 180/60, counter): nominal + 50 %w/70 %a + 5 %w | Z 0.4517812019, NTU 0.5257920461, UA 1157.15158; Q, ε, UA, T_air,out, T_w,out per row of `airside_ref.out.txt` within 1e-6; Q at nominal = 100,000 within 1e-9 | AC3 |
| 4 | `rc_x_nominal_and_part_load` | coil X (60,000, 12 GPM, 2,500 CFM, 44/80, cross unmixed, cooling) nominal + 60 %/60 % at 44/78 | UA 3389.370309; part Q 35468.18998, ε 0.6563314802; Q at nominal = 60,000 within 1e-9 | AC3 |
| 5 | `rc_m_p2_u_configurations` | coil C as water-mixed, parallel, air-mixed | NTU 0.5366310944 / 0.5495950037 / 0.5357815974; UA 1181.005919 / 1209.536606 / 1179.136365; M part Q 56691.21544; Q = Q_nom at nominal in all five configurations | AC3 |
| 6 | `rc_i_inverse` | coil C, 7257.580742 lb/hr air at 65 F to 95 F, EWT 170 | `Flow` 1772.927027 (1e-6); `operate` there gives Q = q_req (1e-9); ε 0.2857142857; T_w,out 140.4924183 | AC4 |
| 7 | `rc_k_capacity_limits` | coil C, EWT 170, 96,000 BTU/hr, setpoint 120 and 110 F | 120 F: `CapacityExceeded { q_max ≈ 89268.7724 }`, equal to `operate` at `max_water_lb_hr()`; 110 F: `Flow` with ratio 1.485318567 | AC5 |
| 8 | `water_temp_unusable` | heating with water at or below the setpoint; cooling with water at or above it | `WaterTempUnusable` (also when equal); 44 F water for a 55 F cooling setpoint gives `Flow` | AC5 |
| 9 | `rc_b_effectiveness_too_high` | coil C as parallel flow, 200,000 BTU/hr | `EffectivenessTooHigh { max ≈ 181909.8928 }`; 181,000 builds | AC5 |
| 10 | `wrong_direction` | `heating: false` with 180/60; `heating: true` with 44/80; equal temperatures | `WrongDirection` each time | AC5 |
| 11 | `max_water_default_is_twice_nominal` | `max_water_lb_hr` None vs Some(2 × nominal), RC-I and RC-K (both setpoints) | bit-identical results (`to_bits`); `max_water_lb_hr()` = 2 × 4859.599123; constant is 2.0 | AC6 |
| 12 | `max_water_settable` | RC-K at 110 F with Some(1.45×), Some(1.5×), 0.999×, 1.0×, 0, −1 | 1.45×: `CapacityExceeded` with q_max = `operate` at `max_water_lb_hr()`, below 96,000, leaving air < 110 F. 1.5×: `Flow` ratio 1.485318567 (1e-6). 0.999×, 0, −1: `MaxWaterBelowNominal`. 1.0×: accepted | AC6 |
| 13 | `q_is_monotone_in_water_flow` | coil C (1,600 CFM, 170/65) and coil X (60 % air, 44/78), 20,001 points on [0, 2 m_nom] | Q never decreases; Q(0) = 0 exactly | AC7 |
| 14 | `zero_flows_and_zero_load`, `bisection_reproduces_load`, `not_finite_inputs`, `parallel_flow_inverse_above_limit_is_nan`, `epsilon_c_zero_flow` | zero flows; five loads 500…80,000; NaN/∞/≤0 inputs | no NaN; Q = q_req within 1e-9; `NotFinite` | robustness |

## Attribution checks (AC8) — manual

1. Every ported function carries a doc line `Port of Buildings.… (<file>), Buildings v14.0.0.` List them:
   `grep -n "Port of" engine/src/drycoil.rs`. Expect lines for: `Configuration`, `FlowRegime`, `reg_step`, `smooth_min`,
   `smooth_max`, `splice_function`, `reg_non_zero_power`, `epsilon_ntu_z`, `ntu_epsilon_z`, `epsilon_c`, `ha_scaled`
   (HADryCoil), `RatedCoil::new` (PartialEffectivenessNTU and HADryCoil), `RatedCoil::operate` (PartialEffectiveness).
   Check against the table in PLAN 57.1.
2. `THIRD_PARTY_NOTICES.md` licence text equals `Buildings/legal.html` at tag v14.0.0:
   ```
   curl -s https://raw.githubusercontent.com/lbl-srg/modelica-buildings/v14.0.0/Buildings/legal.html > /tmp/legal.html
   sed -e 's/<[^>]*>//g' /tmp/legal.html | sed '1d' | tr -s ' \n\t' '\n' | grep -v '^$' > /tmp/a.txt
   awk '/^### Licence text \(verbatim from `Buildings/{f=1;next} /^## 2\./{f=0} f' THIRD_PARTY_NOTICES.md | sed -E 's/^[123]\. //' | tr -s ' \n\t' '\n' | grep -v '^$' > /tmp/b.txt
   diff /tmp/a.txt /tmp/b.txt && echo IDENTICAL
   ```
   Expected: `IDENTICAL`. (The HTML tags are dropped and the three conditions are numbered 1 to 3 in Markdown; every word and line break of the text is otherwise as in the source.)
   The MSL block equals `LICENSE` at tag `v4.1.0` of modelica/ModelicaStandardLibrary (only a leading blank line differs).
3. README ends with one line linking `THIRD_PARTY_NOTICES.md`.

## Hand recomputation suggested for the tester

Coil C nominal, counter flow: C1 = 4859.599123 lb/hr × 1.00241519 BTU/(lb·F) = 4871.34 BTU/(hr·F), C2 = 9159.261859 × 0.240278972 = 2200.78,
so CMin = C2, Z = 0.45178, ε = 100000 / (120 × 2200.78) = 0.378654, NTU = ln((1−ε)/(1−εZ)) / (Z−1) = 0.525792, UA = NTU × CMin = 1157.15 BTU/(hr·F). These match the test values.

## Edge cases and failure paths

- `EffectivenessTooHigh` also covers ε exactly at the bound; message value is the largest capacity the coil can give at its nominal flows.
- Parallel flow inverse at ε ≥ 1/(1+Z) returns NaN (Modelica asserts); `RatedCoil::new` never reaches it.
- Q returned is a magnitude (≥ 0); the mode gives the direction.
- Mutation check (optional): change `HA_REG_DELTA` or `EPS_C_DELTA` in `drycoil.rs`; tests 3–5 and 13 should fail.

## Pre-existing context

PR #69 (V2.1-T1, golden files) was not merged on this branch's base; no `engine/tests/golden*` exists here. If it merges first, merge main normally and run the full suite.
CI: need `ci` and `portability (windows)` green on the final head; `portability (macos)` is ignored (owner decision).

## Fix round 1 (PR #71 architect assessment)

Cases to run: `cargo test -p fluid-engine --test drycoil regime5 cross_flow_unmixed_z1 no_ok_coil` (run each filter).
1. Regime 5, Z = 0.015, eps 0.8 and 0.9923: `new` is Ok and Q at nominal = Q_nom within 1e-9; 1.0001 x raw-Z bound gives `EffectivenessTooHigh` with max = (1-e^-Z)/Z x CMin x dT.
2. Per configuration, eps just below eps_max: `EffectivenessTooHigh` or Ok with finite positive UA and finite Q.
3. Z = 1 cross flow unmixed: eps 1e-11 gives `NotFinite`; 1 - 1e-10 gives `EffectivenessTooHigh`; 2 x eps(1.5e-10, 1) is Ok (Q within 1e-6, because `epsilon_C` adds 1e-10 x deltaCMin to Z; eps 1e-3 holds 1e-9).
4. `grep density_pTX THIRD_PARTY_NOTICES.md` lists the file.
5. `git diff origin/main...HEAD -- engine/tests/golden engine/tests/golden.rs` is empty. Full suite: 361 passed, 0 failed.
