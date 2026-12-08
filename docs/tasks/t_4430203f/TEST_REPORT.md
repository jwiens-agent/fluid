# Test report: V2.1-T1 Golden results (card t_4430203f), round 3

Tested developer head cbba879 (PR #69, draft). No new test files: the tests are the developer's `engine/tests/golden.rs` (`golden_results_match` + 6 `numbers_match_tests`). This report is the only tester addition.

| # | Case | Result |
|---|------|--------|
| 1 | AC1: no file under `engine/src` in `git diff --name-only b1e05c2..HEAD` (count 0) | PASS |
| 2 | AC2/Linux: `cargo test -p fluid-engine --test golden` -> 7 passed (1 golden + 6 numbers_match) | PASS |
| 3 | AC2: edit ONE digit (last digit of `mass_flow_lb_hr`, 2996.003734542666 -> ...669, about 1e-15 relative, far inside the Windows tolerance) in `valid__single-loop.json` -> FAILS on Linux: `valid/single-loop.json: result differs from golden file valid__single-loop.json`, first differing path `/results/B1/mass_flow_lb_hr`. Reverted with `git checkout`, not committed | PASS (Linux is byte-exact) |
| 4 | Delete `v2__valid__two-loops.json` -> FAILS: `v2/valid/two-loops.json: golden file v2__valid__two-loops.json is missing`. Reverted | PASS |
| 5 | AC3: 46 golden files; 46 request fixtures (`find schema/examples -name '*.json' -not -path '*/results/*'`); test asserts 46 | PASS |
| 6 | AC4 content: `.gitattributes` = `engine/tests/golden/** -text`; goldens unchanged since 3312791 | PASS |
| 7 | Comparator vectors from the architect ruling (accept 1 ULP and 8.3e-13, reject 1.65e-12, string/key/swap/line count, `2` vs `3`, `2` vs `2.0`, `12.5` vs `"12.5"`) run on Linux in `ci` | PASS |

Full suite (sandbox, Rust 1.100.1): `cargo fmt --check` clean; `cargo clippy --workspace --all-targets -- -D warnings` clean; `cargo test --workspace` all ok, golden binary 7 passed.

CI on cbba879 (finished): `ci` pass (1m36s), `portability (windows)` pass (2m27s), `portability (macos)` pass (ignored). Windows log: `test golden_results_match ... ok`. CI on the final report head is recorded in the card summary.

Limit: the Windows log does not list which fixtures used the fallback, because cargo hides stdout of passing tests and I may not change the workflow. Same 18 fixtures failed before the ruling (run 47971645171), so the pass is via `numbers_match`; this is inferred, not shown in the log.

Uncovered criteria: none. Handoff: accurate, apart from the log limitation above.

## Round 1 re-test (card t_c48da3ee, tested head c1ac24f)
All commands run on Linux in the sandbox.
- `git diff 384642d HEAD -- engine/tests/golden/` → empty (goldens byte-identical after merge of main); `ls engine/tests/golden | wc -l` → 46. PASS
- `cargo fmt --check` OK; `cargo clippy --workspace --all-targets -- -D warnings` clean; `cargo test --workspace` all ok, 330 tests (sum of `test result` lines). PASS
- `cargo test -p fluid-engine --test golden`: 9 passed (golden_results_match, collect_skips_results_and_v3_trees, 7 numbers_match tests incl. rejects_non_finite_and_non_json_numbers). PASS
- One-byte edit (last digit of mass_flow_lb_hr in valid__single-loop.json) → fails, names `valid/single-loop.json`. PASS
- Deleted golden → fails, "golden file valid__single-loop.json is missing". PASS
- Probe `schema/examples/v3/valid/x.json` added locally (removed, not committed) → 9 passed. PASS
- Scope: round-1 developer changes touch only engine/tests/golden.rs and docs/tasks/t_4430203f; the engine/src diff vs 384642d comes solely from the merge of main (T2).
- Docs text changes match the architect's required wording. Uncovered criteria: none.
