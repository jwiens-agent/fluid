# Test handoff: P2-T18 Engine: proxy-zero streams decided by real flows

Card t_bfda1a00. Branch `feat/p2-t18-proxy-zeros` (worktree branch `wt/t_bfda1a00`). Design: `docs/PLAN.md` §15.1, §15.2, §20 P2-T18.

Changed code: `engine/src/orient.rs` (stage 3), `engine/src/lib.rs` (doc comment only). New tests: 7 in `engine/tests/direction.rs`, 4 in `engine/tests/orient.rs`. No existing test was edited.

## Setup

```
cd <repo>/.worktrees/t_bfda1a00        # or a clean checkout of the branch
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt and clippy clean; **309 tests pass, 0 fail** (main at 3c2f1ba has 298; the difference is the 11 new tests; the tester's live-binary file is no longer in the Cargo tree). Do not run installers on the host; use the Rust toolchain you already have.

To check against the real API:

```
cargo run -p fluid-api            # note the address it prints
curl -s -X POST <addr>/api/v1/calculate -H 'content-type: application/json' --data @drawing.json
```

## Drawings (all v2 unless stated; boiler B1 at 180 °F, every coil heating)

**R**: pipes `P1 B1.out→Ja`, `P2 Ja→C1.in`, `P3 C1.out→Jr`, `P4 Ja→C2.in`, `P5 C2.out→Jb`, `P6 Jr→B1.in`, `P7 Jb→C3.in`, `P8 C3.out→Jr`, `X Ja→Jb`. Nodes Ja, Jb, Jr. C1 60000 @20, C2 40000 @20, C3 80000 @40.
**R0**: R with C3 = 40000 @20.
**Z (hub)**: for i = 1, 2, 3: boiler Bi (180 °F), pipes `Pia Bi.out→Ji`, `Pib Ji→Ci.in`, `Pic Ci.out→Bi.in`, coil Ci 60000 @20 heating; a hub junction `JZ`; free pipes `Xi Ji→JZ`. Z′ renames the hub `J0`, Z″ renames it `J2b`.
**H**: B1.out→J2, J2→C1.in (60000 @20), C1.out→B1.in; coil loop `J1→CA.in`, `CA.out→CB.in`, `CB.out→J1` (10000 @20 each); X between J1 and J2. **H′**: J1 and J2 swapped.

## Test cases

| # | Input | Expected | Criterion |
|---|---|---|---|
| 1 | R, X drawn Ja→Jb and Jb→Ja, as v2 and as v1 (`from`/`to`) | `status: ok`; X `mass_flow_lb_hr` = 4.640771319312989 (rel 1e-7, ≈ 4.6408); `direction` `a_to_b` when drawn Ja→Jb, `b_to_a` when drawn Jb→Ja; all four runs have identical numbers (rel 1e-12) | AC1 |
| 2 | R with Ja renamed `Jc` (X drawn Jc→Jb) | `status: ok`, X = 4.640771319312989 from Jc to Jb (`a_to_b`) | AC2 |
| 3 | R0, X either way, v1 and v2 | `status: invalid`, exactly one error, `zero_flow` on `X`, empty `results` | AC3 |
| 4 | H and H′, X either way | exactly one error, `zero_flow` on `X`; no `no_source`, no `internal_error` | AC4 |
| 5 | R with X replaced by boiler B2 (`Q1 Ja→B2.in`, `Q2 B2.out→Jb`) | `zero_flow` on `Q1` and `Q2` only (stage 3, unchanged). Source stream forced backwards: still `reverse_flow` with the boiler in `related_ids` | AC5 |
| 5b | Z, Z′, Z″ as v2, each X drawn Ji→hub and hub→Ji; Z as v1 too | `status: invalid`, exactly three errors, `zero_flow` on X1, X2, X3, empty `results`; never `internal_error`, `node_no_outlet`, `node_no_inlet` or `no_source`; 0 re-orientations (same as main) | AC4 hub |
| 6 | R, R0, H, H′, Z (and Z with X reversed) in 60 seeded shuffles with end swaps | R: identical results; R0, H, H′, Z: identical error lists | AC6 |

The re-orientation counts (0 for cases 1, 3, 4; exactly 1 for case 2) are asserted in `direction.rs` through `calculate_traced`; through the API you can only see the outcome.

Automated cover: `direction.rs`: `p2_t18_r_solves_as_in_v1_whichever_way_x_is_drawn`, `p2_t18_a_wrong_provisional_sense_costs_one_re_orientation`, `p2_t18_a_genuine_zero_is_still_zero_flow_on_x`, `p2_t18_a_hung_loop_is_repaired_not_cut_off`, `p2_t18_a_hub_of_provisional_streams_gives_zero_flow_never_internal_error`, `p2_t18_source_streams_keep_their_stage_3_rules`, `p2_t18_record_orders_and_end_swaps_do_not_change_the_answer`. `orient.rs`: `a_proxy_zero_free_stream_is_not_rejected_at_stage_3`, `a_proxy_zero_free_stream_next_to_a_stage_3_error_returns_only_that_error` (R plus a separate loop with `flow_conflict`: only that error), `a_hung_loop_with_the_larger_loop_junction_is_oriented_by_the_repair`, `a_hub_of_proxy_zero_pipes_is_oriented_by_the_outward_search`.

## Must stay unchanged and passing

`zero_flow_on_a_balanced_free_pipe` (orient.rs), `a_cross_connection_with_equal_coil_flows_carries_no_flow` and `a_free_reversal_does_not_leak_next_to_an_unrelated_zero_flow` (direction.rs), `balanced_cross_connection_reports_zero_flow_on_x_only` (api tests), and all AC5 fixtures. `git diff main --stat` must show only `engine/src/orient.rs`, `engine/src/lib.rs`, `engine/tests/direction.rs`, `engine/tests/orient.rs`, `docs/PLAN.md` and `docs/tasks/t_bfda1a00/`. No `api/`, `ui/` file.

## Edge cases to try

- A free stream between the same junction at both ends is still `flow_undetermined` (not provisional).
- A coil stream or a source stream with zero proxy flow is still `zero_flow` at stage 3.
- A proxy-zero X next to a genuine stage-3 error returns only the stage-3 error.

## CI

Owner decision: ignore `portability (macos)`. The exact final head needs green `ci` and `portability (windows)`. If CI is missing only because of GitHub problems, block with kind `transient`.

## Real-binary check (fluid-api)

Build and start the binary from this head, then POST R, R0, H, H′, and the hub Z (JZ) and its renamed variant (J2b) as v2 to `/api/v1/calculate`. Expected: R `ok` with X ≈ 4.6408 lb/hr; R0, H, H′ `invalid` with one `zero_flow` on X; Z and Z″ `invalid` with `zero_flow` on X1, X2, X3 (not `internal_error`). Any harness goes under `docs/tasks/t_bfda1a00/` only.
