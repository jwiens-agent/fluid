# T5 Engine flow solver: test report (review round 1)

Branch `wt/t_24c3b262`, PR #10. Developer head `ddf3669`; tester adds `engine/tests/flow_round1_tester.rs` and count updates.

## Commands

```
cargo fmt --all --check                                  # clean
cargo clippy --workspace --all-targets -- -D warnings    # clean
cargo test --workspace                                   # 155 passed, 0 failed
```
Full suite: 153 at developer head (matches handoff) + 2 new tester tests = 155. The docs (OWNER_GUIDE, TEST_HANDOFF) were updated to 155 in the same push.

## Architect's 4 required changes

| # | Change | Verification | Result |
|---|---|---|---|
| 1 | Row-local tolerance | Dev test `small_loop_conflict_is_not_hidden_by_a_large_unrelated_loop` (J1/J2, C=1500.0005, with and without 1e6 ring: flow_conflict on exactly J1, J2, related A,B,C; C=1500 with ring solves, balanced). Tester `row_tolerance_scales_with_the_row_not_the_system`: C=1500.0000001 solves and C=1500.001 conflicts, with and without the ring. | PASS |
| 2 | Order-independent ring entry | Dev `closed_ring_entry_does_not_depend_on_pipe_order` (flows 1000, C2 governed by C1, both orders). Tester `ring_entry_is_the_bytewise_smallest_source_id_in_any_record_order`: ring B2->C1->B10->C2, three pipe orders; "B10" sorts before "B2" byte-wise, so C2 governs C1 in all. Module doc in flow.rs describes the rule. | PASS |
| 3 | internal_error system-level | `bad_coil_flows_are_internal_errors_not_panics` now asserts object_id None and message contains C2. Diff uses `Issue::system`. | PASS |
| 4 | Docs/PR body counts and undetermined filter (3) | OWNER_GUIDE says 3 for `undetermined` filter; `cargo test -p fluid-engine --test flow undetermined` runs 3 tests. Counts updated to 155 at this head (docs and PR body). | PASS |

linalg pivot scaling unchanged (diff touches only flow.rs, tests, docs).

## Cases (tester tests)

- `row_tolerance_scales_with_the_row_not_the_system`: pass
- `ring_entry_is_the_bytewise_smallest_source_id_in_any_record_order`: pass

## Acceptance criteria
All four architect changes are covered by at least one test; none uncovered.

## Notes on the handoff
- The "no source on the ring, smallest pipe id" fallback cannot be reached through `validate` (a ring with no source gives `no_source` errors, so the graph is never built). It cannot be tested through the public API. It is covered only by code reading.
- TEST_HANDOFF "Run only the new tests" still says `--test flow` gives 26 passed; it is 28 (minor, doc only).

## CI
See PR checks (recorded in the card verdict).
