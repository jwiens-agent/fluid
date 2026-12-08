# Owner guide: V2.1-T1 Golden results for existing fixtures

Kanban card: t_4430203f

## What changed and why
Before any v2 engine work starts, this card records what the engine answers today for every existing request fixture (46 files under `schema/examples/`, not counting the `results/` folders, which are responses). Each answer is saved as a file under `engine/tests/golden/`. A new test recomputes each answer and compares it byte for byte with the saved file. Later cards that touch the engine must not change a single saved byte, which proves the refactor changed no number. There is no change under `engine/src/`.

## Run it (sandbox or CI only)
    cargo test -p fluid-engine --test golden
Expect `1 passed`.

## Manual checks
1. Open `engine/tests/golden/valid__single-loop.json`: it is the pretty-printed result for `schema/examples/valid/single-loop.json`.
2. Change one digit in that file and rerun the test: it fails and names `valid/single-loop.json`. Undo with `git checkout engine/tests/golden`.
3. Delete a golden file: the test fails, saying it is missing.
4. `ls engine/tests/golden | wc -l` prints 46.

## Files to read, in order
1. `engine/tests/golden.rs`: the test (walk fixtures, compare bytes, update mode, count, stale check).
2. `.gitattributes`: one line so Windows does not turn LF into CRLF in golden files.
3. `engine/tests/golden/*.json`: the recorded results (generated once with `FLUID_UPDATE_GOLDEN=1`).

## Known limits
- Adding a fixture requires raising `EXPECTED_FIXTURES` and recording its golden on purpose.
- The Windows line-ending behaviour is proven only by the `portability (windows)` CI job, not locally.
