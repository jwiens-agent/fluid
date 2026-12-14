# Test report: V2.1.1-T4 (t_cf738808)

Head tested: 385ec43 (PR #105), plus my file `engine/tests/contract_v4_tester.rs`.

## Commands
- `cargo fmt --check && cargo clippy -q --all-targets`: clean.
- `cargo test -q --no-fail-fast`: 664 passed, 0 failed (developer's suite, before my file); with my 6 tests, 670.
- `git diff main --stat -- engine/tests/golden`: empty (no golden changed).
- `cargo test -q -p fluid-engine --test contract_v4_tester`: 6 passed.

## Developer's cases (handoff 1-10): all pass in the full suite
Criteria 1-8, the owner's self-connected pipe case (invalid_pipe on PSELF, no behaviour change) and Q-V2.1.1-3 (ac5-two-rooms) each have at least one test. No uncovered criteria.

## My cases (contract_v4_tester.rs): all pass
- T1 position optional, same water result placed or not
- T2 version 3 with v4 shape: schema_violation in a v3 envelope
- T3 versions 5 and 99: unsupported_version, new text
- T4 `mode` refused in v4, still accepted in v3
- T5 self-connected pipe: deterministic, one invalid_pipe on PSELF
- T6 ac5-two-rooms: C1 air_side, C2/C3 direct_load, result matches pinned file (to 1e-9)

## Notes
- Pinned result files hold rounded numbers (e.g. 1080.0309695226 vs 1080.0309695226001), so exact JSON equality fails; compare with tolerance. The developer's own test already handles this.
- Handoff says the error field is `id`; the real field is `object_id`. Minor.
- The handoff's "Live check" with curl was not run.

## CI
See the card summary for the check results.

## Round 3 re-test (head 36b4a52)
Developer fixed the Windows failure (tolerant parsed-JSON compare, CRLF-normalised v3-to-v4 compare). `cargo test --workspace`: 670 passed, 0 failed locally. Windows CI result is in the card summary.
