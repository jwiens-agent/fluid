# P2-T3 Test report (tester)

Head tested: developer commit 39a1a54 plus tester files only. Toolchain: the sandbox's own cargo 1.100.1 (the `.rt` path from the card does not exist in the tester sandbox; no installer was run).

## Commands
```
cargo fmt --check                                  # clean
cargo clippy --workspace --all-targets -- -D warnings   # clean
cargo test --workspace --no-fail-fast              # 281 passed, 0 failed
cargo test -p fluid-api --test direction_live_binary_tester   # 12 passed
```
Full suite: developer head 269 passed, 0 failed (matches TEST_HANDOFF). With my file: **281 passed, 0 failed** (269 + 12 new). Developer docs still say 269; that is the developer count, 281 is the final count.

## Cases (all PASS) - api/tests/direction_live_binary_tester.rs (real fluid-api binary over HTTP)
| Case | Result |
|---|---|
| ac5_with_any_subset_of_pipes_swapped_gives_the_v1_numbers: all 256 swap subsets of AC5, B1 8151.102 within 0.5%, C1/C2/C3 flows, B1 inlet, v1 file gives identical results, no warnings, directions flip exactly where swapped | pass |
| every_pipe_of_every_valid_fixture_has_a_direction_and_junctions_balance: 8 v2 valid fixtures, direction always a_to_b/b_to_a, junction mass balance | pass |
| ac6_mixing_temperature_holds_when_drawn_backwards: J1 temp equals flow-weighted mix, several swap masks identical, chiller-parallel ok | pass |
| two_independent_sources_each_loop_solves_whatever_way_it_is_drawn: two boilers, 16 drawings | pass |
| series_coils_chain_temperatures_and_directions_for_every_drawing: 3 series coils, 16 drawings, chained temps, same flow all along | pass |
| cross_connection_direction_follows_the_flows_and_any_drawing_agrees: X a_to_b and b_to_a cases, X = abs(C3-C2), junction balance, 4 drawings each | pass |
| balanced_cross_connection_reports_zero_flow_on_x_only: zero_flow on X only | pass |
| engine_invalid_fixtures_report_the_documented_codes: six fixtures, exact code/object sets as in TEST_HANDOFF TC3 | pass |
| errors_do_not_depend_on_how_the_pipes_are_drawn: dead-end, no-source, two-out-ports with swapped pipes | pass |
| boiler_out_to_coil_out_through_a_junction_flags_both_pipes | pass |
| a_dead_end_stub_on_a_working_loop_is_a_junction_dead_end | pass |
| reversed_source_stream_is_reverse_flow_not_a_crash (only checks documented shape, weak) | pass |

Developer-side cases TC1-TC11 pass as part of the 269 (orient.rs 26, direction.rs 18, contract.rs 49).

## Criteria coverage
AC5 backwards, AC6 mixing, open end / direction conflict / junction dead end errors, every pipe has a direction, unusual topologies: all covered. Not covered by any test (stated by developer): the stage-4 `not_converged` outcome. UI not touched.

## Handoff notes
- `.rt` toolchain path does not exist in the tester sandbox; sandbox cargo was used.
- Test mistakes I made first (not product bugs): `zero_flow` is an error (status invalid), not a warning; series coils need matching m = load/dT.
- A live `open-end` fixture cannot be drawn-swapped (null end becomes schema_violation); excluded from the swap-invariance error test.
- The result of my reverse-flow test is weak by design; the developer's direction.rs covers exact reverse_flow codes.

## CI
See below / verdict.

---

# Round 1 re-verification (card t_145f0c24)

Head under test: developer d66c247 plus tester harness fix only (test files). Toolchain: sandbox cargo 1.100.1 (matches rust-toolchain.toml; `.rt` path still absent in the tester sandbox).

## Commands
```
cargo fmt --check                                        # clean
cargo clippy --workspace --all-targets -- -D warnings    # clean
cargo test --workspace --no-fail-fast  (run 3 times)     # passed 287 failed 0, all three runs
```

## Results
- Full suite 287 passed, 0 failed, matching the handoff (281 + 6 round-1 tests), stable over 3 runs after the harness fix.
- Reviewer reproductions have regression tests that pass: `the_recirculation_case_is_identical_under_the_reviewers_two_orders`, `random_record_orders_and_end_swaps_give_bit_identical_results` (60 seeded permutations), `a_free_reversal_does_not_leak_next_to_an_unrelated_zero_flow`, `open_end_suppression_is_scoped_to_its_connected_part`, `a_dead_end_junction_next_to_an_open_end_is_suppressed` (engine/tests/direction.rs, orient.rs), and the pipe-permutation test through the real API (`pipe_order_does_not_change_a_stage_four_solve`, my live-binary file). 
- AC5 (all 256 swap subsets, 8151.102 lb/hr) and AC6 (J1 150.0115 F, chiller) still pass unchanged.
- Docs/SCHEMA.md changes present in the diff; proxy zeros correctly not implemented.

## Harness flake fix (tester files only, assertions unchanged)
Maxwell reported `ac6_mixing_temperature_holds_when_drawn_backwards` failing on macOS: "failed to bind 127.0.0.1:...: Address already in use". Cause: `start()` picked a free port, dropped the listener, then spawned the server, so parallel tests in one binary could pick the same port. Fix in `api/tests/direction_live_binary_tester.rs` and `api/tests/v2_live_binary_tester.rs`: start-up is serialized with a process-wide mutex and retried up to 20 times with a fresh port if the child exits without printing its "listening" line. `live_binary_tester.rs` has a single test, so it cannot race itself.

## Uncovered criteria
None new. Still not covered: the stage-4 `not_converged` exhaustion path end-to-end (developer-noted).

---

# Round 2 (change 3, invalid-port ends) — exact developer head 5a1f27d

Toolchain: `/Users/jwiens/hermes-workspace/.rt` does not exist in the tester sandbox; used the sandbox's rustc/cargo 1.100.1 (`/root/.rustup/toolchains/1.100.1-aarch64-unknown-linux-gnu/bin`). The code diff 6f3294a..5a1f27d was read: `Resolved::BadPort(Vertex)`, a separate `conn.links` used only for union-find and `open_touched`; `ends`/`comp_in`/`comp_out`/`node_pipes` unchanged (valid bindings only). It matches the architect decision.

New file `engine/tests/openend_port_tester.rs`, built on the real `schema/examples/v2/engine-invalid/open-end.json`:

| Case | Result |
|---|---|
| stock open-end.json gives exactly `[pipe_open_end P2.b]` | PASS |
| `pipes[1].a.port` removed gives exactly `[invalid_port P2.a, pipe_open_end P2.b]` | PASS |
| control `pipes[1].a.id = "ZZ"` gives `unknown_reference P2.a, pipe_open_end P2.b, port_unconnected B1.in, port_unconnected C1.out` | PASS |
| pipe id used as an end (`P1`) is `unknown_reference`, joins nothing, C1.out still reported | PASS |
| bad port on the other pipe (P1.b port removed): `invalid_port P1.b` + `pipe_open_end P2.b`, no `port_unconnected` | PASS |
| repro repeated 20 times gives identical issue lists | PASS |

Developer's regression tests (3 in engine/tests/orient.rs, 2 in api/tests/http.rs through the real router) also pass.

Commands (all from the worktree, PATH set to the toolchain bin):
- `cargo fmt --check`: clean
- `cargo clippy --workspace --all-targets -- -D warnings`: clean
- `cargo test -p fluid-engine --test openend_port_tester`: 6 passed
- `cargo test --workspace` run 3 times: 298 passed, 0 failed each time (292 developer + 6 tester)

Acceptance mapping: decision change 3 / ACs for open-end (a)(b)(c), the stock fixture and earlier suppression tests are all covered. Uncovered: none. Unclear/wrong in handoff: none; the `.rt` toolchain path was absent in the sandbox (substituted as above). Docs checked: guide's warnings sentence and the open-end sentence match the decision verbatim.
