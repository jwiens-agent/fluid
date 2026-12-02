# T6 test report (tester)

Round 1 re-test at head 193cf9f (developer; contains a5e5b55 via merge c464a14). Original round: 42e2d10 (developer). No new tests were needed; the developer's 27 tests map to every handoff case. This push adds only this report.

## Commands
- `cargo fmt --all --check`: clean
- `cargo clippy --workspace --all-targets -- -D warnings`: clean (one pre-existing manifest warning, unused dep `fluid-engine` in api, as the handoff says)
- `cargo test --workspace`: 196 passed, 0 failed at 193cf9f (sum of all `test result:` lines; 182 was the pre-merge snapshot)
- `cargo test -p fluid-engine --test acceptance -- --nocapture --test-threads=1`
- `cargo test -p fluid-engine --test mixing -- --nocapture --test-threads=1`

## Cases (handoff cases 1-27): all PASS
Acceptance 7, mixing 4, topology 16 all pass, as does the rest of the suite.

## Independent re-check against PLAN section 5
The numbers hard-coded in acceptance.rs (lines 227-259) match PLAN lines 381-396 exactly:
AC5 C1 2994.925 / 6.1630, C2 2661.556 / 5.4770, C3 2494.621 / 5.1334, boiler 8151.102 / 16.7734, return 164.6938 F, 125,000 BTU/hr.
Chiller C1 9981.721 / 19.9338, C2 5987.828 / 11.9579, chiller 15969.549 / 31.8917, return 55.2500 F, 180,000 BTU/hr.
Printed engine output: AC5 worst deviation 0.03602 %, temps 0.00001 F. Chiller worst 0.00680 %, temps 0.00001 F. Both under the 0.5 % limit. AC6 engine 150.0124 F vs oracle 150.0115 F (tolerance 0.01 F). 200 coils: 32.9 ms in debug.

## Acceptance criteria
AC1-AC8 are each covered per the handoff table (AC1 case 1, AC2 case 2, AC3 cases 8-11, AC4 case 3, AC5 cases 4, 12-20, AC6 cases 5, 6, 21-27, AC7 cases 3, 5, AC8 case 7). Uncovered: none.

## Handoff notes
Clear and reproducible. Outside the card's file list the developer edited two contract.rs tests and a SCHEMA.md paragraph, which were needed because the stub went away.

## CI
`ci` run 46813703859 on 193cf9f, created after a5e5b55 was merged: pass (39s).

## Round 1 re-check
Changes 1-4 verified from the diff and the suite: raw-byte http comparison, 1e-7 snap (32 F, 250 F, dT 20.01 rejected both ways), >1e9 mixing case, id-order seed tie-break. Docs show 196, with 182 as the pre-merge snapshot. Stale 182 in PR body line 46 corrected to 196. No dedicated test for the seed tie-break (not required by the decision).
