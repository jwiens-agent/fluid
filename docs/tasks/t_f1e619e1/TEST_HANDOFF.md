# P2-T3 Tester handoff: engine direction-free solve

Card: t_f1e619e1. Branch: `wt/t_f1e619e1`. Plan: `docs/PLAN.md` sections 14.4, 15, 19 and the P2-T3 task in section 20.

## Setup (exactly as typed)

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_f1e619e1
export CARGO_HOME=/Users/jwiens/hermes-workspace/.rt/cargo
export RUSTUP_HOME=/Users/jwiens/hermes-workspace/.rt/rustup
export PATH=/Users/jwiens/hermes-workspace/.rt/cargo/bin:$PATH
git fetch origin && git checkout wt/t_f1e619e1   # or stay on the worktree; verify HEAD is the pushed head
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --no-fail-fast
```

Do not run any installer. No `ui/` file changed, so there is no npm step.

**Expected full-suite count: 292 passed, 0 failed** (round-2 fix head; 269 was the first developer head, 281 the reviewed head 1c0055d, 287 the round-1 fix head. Round 2 added 3 tests in `engine/tests/orient.rs` and 2 in `api/tests/http.rs`. The 269 was: 224 on main + 45 new: `engine/tests/orient.rs` 26, `engine/tests/direction.rs` 18, `engine/tests/contract.rs` 49 instead of 48. Round 1 added 2 tests in `orient.rs`, 3 in `direction.rs` and 1 in `api/tests/direction_live_binary_tester.rs`). Sum the `test result` lines to check:

```
cargo test --workspace --no-fail-fast 2>&1 | grep 'test result' | awk '{p+=$4; f+=$6} END {print "passed",p,"failed",f}'
```

Expected output: `passed 292 failed 0`.

## Real API binary

```
cargo build -p fluid-api
FLUID_ADDR=127.0.0.1:18080 ./target/debug/fluid-api &
# when done: pkill -f target/debug/fluid-api
```

Post a file with:

```
curl -s -X POST -H 'content-type: application/json' --data @<file> http://127.0.0.1:18080/api/v1/calculate | jq .
```

## Test cases

### TC1: AC5 drawn backwards gives the v1 numbers (criteria 1, P2-9)
Input: `schema/examples/v2/valid/ac5-backwards.json` (every pipe's `a`/`b` swapped), then `ac5-parallel-coils.json` and `ac5-bent.json` in the same folder, and the v1 `schema/examples/valid/ac5-parallel-coils.json`.
Expected, for all four: `status: "ok"`, no warnings, B1 mass flow 8151.102 lb/hr (within 0.5 %: 8110.3 to 8191.9), B1 inlet 164.6938 F, B1 load 125000, C1/C2/C3 flows 2994.925 / 2661.556 / 2494.621 lb/hr (each within 0.5 %). The four results are identical to 1e-12 (relative). Every pipe result has `direction`: `b_to_a` for all of P1..P8 in `ac5-backwards`, `a_to_b` for all of P1..P8 in the other three.
Automated: `cargo test -p fluid-engine --test direction the_three_ac5_variants`, then `cargo test -p fluid-engine --test direction ac5_backwards`.

### TC2: AC6 mixing and the chiller case (criterion 1)
Run `cargo test -p fluid-engine --test mixing` (all pass, unchanged) and `cargo test -p fluid-engine --test direction ac6_mixing_and_the_chiller_case_still_match`.
Expected: junction J1 temperature 150.0115 F within 0.01 F (a plain average would be 150.0000). Chiller case: CH1 15969.549 lb/hr, return 55.25 F, load 180000, within 0.5 %, in v1 form, v2 form and drawn backwards.

### TC3: the documented per-object errors (criterion 4)
Post each file in `schema/examples/v2/engine-invalid/`. Expected `errors` (code, object_id, field), `status: "invalid"`, `results: {}`:

| File | Errors |
|---|---|
| `open-end.json` | exactly one: `pipe_open_end`, P2, field `b` |
| `two-out-ports.json` | `direction_conflict` on P1 and on P2, `related_ids` `["B1","C1"]` |
| `junction-only-receives.json` | `node_no_outlet` on J1 and `node_no_inlet` on J2 (SCHEMA.md 6.2 says both), each with its three pipes in `related_ids` |
| `junction-dead-end.json` | exactly one: `junction_dead_end`, J2, `related_ids` `["P4"]` |
| `parallel-sources-header.json` | `flow_undetermined` on P1, P2, P5, P6 (the two boilers' own pipes), `related_ids` `["J1","J2"]` |
| `no-source.json` | `no_source` on C1, C2, P1, P2 |

Automated: `cargo test -p fluid-engine --test direction every_engine_invalid_fixture` and `cargo test -p fluid-engine --test orient`.

### TC4: more direction conflicts (criterion 4)
- A pipe joining boiler `out` to coil `out` directly: `direction_conflict` on that pipe, related `["B1","C1"]`.
- The same through a two-pipe junction (B1.out - J1 - C1.out): `direction_conflict` on **both** pipes of the stretch.
Automated: `cargo test -p fluid-engine --test direction a_pipe_joining`, then `cargo test -p fluid-engine --test direction a_direction_conflict_through`.

### TC5: a source stream forced backwards (criterion 4)
Boiler B1 feeding header J1 with C1 (20000 BTU/hr, dT 20 = 1000 lb/hr) and a recirculating coil C2 (30000 BTU/hr, dT 10 = 3000 lb/hr): the boiler would have to carry -2000 lb/hr. Expected: only `reverse_flow`, on P1 and P4, `related_ids` `["B1"]`. Same result for a v1 and a v2 document.
Automated: `cargo test -p fluid-engine --test direction a_source_stream_forced_backwards` and `--test orient reverse_flow`.

### TC6: free cross-connections (criterion 4)
Layout in `engine/tests/direction.rs::cross_connection` (diagram in its doc comment): boiler B1, coils C1/C2/C3, pipe `X` between junctions Ja and Jb. At Jb, X = C3 - C2.
- C3 = 3000, C2 = 2000 lb/hr: `X` runs Ja to Jb, `direction: a_to_b`, about 1000 lb/hr.
- C3 = 2000, C2 = 3000: `X` runs Jb to Ja, `direction: b_to_a`, about 1000 lb/hr. (v1 reported `reverse_flow` for this drawing.)
- C3 = C2: `zero_flow` on X only.
Automated: `cargo test -p fluid-engine --test direction cross_connection`.

### TC7: near-balanced cross-connection needs stage 4 (criterion 4)
`near_balanced()` in `direction.rs` picks coil loads so that the proxy flows (Q/dT) say Jb to Ja but the real flows (enthalpy at the real inlet temperatures) say Ja to Jb. Expected: `status: ok`, the hidden `calculate_traced` reports 1 or 2 re-orientations (at least 1), X is `a_to_b`, X carries under 0.5 % of the total, conservation holds, and the all-ends-swapped / reversed-order variants give the same numbers (1e-12).
Automated: `cargo test -p fluid-engine --test direction a_near_balanced`. Also `ordinary_systems_need_no_re_orientation`: every other corpus system reports 0 re-orientations.

### TC8: swap and permutation invariance (criterion 2)
`cargo test -p fluid-engine --test direction swap_and_permutation`. Covers 14 fixtures (6 v1 + 8 v2 valid) and 14 topology documents in v1 and v2 form (28), under all ends swapped, alternate pipes swapped, reversed pipe order and fully reversed record order. Expected: numbers equal to 1e-12 relative, warnings equal as sets, directions flip exactly where ends were swapped, junction balance and port senses hold on every result, result validates against the v2 result schema.
Manual spot check: take `ac5-parallel-coils.json`, swap `a`/`b` of P3 only, post it, expect the numbers unchanged and `P3.direction` = `b_to_a`.

### TC9: every pipe has a direction (criterion 1 of the card)
`cargo test -p fluid-engine --test direction every_solved_pipe_has_a_direction`. On the live API: `curl ... | jq '[.results[] | select(.kind=="pipe") | .direction] | unique'` for every file in `schema/examples/v2/valid/` gives `["a_to_b"]` or `["b_to_a"]` (or both), never `null`.

### TC10: 200 coils (criterion 6)
`cargo test -p fluid-engine --test acceptance two_hundred` and `--test direction two_hundred_coils` (half the pipes drawn backwards). Expected: both pass, each under 1 s in a debug build (about 0.1 s).

### TC11: v1 numerics unchanged
`cargo test -p fluid-engine --test contract v1_fixtures_calculate_to_the_same_numbers_as_the_v1_pipeline`: results through `calculate_json` equal the v1 core's results exactly (`assert_eq!` on the whole result). All of `flow.rs`, `validation.rs`, `topology.rs`, `mixing.rs`, `acceptance.rs` pass unchanged (they exercise the v1 core and `calculate_json`).

## Edge cases and failure paths to try on the live API

1. **Stage stop.** Take `single-loop.json` and set coil C1's `load_btu_hr` to 0: only `invalid_parameter` is reported. Add a second coil loop with no boiler to the same file: still only `invalid_parameter` (stage 1 hides stage 2's `no_source`). `orient.rs::a_stage_stops_the_calculation_before_the_next_one`.
2. **Open end hides its cascade.** `open-end.json` returns one error, not also `port_unconnected` on B1.
3. **Version 3** gives `unsupported_version` (system level, message mentions "versions 1 and 2").
4. **A v1 pipe drawn against the flow** (v1 `from`/`to` swapped on a free pipe, e.g. PM in a mixing layout) now returns `ok` with `b_to_a`. A v1 `from` on a component `in` port used to be `invalid_port`; it now solves.
5. **A two-pipe junction with two `out` ports** (B1.out - J1 - C1.out) is `direction_conflict`, never `node_no_inlet`.
6. **Closed ring without a source** (two coils in a loop) is `no_source` on the coils and both pipes.
7. **Fractional/odd input** (version 2 with `a: null`) is still `schema_violation` (P2-T2, unchanged).

## Changed expectations in existing tests (also in the PR body)

| Test | Was | Now | Why |
|---|---|---|---|
| `contract.rs::v2_valid_fixtures_that_flow_a_to_b_calculate_in_the_interim_bridge` (renamed `every_v2_valid_fixture_calculates_ok`) | `ac5-backwards` expected `invalid` | every v2 valid fixture is `ok` | The interim bridge read `a` as upstream. The direction solve orients every pipe. |
| `contract.rs::bridge_reports_v2_end_names_and_the_open_end_wins` (replaced by `a_pipe_drawn_from_in_port_to_junction_is_no_longer_invalid_port` and `an_open_end_wins_over_other_document_errors_that_it_causes`) | A swapped component pipe gave `invalid_port` | It solves, `direction: b_to_a` | Either end may be either port in v2 (PLAN 14.1, 14.4). The open-end half of the old test is kept: `open-end.json` gives exactly one error, `pipe_open_end`. |
| `api/tests/v2_live_binary_tester.rs::every_v1_and_valid_v2_fixture_calculates_ok_except_backwards` | `ac5-backwards` expected `invalid` / `invalid_port` | `ok`, all eight pipes `b_to_a` | Same reason. |

No test of the v1 core changed (`flow.rs`, `validation.rs`, `topology.rs`, `mixing.rs`, `acceptance.rs`, the `*_tester.rs` files): they call the v1 core or `calculate_json` on drawings that are valid in both worlds. Behaviour changes that no existing test covered are listed in OWNER_GUIDE.md section "What behaves differently".

## Not covered / limits

- The re-orientation limit (2) is only exercised by the near-balanced case; there is no test that reaches the `not_converged` outcome of stage 4 (it needs a system whose real flows never settle).
- No UI check (this task does not touch `ui/`).
- CI: the final head needs green `ci` and `portability (windows)`. `portability (macos)` is ignored by owner decision.

## Round 1 fix (architect decision on PR #26): extra test cases

Setup is unchanged. Run each command on its own.

### TC-R1: stage-4 determinism (reviewer finding 1)
- `cargo test -p fluid-engine --test direction the_recirculation_case_is_identical_under_the_reviewers_two_orders`. The reviewer's recirculation topology (C3 39900 BTU/hr at 20 F, tiny coil CR on Jb) in the order `[P1..P8,X,R1,R2]` and `[P7,P6,X,P4,P2,P3,R1,P8,R2,P5,P1]`: both `ok`, serialized `results` exactly equal. Before the fix the second order gave `not_converged`.
- `cargo test -p fluid-engine --test direction random_record_orders_and_end_swaps_give_bit_identical_results`. 60 seeded random permutations of components, nodes and pipes with random end swaps, for the C3 79950 BTU/hr, 40 F case and the recirculation case: serialized `results` exactly equal (`direction` read against the base document's ends).
- The live API test is `cargo test -p fluid-api --test direction_live_binary_tester pipe_order_does_not_change_a_stage_four_solve`: the same two pipe orders through the real binary, both `ok`, equal `results`.

### TC-R2: stage-4 sign failures (finding 2)
`cargo test -p fluid-engine --test direction a_free_reversal_does_not_leak_next_to_an_unrelated_zero_flow`. The 79950/40 loop plus a disconnected copy (ids with `_2`, C3 79929.90259624072 BTU/hr). Expected: `status: invalid`, empty `results`, exactly one error: `zero_flow` on `X_2`; no `reverse_flow` anywhere; same in 20 seeded record orders. The first loop alone is `ok`.

### TC-R3: scoped open-end suppression (finding 3)
- `cargo test -p fluid-engine --test orient open_end_suppression_is_scoped_to_its_connected_part`: a valid loop, a coil `CX` with no pipes, an isolated junction `JX`, and a separate part with an open end (`Q2`, field `b`). Expected exactly four errors: `pipe_open_end` on Q2, `port_unconnected` on CX (`ports.in`, `ports.out`), `junction_dead_end` on JX. The free port next to the open end (B2.in) is not reported.
- `cargo test -p fluid-engine --test orient a_dead_end_junction_next_to_an_open_end_is_suppressed`: only `pipe_open_end`.
- `cargo test -p fluid-engine --test orient pipe_open_end_names_the_end`: `open-end.json` shape gives exactly one `pipe_open_end` with field `b`.

### TC-R3b: invalid-port end still counts as connected (round 2)
Each is one filter per invocation, run with `cargo test -p fluid-engine --test orient <filter>`:
- `an_end_with_an_invalid_port_still_counts_as_connected_to_its_object`: `open-end.json` shape with `pipes[1].a.port` removed gives exactly `invalid_port` P2.a, `pipe_open_end` P2.b (no `port_unconnected`).
- `an_unknown_reference_end_joins_nothing_so_its_ports_are_reported`: `a.id = "ZZ"` gives `unknown_reference` P2.a, `pipe_open_end` P2.b, `port_unconnected` B1 `ports.in`, C1 `ports.out`.
- `a_junction_end_with_a_port_still_counts_as_connected_to_the_junction`: exactly `invalid_port` P3.a, `pipe_open_end` P3.b; no `junction_dead_end`, no `port_unconnected`.
- Through the real API (`cargo test -p fluid-api --test http v2_open_end_with_an_invalid_port`, and `... v2_junction_end_with_a_port`): same issue lists, HTTP 200, `invalid`.

### TC-R4: SCHEMA.md
`docs/SCHEMA.md` status paragraph: the two "One cascade is suppressed" sentences read exactly as the architect's text. No other SCHEMA.md change.

### Changed expectations added in round 1
| Test | Was | Now | Why |
|---|---|---|---|
| `contract.rs::open_end_gives_pipe_open_end_with_field_b` (second half, both ends of P2 open) | only the two `pipe_open_end` issues | the two `pipe_open_end` issues plus `port_unconnected` on the ports the pipe left free | A pipe with both ends open touches nothing, so those ports are in no connected part with an open end; the scoped rule reports them. The first half (`open-end.json`) is unchanged. |
| `orient.rs::pipe_open_end_names_the_end_and_wins_over_the_ports_it_leaves_free` (both-ends-open half) | `only_code(PipeOpenEnd)` | `pipe_open_end` a, b plus `port_unconnected` B1.in, C1.out | Same reason. |

No exact-v1 assertion needed relaxing: the numeric comparison tests pass unchanged with the sorted stage-4 input.
