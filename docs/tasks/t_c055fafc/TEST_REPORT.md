# TEST_REPORT: V2.1-T5 Generic network core (tester)

Developer head under test: 9aeadcc. All cases PASS on Linux. I added no new test files: the handoff's cases are covered by the developer's `engine/tests/net_core.rs` (10 tests, all re-run) plus the manual checks below.

| Case | Result | Evidence |
|---|---|---|
| TC1 golden diff vs main empty (AC1) | PASS | `git diff origin/main...HEAD --stat -- engine/tests/golden engine/tests/golden.rs` prints nothing |
| TC2 test diff (AC1) | PASS | `git diff origin/main...HEAD --stat -- engine/tests api/tests`: net_core.rs (+356) and one added line each in acceptance.rs, mixing.rs, topology.rs; each is the authorised `_ => unreachable!("water-only test: air kinds are never built here")` arm. api/tests untouched |
| TC3 `water::` only from medium.rs (AC2) | PASS | grep: medium.rs lines only, plus the `air.rs:16` re-export of `OutOfRange` (no formula). `powf/1004/1006/IAPWS/region1` appear only in water.rs, air.rs, drycoil.rs |
| TC4 RC-N air balance by hand (AC3a) | PASS | Recomputed independently: m1=4994.19, m2=3121.37, total 8115.57 lb/hr, return 71.9231 F, energy 33000.0 BTU/hr = Q1+Q2. Matches handoff; test passes |
| TC5 water via net equals old entry (AC3b) | PASS | both net_core tests pass |
| TC6 clippy / no new dead_code allow (AC4) | PASS | fmt clean, clippy -D warnings clean; the only `dead_code` hit in the diff is prose in TEST_HANDOFF.md |
| TC7 moved functions listed (AC5) | PASS | OWNER_GUIDE.md lists them; validate/orient/net diffs consistent |
| TC8 API binary vs goldens | PASS | `fluid-api` on 127.0.0.1:18080 via FLUID_ADDR, POSTed all 46 v1/v2 fixtures: 46 identical to goldens (jq -S compare), 0 diff. v3 valid: water-only and ac5-parallel-coils give `ok`; rc-s and rc-s-max-water give the interim "Airside calculation is not available in this build yet" invalid result, as expected for T5 |
| 10 net_core tests | PASS | `cargo test -p fluid-engine --test net_core`: 10 passed |

Full suite: `cargo fmt --check` clean; `cargo clippy --workspace --all-targets -- -D warnings` clean; `cargo test --workspace`: 417 passed, 0 failed.

Uncovered criteria: none. Unclear in handoff: the API route is `/api/v1/calculate` and the port is set by FLUID_ADDR (handoff said 8080 and `cargo run`); minor. The handoff's grep for `water::` also matches comments if not filtered; the filter shown works.
