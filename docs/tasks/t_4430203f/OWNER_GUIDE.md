# Owner guide: V2.1-T1 Golden results for existing fixtures

Kanban card: t_4430203f

## What changed and why
Before any v2 engine work starts, this card records what the engine answers today for every existing request fixture (46 files under `schema/examples/`, not counting the `results/` folders, which are responses). Each answer is saved as a file under `engine/tests/golden/`. A new test recomputes each answer and compares it byte for byte with the saved file on Linux and macOS. On Windows only, the C maths library rounds a few numbers differently in the last digits (at most 1e-14 relative), so there a line may differ only in float values within 1e-12 relative (architect ruling on PR #69). Later cards that touch the engine must not change a single saved byte, which proves the refactor changed no number. There is no change under `engine/src/`.

## Run it (sandbox or CI only)
    cargo test -p fluid-engine --test golden
Expect 9 tests to pass: `golden_results_match`, `collect_skips_results_and_v3_trees` (discovery skips `results/`, `v2/results/` and the `v3/` tree) and 7 `numbers_match_tests` (including rejection of `1e999` and `012.5`).

## Manual checks
1. Open `engine/tests/golden/valid__single-loop.json`: it is the pretty-printed result for `schema/examples/valid/single-loop.json`.
2. On Linux (sandbox or `ci`), change one digit in that file and rerun the test: it fails and names `valid/single-loop.json`. On Windows, a last-digit change may pass by the tolerance rule. Undo with `git checkout engine/tests/golden`.
3. Delete a golden file: the test fails, saying it is missing.
4. `ls engine/tests/golden | wc -l` prints 46.

## Files to read, in order
1. `engine/tests/golden.rs`: the test (walk fixtures, compare bytes, update mode, count, stale check).
2. `.gitattributes`: one line so Windows does not turn LF into CRLF in golden files.
3. `engine/tests/golden/*.json`: the recorded results (generated once with `FLUID_UPDATE_GOLDEN=1`).

## Known limits
- Adding a fixture requires raising `EXPECTED_FIXTURES` and recording its golden on purpose.
- The Windows line-ending behaviour is proven only by the `portability (windows)` CI job, not locally.
