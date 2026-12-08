# Test report: V2.1-T4 fix round 1 (PR #72, developer head 043996b)

## Commands
- `cargo fmt --check` -> clean
- `cargo clippy --workspace --all-targets -- -D warnings` -> clean
- `cargo test --workspace` -> 367 passed, 0 failed (matches handoff)
- `git diff f9c1cb5 HEAD --stat -- engine/tests/golden engine/tests/golden.rs` -> empty (goldens and golden.rs untouched)
- Live probe: `cargo build -p fluid-api`, run `target/debug/fluid-api` (port 8080), POST to `/api/v1/calculate` with `/tmp/probe.py`.

## Live probe (status / envelope version / code)
| Case | HTTP | envelope | errors |
|---|---|---|---|
| v3 water-only labelled 4 | 200 | 3 | one `unsupported_version` ("versions 1, 2 and 3 ... version 4. Set `version` to 3.") |
| labelled 0 | 200 | 3 | one `unsupported_version` (version 0) |
| labelled -1 | 200 | 3 | one `unsupported_version` (version -1) |
| labelled 99 | 200 | 3 | one `unsupported_version` (version 99) |
| (a) v2 single-loop labelled 4 | 200 | 2 | one `unsupported_version` |
| (b) v1 single-loop labelled 4 | 422 | 2 | one `schema_violation` at `pipes[0].from` |
| (c) v3 water-only labelled 4 + trailing ` x` | 422 | 2 | one `schema_violation` at `components[1]`, unknown field `airside` |
| (d) v3 rc-s labelled 4 + `rooms[0].parameters.setpint_f` | 422 | 2 | one `schema_violation` at `components[1]`, unknown field `airside` |
| control v3 water-only labelled 3 | 200 | 3 | no errors |

## Other checks (all pass)
- `lib.rs` `calculate_json`: v2 path first; fallback to `parse_drawing` only for a structural `schema_violation` with an integral version other than 1/2/3; otherwise the v2 error unchanged. Matches item 1.
- `contract_v3.rs`: `is_empty() ||` escape removed; exact asserts (one error, code, object_id None, exact text, `version == 3`) for 4/0/-1/99; controls (a)-(d) present. Passes.
- `api/tests/http.rs`: v3 labelled 4 gives 200, `version` 3, `unsupported_version`. Passes.
- SCHEMA.md §8.3 table and §8.4 paragraph match the assessment text. OWNER_GUIDE: 367 tests, golden tolerance note, two version-4 rows, exceptions marked "granted by the architect".
- Diff touches only lib.rs, contract_v3.rs, http.rs, SCHEMA.md, OWNER_GUIDE and the task docs. solve.rs and http.rs:149 kept.

## Acceptance criteria
All assessment items 1-6 are covered by a test or a doc check above. No uncovered criteria. I added no new test files: the developer's tests already assert every case, and the live probe covered the rest.

## Handoff / assessment issues (not failures)
1. Control (c): the assessment says "one `schema_violation` at `.`", but the actual error is at `components[1]` (v2 types fail on `airside` before the trailing text). This follows item 1 ("keep the v2 error unchanged"), so the assessment's expected location is the part that is wrong. The test asserts schema_violation and the `airside` text. Flagged for the architect/owner.
2. Control (d): the error names `airside`, not `setpint_f`, so the unknown-field typo is never reached. The test asserts only `schema_violation`, which matches the assessment, but it does not exercise the typo itself.
3. The developer's run reported one failed patch to a wrong path (`/repos/engine/src/lib.rs`); the lib.rs change did land (checked in the diff).

## CI
See the final section below.
