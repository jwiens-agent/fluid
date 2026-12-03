# Test report: P2-T18 Engine: proxy-zero streams decided by real flows

Card t_bfda1a00, PR #37, developer head 8ea4d7d. Tester added `api/tests/p2_t18_live_binary_tester.rs` (5 tests) and this report. No application code touched.

## Method
The tests start the real `fluid-api` binary (`CARGO_BIN_EXE_fluid-api`) and POST drawings R, R0, H and H' to `/api/v1/calculate` as v1 and v2 documents, X drawn both ways. The documents are built in the test file, independent of the engine's helpers.

## Cases
| # | Case | Criterion | Result |
|---|---|---|---|
| 1 | `ac1_r_solves_like_v1_whichever_way_x_is_drawn`: R, v1 and v2, both X directions: `ok`, X = 4.640771319312989 (rel 1e-7, ≈ 4.6408), `a_to_b`/`b_to_a` per drawing, all four runs equal (rel 1e-12) on P1–P8 and X | AC1 | PASS |
| 2 | `ac2_r_with_renamed_junction_still_solves`: Ja renamed Jc: `ok`, X = 4.6408 `a_to_b` | AC2 | PASS |
| 3 | `ac3_r0_is_zero_flow_on_x_only`: R0 v1/v2, both ways: invalid, one error `zero_flow` on X, empty results | AC3 | PASS |
| 4 | `ac4_hung_loop_h_and_h_prime_report_zero_flow_on_x`: H, H', v1/v2, both ways: one `zero_flow` on X, no `no_source`/`internal_error` | AC4 | PASS |
| 5 | `ac5_source_streams_keep_stage_3_zero_flow`: R with X replaced by boiler B2: `zero_flow` on Q1 and Q2 only | AC5 (first half) | PASS |

Sanity check: with `engine/src/orient.rs` temporarily reverted to main (restored afterwards, not committed), cases 1 and 2 FAIL and 3-5 pass. So cases 1-2 detect the change and 3-5 guard unchanged behaviour.

## Commands
```
cargo fmt --check                              # clean
cargo clippy --all-targets -- -D warnings      # clean
cargo test -p fluid-api --test p2_t18_live_binary_tester   # 5 passed
cargo test --workspace                         # 312 passed, 0 failed (307 developer + 5 tester)
```
The developer's 298 baseline tests and 9 new tests all pass; `git diff main --stat` shows only the four engine files and `docs/tasks/t_bfda1a00/` (before my files).

## Coverage of acceptance criteria
- AC1-AC4 and the first half of AC5: live API cases above, plus the developer's engine tests (re-orientation counts).
- AC5 second half (forced-backwards source still `reverse_flow`), AC6 (determinism over 60 shuffles), and the re-orientation counts (0 / exactly 1) are only observable through `calculate_traced` and the engine harness. They are covered by the developer's `direction.rs` tests, which pass; I did not duplicate them. They are not reachable through the API.
- AC7: fmt, clippy and the full suite pass; existing tests unchanged (no existing test file modified in the diff). CI: see below.

## Handoff notes
- The handoff says `/api/v1/calculate`; the real route is `/api/v1/calculate`. Minor.
- Otherwise the handoff was accurate and could be followed.

## CI
See the final verdict on the card (recorded after checks complete on the final head).

## Round 1 note (developer)

The tester's `p2_t18_live_binary_tester.rs` now lives in `docs/tasks/t_bfda1a00/tester/` as evidence and is not built by Cargo (the PR's Files list excludes `api/`). The counts above (312, 307 + 5) are the round-0 numbers; the delivered tree has 309 tests. The tester re-verifies against the real binary for round 1.

## Round 1 re-verification (tester), developer head ae77119

Harness: `docs/tasks/t_bfda1a00/tester/live_check.py` (Python, starts the real `target/debug/fluid-api` on a free port via `FLUID_ADDR`, POSTs to `/api/v1/calculate`). Run: `cargo build -p fluid-api && python3 docs/tasks/t_bfda1a00/tester/live_check.py`. Result: 0 failures.

| Case | Result |
|---|---|
| R, v1 and v2, X both ways: `ok`, X = 4.640771319312989 lb/hr, `a_to_b`/`b_to_a` per drawing, four runs identical (rel 1e-12) | PASS |
| R with Ja renamed Jc: `ok`, same X | PASS |
| R0, v1 and v2, X both ways: `invalid`, one `zero_flow` on X, empty results | PASS |
| H and H' (J1/J2 swapped), v1 and v2, X both ways: one `zero_flow` on X, empty results | PASS |
| Hub Z (JZ), v2 and v1, X drawn both ways: `invalid`, exactly three `zero_flow` errors on X1, X2, X3, empty results, no `internal_error` | PASS |
| Hub Z' (J0) and Z'' (J2b), v2, X both ways: same | PASS |

Suite on the exact head: `cargo fmt --check` clean; `cargo clippy --all-targets -- -D warnings` clean; `cargo test --workspace`: 309 passed, 0 failed (298 main + 11 developer). The old `p2_t18_live_binary_tester.rs` is under docs/ and not in the Cargo tree. Task docs and PR body use `/api/v1/calculate` and 309. Diff against main touches only `docs/PLAN.md`, `docs/tasks/t_bfda1a00/**`, `engine/src/{lib,orient}.rs`, `engine/tests/{direction,orient}.rs`.

Unreachable through the API (covered by the developer's engine tests, which pass): re-orientation counts, forced-backwards source `reverse_flow`, 60-shuffle determinism. Handoff was accurate. CI results are in the card verdict.
