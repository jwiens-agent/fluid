# Test report: V2.1-T2 Air medium (card t_ad3f9de4, PR #70), fix round 1

Verdict: PASS on developer head 38f387a (fix round 1, tester card t_9af84cca). Changes 1-4 of the architect's comment are verified.

## Round 1 verification
1. `air.rs` `temperature_from_enthalpy_f`: strict input check unchanged; result is `.clamp(T_MIN_F, T_MAX_F)` with a one-line comment. PASS (diff 13e4006..38f387a).
2. `engine/tests/air.rs`: new test `inverse_endpoints_round_trip_and_compose` (existing tests untouched, diff is additions only): exact -99.67 / 302.0 for `air::` and `Medium::Air`, results accepted by h/cp/rho, Err at h_lo-1e-9 and h_hi+1e-9. PASS.
3. `density_lb_ft3` doc path now `Functions/density_pTX.mo`. PASS.
4. OWNER_GUIDE: "Run it" lists 8 tests in air.rs plus 5 in air_tester.rs, manual check 1 is `cargo test -p fluid-engine --test air` expecting 8 passed (confirmed: 8 passed). PR description matches (checked with `gh pr view`). PASS. Note: the architect wrote "7 new tests", but air.rs now has 7 + 1 = 8; the developer's 8 is correct.
5. `git diff --stat 13e4006 HEAD` for water.rs, medium.rs, units.rs, lib.rs: empty, unchanged this round. `water.rs` is also identical to origin/main. Scope of the developer diff: air.rs, tests/air.rs, OWNER_GUIDE only. PASS.

## Tester tests and the tester-test exception
Per the §64/§39.3 tester-test exception, tester tests are new sibling files with inline inputs and never edit existing tests:
- `engine/tests/air_tester.rs` (5 cases, from the previous round, unchanged): reference values, round trip, range edges, water bit-identity, CFM.
- `engine/tests/air_tester_r1.rs` (new, 2 cases): endpoint enthalpies recomputed independently (`CP = 1006/(4.1868*1000)`, `h = CP*(t-32)`; unclamped 32+h/CP is within 1e-12 of the endpoint) and T(h) returns exactly -99.67 / 302.0 for `air::` and `Medium::Air`, endpoints accepted by h/cp/rho; h_lo/h_hi ±1e-9 and ±1.0 and NaN rejected; interior value 55 F not distorted by the clamp. Both pass.

## Commands and results
- `cargo fmt --check`: clean.
- `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace`: 321 passed, 0 failed.
- `cargo test -p fluid-engine --test air`: 8 passed. `--test air_tester_r1`: 2 passed.

## Uncovered / unclear
None. All criteria covered. CI results are in the card verdict (macOS ignored).

---
# Earlier rounds (historical)

# Test report: V2.1-T2 Air medium (card t_ad3f9de4, PR #70)

Verdict: PASS on developer head fcd0591 (round 2). Round 1 (17ef317) failed the clippy gate; fixed in fcd0591 with an AirFn alias. Behaviour is correct.

Round 2 (fcd0591) results: `cargo fmt --check` clean; `cargo clippy --workspace --all-targets -- -D warnings` clean; `cargo test --workspace` 318 passed, 0 failed (incl. my 5 air_tester cases); `git diff origin/main -- engine/src/water.rs` empty. CI results are in the card verdict (macOS ignored).

Round 1 details below are historical.

## Commands and results
- `cargo fmt --check`: pass.
- `cargo clippy --workspace --all-targets -- -D warnings`: **FAIL**
  `error: very complex type used` at `engine/tests/air.rs:76:14`
  (`let fns: [(&str, fn(f64) -> Result<f64, OutOfRange>); 3]`, clippy::type_complexity, clippy 1.100.0).
  The same error fails the `ci` job on the developer head 17ef317 (run 47970909161).
- `cargo test --workspace`: 318 passed, 0 failed (313 from the developer head + 5 tester tests).
- `cargo test -p fluid-engine --test air_tester`: 5 passed.

## Tester cases (`engine/tests/air_tester.rs`, constants recomputed in the test, not taken from air.rs)
1. AC1 reference values: cp 0.240278972, rho at 55/60/68/75 F, h(55)=5.526416356, h(75)=10.3319958 vs airside_ref.out.txt: PASS.
2. Round trip T(h(t)) on a 0.37 F grid over -99.67..302: PASS.
3. AC2 edges -99.67 and 302 accepted; -99.671, 302.001, NaN, +-inf rejected for h, cp, rho; T(h) rejects NaN and out of range; water still 32..250: PASS.
4. AC3 `Medium::Water` bit-identical (`to_bits`) to `water::` for h, cp, rho, T(h) over a 32..250 F sweep; range accessors: PASS.
5. AC4 CFM: 4994.194831 lb/hr at rho(55 F) = 1080.03097; 2937.761665 -> 635.312335: PASS.

## AC5 checks
- `git diff origin/main -- engine/src/water.rs`: empty. PASS.
- Diff lists only air.rs, medium.rs, units.rs, lib.rs, tests/air.rs, docs/tasks/t_ad3f9de4/*. golden files and .gitattributes untouched. PASS.
- `Medium` is not used outside medium.rs and tests. PASS.

## CI
`ci` fail on 17ef317 (clippy). `portability (windows)` was pending at time of check; macOS ignored.

## Uncovered / notes
- Handoff says clippy clean; it is not with this toolchain.
- The ref line "room 20000@74 cfm_supply=1001.971724" does not equal 4624.254473/rho(55 F) (1000.03), so that room uses a different supply temperature; not part of this task.
