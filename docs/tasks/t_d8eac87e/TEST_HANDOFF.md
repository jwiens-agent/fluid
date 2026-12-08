# TEST_HANDOFF: V2.1-T17 The general orientation proxy (card t_d8eac87e)

Branch `feat/v2-1-t17-general-proxy`. Read `docs/PLAN.md` 67.10.10 and the card in section 64 alongside.

## What was built

- `engine/src/solve.rs`: **`solve::seed_flow(medium, LoadRef, lead, t_seed)` is the one seed-flow function.** `iterate`'s seed step (`SeriesPlan::seed_flows` → `SeriesPlan::seed_flow`) and stage 3 (`Topology::proxy_flows`) both call it. The flow rules (`required_flow`, `room_flow`, `user_room_flow`, `lead_in_room_flow`) now take `Medium` and `LoadRef` (id + `ComponentData`) instead of a directed `Graph`.
- `engine/src/orient.rs`: `proxy_flows() -> Result<Vec<f64>, Vec<Issue>>`; helpers `load_roles` (roles only: `is_load`, `series_rule`, `is_pass_through`, `sets_outlet_state`), `component_ports`, `seed_temperature` (the stage-3 seed walk). `ROOM_PROXY_DT_F`, `USER_AIRFLOW_PROXY` and the per-kind match are removed.
- `engine/src/lib.rs`, `engine/src/system.rs`: the two call sites return the proxy issues.
- Fixture `schema/examples/v3/valid/rc-v20-equal-room-loads.json`; SCHEMA.md fixture list; OWNER_GUIDE.md row (exact 67.10.10 text).
- Comment-only edits in `engine/tests/direction.rs` and `engine/tests/series_rooms.rs` (67.10.10 items 1–4, no assertion changed, no test renamed).

## Setup (exactly as typed)

```
cd /Users/jwiens/hermes-workspace/repos/fluid
git fetch origin && git checkout feat/v2-1-t17-general-proxy
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: fmt and clippy silent; `cargo test --workspace` reports **540 passed, 0 failed** in total over all test binaries (sum of the `test result:` lines, doc-tests included). Per binary: `proxy_rule` 15 passed; lib unit tests 21 passed (3 in `system::proxy_tests`).

## Test cases

| # | Test | Input | Expected | AC |
|---|---|---|---|---|
| 1 | `proxy_rule::example_r_solves_as_in_v1_with_no_re_orientation` | R (B1 180 F; C1 60000/20; C2 40000/20; C3 80000/40; X between Ja and Jb), v1 and v2, X drawn Ja→Jb and Jb→Ja | `ok`; X 4.640771319312989 lb/hr (1e-9); `a_to_b` / `b_to_a` as drawn; `calculate_traced` re-orientations 0; the four results agree (1e-12) | 1 |
| 2 | `r0_stays_zero_flow_on_x_only` | R with C3 40000/20 | exactly one error: `zero_flow` on X, field null | 2 |
| 3 | `r_with_x_replaced_by_a_boiler_solves_and_b2_carries_xs_flow` | R with B2 (180 F), `Ja → B2.in`, `B2.out → Jb` (pipes Q1, Q2) | `ok`; Q1, Q2 `a_to_b`, 4.640771319312989 (1e-9) | 2 |
| 4 | `r0_with_a_boiler_gives_zero_flow_on_both_b2_pipes` | R0 with B2 | exactly two errors: `zero_flow` on Q1, Q2 | 2 |
| 5 | `rc_v20_equal_room_loads_solves_with_one_warning` | RC-V16 with R2 load 16000 → 12000, `system::solve_air` | `ok`; R1 4994.194831, R2/R3 2497.097416, cfm 550.5079457, R3 return 66.66666667, DJ1 75.83333333, C1 25000 BTU/hr / 1123.749557 cfm (1e-6); one warning `room_setpoint_missed`, R3, field `parameters.airflow_mode`, related [], exact message | 3 |
| 6 | `the_rc_v20_fixture_is_rc_v16_with_equal_loads_and_gives_the_same_result` | the fixture file | equals the edited RC-V16 JSON value exactly and gives case 5's result | 3 |
| 7 | `the_rc_v20_fixture_is_not_refused_by_orientation` | `calculate_json` of the fixture | `invalid`, version 3, only the interim `invalid_parameter` / `parameters.coil_type` error | 3 |
| 8 | `a_rule_error_at_the_seed_is_reported_by_stage_3_with_no_zero_flow` | cross_connection, B1 40 F, C1 60000, C2 40000, C3 40000, dT 20 | exactly three `temperature_out_of_range` on C1, C2, C3 in id order ("inlet of 40.0 F … outlet would be 20.0 F"); no `zero_flow` | 5a |
| 9 | `a_rank_deficient_drawing_keeps_its_flow_undetermined_issues_whatever_the_rule_says` | `v2/engine-invalid/parallel-sources-header.json` with both boilers 40 F | the four `flow_undetermined` issues of its golden response (JSON-equal), no `temperature_out_of_range` | 5b |
| 10 | `system::proxy_tests::every_stage_3_proxy_is_the_seed_steps_flow_bit_for_bit` (unit, `cargo test -p fluid-engine --lib proxy_tests`) | R, R0 (on R's directions), RC-V16, RC-V20, `v2/valid/ac5-parallel-coils.json` | every non-zero proxy equals the seed step's flow for the same load by `to_bits()`; R's C3 seed walk goes through the open pipe X | 6 |
| 11 | `proxy_tests::a_transfer_room_and_a_source_have_no_proxy` | RC-V20 air network | proxy 0 for every non-load | 6 |
| 12 | `proxy_rule::no_proxy_formula_per_kind_is_left` | source text of `orient.rs`, `solve.rs` (CRLF normalised to LF) | no `ROOM_PROXY_DT_F` / `USER_AIRFLOW_PROXY`; the span `proxy_flows … orient(` has no `ComponentData` and no `AirflowMode` and calls `solve::seed_flow(`; `seed_flow` defined once, called by the seed step; `orient.rs` calls no flow rule directly | 7 |
| 13 | `r_and_r_with_b2_do_not_depend_on_the_order_or_the_ends`, `rc_v20_does_not_depend_on_the_order_or_the_ends` | reversed / rotated records, alternate pipe ends swapped (4 variants each) | same issues in the same order; results identical (exact `==`, directions excluded); R0 cases same errors | 8 |
| 14 | `golden` (existing) | — | passes, `engine/tests/golden/**` and `golden.rs` untouched (`git diff origin/main --stat -- engine/tests/golden engine/tests/golden.rs` prints nothing) | 8 |
| 15 | existing `series_rooms.rs`, `direction.rs`, `orient.rs`, api tests | — | pass; only comment lines changed (`git diff origin/main -- engine/tests/direction.rs engine/tests/series_rooms.rs` shows only `//`/`///` lines) | 4, 8 |
| 16 | `proxy_rule::rc_v10_with_a_heating_r2_does_not_depend_on_a_duct_name` | `rc-v10-transfer-lead-in.json`, R2 changed to heating 4000 @ 75 F, D2 and D2 renamed D0, `system::solve_air` | both `ok`; R2 4161.829026 lb/hr (1e-6), supply 79.0 F; the two results bit-identical | 5a, 8 |
| 17 | `proxy_rule::rc_v8_with_a_heating_r2_does_not_depend_on_a_duct_name` | `rc-v8-series-calculated-match.json`, R2 heating 2000 @ 70 F, D2 and D0 | both `ok`; R2 4161.829026 lb/hr; bit-identical | 5a, 8 |
| 18 | `proxy_rule::the_unchanged_rc_v10_and_rc_v8_give_the_same_numbers_with_a_renamed_duct` | the two unchanged drawings, D2 and D0 | same numbers to 1e-9, same warnings | 8 |
| 19 | `system::proxy_tests::a_ring_with_a_lead_in_gives_the_seed_flow_whatever_a_duct_is_called` | RC-V10 and RC-V8, D2 renamed D0 | every proxy equals the seed step's flow bit for bit; same count as with D2 | 6 |

## Live API check (criterion 10)

```
cargo run -p fluid-api &        # 127.0.0.1:8080
curl -s -X POST localhost:8080/api/v1/calculate -H 'content-type: application/json' --data @r.json | jq -c '.status, .results.X'
```

Build `r.json` as R in v2 form (the JSON of `Doc::r` in `proxy_rule.rs`) and also as v1 (pipes with `from`/`to`, no `route`), X drawn both ways. Recorded by the developer on this branch (v2, X Ja→Jb): `"ok"` and `{"kind":"pipe","direction":"a_to_b","mass_flow_lb_hr":4.640771319312989,...}`. R0: `invalid`, one `zero_flow` on X. `rc-v20-equal-room-loads.json`: `invalid`, version 3, one `invalid_parameter` on C1 field `parameters.coil_type` (the interim error, so orientation did not refuse it). Hand-check X = 4.640771319312989 and three RC-V20 values (R2 2497.097416; R3 return 66.66666667; C1 cfm 1123.749557) against `docs/reference/series_rooms_ref.out.txt` ("RC-V20 under V2.1-T17"). Check the OWNER_GUIDE.md row beginning `| A cross pipe between two branches whose coils need exactly the same flow` against the 67.10.10 text.

## Edge cases and failure paths

- A coil that cannot be seeded (40 F, dT 20) → rule errors, never `zero_flow` (case 8).
- A rank-deficient drawing wins over rule errors (case 9).
- Deferred followers and Transfer rooms get no proxy (case 11).
- A golden failure is a defect: do not re-record, never set `FLUID_UPDATE_GOLDEN`.
- CI: `ci` and `portability (windows)` must be green on the final head; ignore `portability (macos)`.

## Full suite

`cargo test --workspace` → 540 passed, 0 failed. Also `cargo fmt --check` and `cargo clippy --workspace --all-targets -- -D warnings` clean.
