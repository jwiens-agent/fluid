# Test handoff: V2.1-T4 fix round 1 (PR #72, assessment issuecomment-7505226610)

Setup: `git fetch origin && git checkout feat/v2-1-t4-contract-v3-r1` (base f9c1cb5, nothing else changed in main).

Full suite: `cargo fmt --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace` -> 367 passed, 0 failed.

## Live probe (API running: `cargo run -p fluid-api`, port 8080)
POST `schema/examples/v3/valid/water-only.json` with `"version": 3` replaced by N, to `/api/v1/calculate`:
| N | expected |
|---|---|
| 4, 0, -1, 99 | HTTP 200, `version` 3, one error `unsupported_version`, message "...versions 1, 2 and 3, but the document says version N. Set `version` to 3." |
Controls:
- (a) `v2/valid/single-loop.json` labelled 4: 200, `version` 2, one `unsupported_version`.
- (b) `schema/examples/valid/single-loop.json` (v1 shape) labelled 4: 422, one `schema_violation` naming `pipes[0].from`.
- (c) v3 water-only labelled 4 plus trailing ` x`: 422, one `schema_violation`. NOTE: the card text says "at `.`"; the v2 error is kept unchanged (assessment item 1), so the message names `components[1]` / unknown field `airside` instead. Flagged deviation.
- (d) `v3/valid/rc-s.json` labelled 4 with `rooms[0].parameters.setpint_f`: 422, one `schema_violation`.

## Other checks
- `git diff f9c1cb5..HEAD -- engine/tests/golden engine/tests/golden.rs` is empty.
- Diff touches only `engine/src/lib.rs`, `engine/tests/contract_v3.rs`, `api/tests/http.rs`, `docs/SCHEMA.md` (§8.3 table, §8.4 paragraph), `docs/tasks/t_e22bcc23/OWNER_GUIDE.md`, this folder.
- Tests: `contract_v3 version_4_is_unsupported_with_the_new_text` (no `is_empty()` escape; exact asserts + controls a-d), `http v3_structural_error_is_422_and_version_4_is_200_unsupported`.
- CI on final head: `ci` and `portability (windows)` green (macOS ignored).
