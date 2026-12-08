# Test handoff: V2.1-T1 Golden results (card t_4430203f)

Branch: `feat/v2-1-t1-golden` (base main b1e05c2). Rust runs only in the sandbox or CI.

## Setup
    cd <worktree>
    git fetch origin && git checkout feat/v2-1-t1-golden

## Cases
1. **AC1, no engine change.** `git diff --stat origin/main...HEAD -- engine/src` prints nothing. The whole diff is `.gitattributes`, `engine/tests/golden.rs`, `engine/tests/golden/**`, `docs/tasks/t_4430203f/*`.
2. **AC2, passes.** `cargo test -p fluid-engine --test golden` → `golden_results_match ... ok` (plus 6 `numbers_match_tests`).
3. **AC2, one byte edited.** `sed -i '0,/2996/s/2996/2997/' engine/tests/golden/valid__single-loop.json` then rerun: FAILS with `valid/single-loop.json: result differs from golden file valid__single-loop.json`. Revert with `git checkout engine/tests/golden`. Do not commit.
4. **Missing golden.** `rm engine/tests/golden/valid__single-loop.json`, rerun: FAILS with `valid/single-loop.json: golden file valid__single-loop.json is missing`. Revert with `git checkout engine/tests/golden`.
5. **Stale golden.** `cp engine/tests/golden/valid__single-loop.json engine/tests/golden/stale__x.json`, rerun: FAILS with `golden file stale__x.json has no fixture`. Delete the copy.
6. **AC3, count.** `ls engine/tests/golden | wc -l` → 46, and
   `find schema/examples -name '*.json' -not -path '*/results/*' | wc -l` → 46. The test asserts 46 (`EXPECTED_FIXTURES`). `results/` and `v2/results/` hold responses and are excluded. File name = path under `schema/examples/` with `/` replaced by `__`.
7. **AC4, CI.** `.gitattributes` contains exactly `engine/tests/golden/** -text`. On the exact PR head, `ci` and `portability (windows)` must be green (ignore macOS). Confirm headRefOid equals your final local HEAD.
8. **No CRLF in goldens.** `grep -lc $'\r' engine/tests/golden/*` prints nothing.

## Full suite
    cargo fmt --check
    cargo clippy --workspace --all-targets -- -D warnings
    cargo test --workspace
Expected: all pass, **330 tests** in total (as counted by summing `test result` lines of `cargo test --workspace` after merging main with T2; the golden binary has 9: 1 golden, 1 discovery regression `collect_skips_results_and_v3_trees`, 7 numbers_match tests incl. `rejects_non_finite_and_non_json_numbers`).

Round 1 checks: `collect` skips top-level `v3/` as well as `results`; fixtures stay 46; `git diff 384642d HEAD -- engine/tests/golden/` is empty; a local probe `schema/examples/v3/valid/x.json` (do not commit) must not break the test.

## Edge notes
Regenerating (`FLUID_UPDATE_GOLDEN=1 cargo test -p fluid-engine --test golden`) must leave `git status` clean on this branch.

## Windows rule (architect ruling on PR #69, option b refined)
Bytes are compared exactly everywhere. Only when `cfg!(windows)` and the bytes differ does `numbers_match` apply: same line count; each line identical, or both of the form `<spaces>["key": ]<float>[,]` with identical prefix/suffix, both tokens floats (contain `.`/`e`/`E`), and |a−g| ≤ 1e-12 × max(|a|,|g|,1) (`TOLERANCE_REL`). Integers, strings, keys, order must be identical. The Windows run prints `golden fallback (numbers within tolerance): <fixture>` for each fixture that used the fallback (a passing test's output is captured, so the default CI log does not show these lines. To list them, run `cargo test -p fluid-engine --test golden -- --nocapture` on Windows). The unit tests `numbers_match_tests::*` run on Linux in `ci`.

Extra cases: (9) on Linux, a one-byte edit that stays within 1e-12 (e.g. last digit of a float) must still FAIL (byte-exact). (10) `cargo test -p fluid-engine --test golden numbers_match` → 7 passed. Float tokens must be strict JSON numbers and finite (`1e999`, `-1e999`, `012.5` are rejected).

### Replacement text for docs/PLAN.md (from the architect ruling, for Maxwell)
See comment https://github.com/jwiens-agent/fluid/issues/comments/7503892954 on PR #69: replacement rows for L3, V2.1-T1 Build bullet 2, AC2, AC4 and §62.4 Golden bullet. They are not applied in this PR (scope: golden.rs only).
