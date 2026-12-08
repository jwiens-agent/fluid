# V2.1-T14: Engine id pattern check — owner guide

## What changed and why

Every object in a drawing has an id (`B1`, `C2`, `P7`, …), and the result is keyed by those ids. The JSON schemas always said an id must look a certain way, but the engine never checked it. So a hand-written or API request with an id like `1B1` calculated normally, and the answer then broke the result schema. Now the engine checks the rule itself, for every file version (1, 2 and 3), and refuses a bad id with a clear error. The app itself never makes bad ids, so you will not see any change in normal use.

## The id rule

An id is 1 to 64 characters, all plain ASCII: the first is a letter (A–Z or a–z); the rest are letters, digits, `_` or `-`.

- OK: `B`, `B1`, `CH12`, `B_1-x`, and a letter followed by 63 more (64 total).
- Refused: empty, `1B1` (starts with a digit), `_B`, `B 1` (space), `B.1`, `B1` followed by a line break, `É1` or `Ｂ1` (non-ASCII), and anything 65 characters or longer.

The rule applies to the id of every component, junction, pipe, room, duct junction and duct, and to the ids inside every pipe and duct end.

## The exact message a bad id gets

HTTP status 422, one error with code `schema_violation`, no object attached, no results. Example (coil `C1` renamed `1C1`):

> The system description is not valid at `components[1]`: invalid id "1C1": an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens at line 30 column 4. Fix that field and try again.

- Only the first bad id (in document order) is named.
- An id longer than 64 characters is shown cut to its first 64, then `... (N characters)`.
- For a component the path stops at `components[N]`; the id in the message tells you which one.
- Versions 1 and 2 answer with a version 2 result, version 3 with a version 3 result. A body with some other version number (for example 4) and a bad id also gets the version 2 `schema_violation`.

## Saved results are unchanged

No existing example file, golden result or test was touched. All 46 saved golden results are byte-for-byte the same, because none of the existing example files has a bad id. Valid drawings calculate exactly as before. The only behaviour change: a request with a bad id used to calculate (and return a schema-invalid answer); it is now refused.

## Run it on the Mac

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_cd6e3e75
cargo test --workspace
```
Expected: 436 tests pass, 0 fail (421 before, plus 13 in `engine/tests/id_pattern.rs` and 2 in `api/tests/id_pattern_http.rs`).

## Manual checks

1. `cargo test -p fluid-engine --test id_pattern` → 13 passed.
2. `cargo test -p fluid-api --test id_pattern_http` → 2 passed.
3. Start the API (`FLUID_ADDR=127.0.0.1:18081 cargo run -p fluid-api`) and, in another terminal, run
   `sed 's/"id": "C1"/"id": "1C1"/' schema/examples/v2/valid/ac5-parallel-coils.json > /tmp/bad.json`
   then
   `curl -s -w '\nHTTP %{http_code}\n' -X POST --data-binary @/tmp/bad.json http://127.0.0.1:18081/api/v1/calculate`
   → `HTTP 422` and the message above.
4. POST the unmodified file `schema/examples/v2/valid/ac5-parallel-coils.json` the same way → `HTTP 200`, `"status":"ok"`.
5. `git diff --stat origin/main -- engine/tests/golden` → empty.

## Files worth reading, in order

1. `engine/src/model.rs` — `ID_PATTERN`, `is_valid_id`, `de_id` (the rule and the message), plus one attribute line on each id field.
2. `engine/src/drawing.rs` — two attribute lines (coil and room ids in v3).
3. `engine/tests/id_pattern.rs` — the tests: schema pattern equality, fixed table, 500-string corpus, refusal shape, long ids, version 4.
4. `api/tests/id_pattern_http.rs` — the HTTP 422 / 200 tests.
5. `docs/SCHEMA.md` — sections 1.2, 1.8, 2.1, 7, 8.1, 8.4.

## Known limits

- The message names the id but, for components, only the array position (`components[1]`), as for every other component error.
- The app's own "open file" message for a bad id is unchanged and not friendlier (a later UI task).
- Not tested: the app (no UI change); `portability (macos)` is ignored by decision.
