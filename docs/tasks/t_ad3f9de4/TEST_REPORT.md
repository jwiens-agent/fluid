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
