# Test report: V2.1-T7 Coupled solve and Air side coil results

Tester run on PR #89, developer head `6ce6223`. I changed no application code. I added `api/tests/v3_live_binary_tester.rs` and this report.

## Commands

```
cargo fmt --check                                          -> clean
cargo clippy --workspace --all-targets -- -D warnings      -> clean
cargo test --workspace                                     -> 576 passed, 0 failed (developer head)
cargo test -p fluid-api --test v3_live_binary_tester       -> 5 passed, 0 failed
git diff $(git merge-base origin/main HEAD) -- engine/tests/golden engine/tests/golden.rs  -> empty (goldens byte-identical)
git diff $(git merge-base origin/main HEAD) --stat -- engine/tests api/tests              -> http.rs, t17_live_binary_tester.rs, airside_network.rs, contract_v3.rs, proxy_rule.rs modified, coupled.rs new
```

The five modified files match the table in TEST_HANDOFF.md exactly; every edit there is listed (7 test edits, 1 fixture deleted). They all follow from removing the interim error or adding the card's fixtures.

## Cases (live binary: each test starts the real `fluid-api` binary and POSTs over HTTP)

| Case | Result |
|---|---|
| AC1/AC7 RC-S: C1 flow 3334.001759, gpm 6.658111723, eff 0.6319702602, UA 2450.603788, outlet 54.77612021; C2 flow 1895.448777, eff 0.6; CH1 flow 5229.450536, inlet 54.6869554; rooms R1..R3 flows; return temps = setpoints; CH1 load = C1 + C2; water_dt = abs(in - out); no errors or warnings | PASS |
| AC2/AC7 RC-K 120 F: `coil_capacity_exceeded`, C1, field `parameters.leaving_air_temp_f`, exact message (20.00 GPM, 116.1 F, 120.0 F), results `{}` | PASS |
| AC2/AC7 RC-K 110 F: flow 7218.052805, ratio 1.485318567 to nominal, gpm 14.80061423, eff 0.4285714286, UA 1284.445959, outlet 156.7089011 | PASS |
| AC3/AC7 RC-K-max 14.5 GPM: error message starts with the 14.50 GPM (set on the coil), 109.7 F, 110.0 F text | PASS |
| AC3 RC-K-max 15 GPM solves with the RC-K 110 numbers; 9.99 GPM gives one `invalid_parameter` on `parameters.max_water_gpm` | PASS |
| AC4 `coil_water_temp_unusable` (exact message, related `CH1`) | PASS |
| AC4 `airside_coils_in_series` on C1 and C2 with related ids and exact messages | PASS |
| AC8 RC-V1 (R1/R2 flow 5875.523331, R2 cfm 1312.594514, C1 load 28000), RC-V4 (one `room_setpoint_missed` on R2, "76.3 F, not its 75.0 F", C1 load 30100), RC-V9 (R2 return 74.83333333), RC-V12 (two `flow_undetermined`, R1 and R2) | PASS |
| AC5, AC6 (goldens), R19.4 audit tests, edge cases | Covered by the developer's `coupled.rs` (31 tests) and `proxy_tests`; they pass in the full suite |

## Criteria coverage
AC1 to AC5, AC7 and AC8 each have at least one test. AC8's RC-V19 item is skipped by decision (Q-V2.1-16 -> C). AC6 is the goldens check (empty diff) plus CI below. Uncovered: none.

## Handoff notes
Nothing wrong or unclear. The handoff was followed as written. One note: the files outside the 62.1 list (graph.rs, net.rs, thermal.rs, validate.rs, drawing.rs, README.md) are declared in the handoff as plumbing; architect can overrule.

## CI
See the final section appended after CI finished.

---

# Round 1 (fix round on PR #89, developer head 9659c79)

Tester file: `api/tests/v3_live_binary_tester.rs` (5 new live-binary tests, `r1_*`; each starts the real `fluid-api` binary and POSTs to `/api/v1/calculate`). No application code or existing test was changed.

| Case | Result |
|---|---|
| `r1_shared_stream_never_exceeds_the_cap` (rc-k-110 + C0 in series, max 14.86 GPM; C0 72.4 and the reviewer's 72.61361121605006; both orders; C1 gpm <= 14.86, load 96000, C0 follows C1; 72.4 is `ok` in both orders) | PASS |
| `r1_beyond_tolerance_is_flow_conflict_on_the_direct_coil` (C0 73.5; both orders; with/without cap: one `flow_conflict` on C0, related C1) | PASS |
| `r1_saturated_coil_gives_its_own_error` (0.5 GPM / 15,000 BTU/hr: one `coil_capacity_exceeded` on C1, field `parameters.leaving_air_temp_f`, "1.00 GPM (2 × nominal)"; CH1 58/200/249 F: one `coil_water_temp_unusable` on C1, related CH1; no `temperature_out_of_range`) | PASS |
| `r1_genuine_range_error_is_kept` (Direct load dT 150 F ahead of C1: `temperature_out_of_range` present, no capacity/unusable error) | PASS |
| `r1_one_point_duct_route_and_rating_preflight` (`invalid/duct-route-one-point.json` -> `ok`; RC-B alone gives one error; RC-B + no ducts gives the rating `invalid_parameter` plus a structural error) | PASS |

Earlier AC1-AC8 live tests (`ac7_*`, `ac4_*`, `ac8_*`) still pass: every T7 AC holds.

## Commands
```
cargo fmt --check                                          # clean
cargo clippy --workspace --all-targets -- -D warnings      # clean
cargo test --workspace                                     # 592 passed, 0 failed (587 developer + 5 new tester)
git diff $(git merge-base origin/main HEAD) -- engine/tests/golden engine/tests/golden.rs   # empty: goldens byte-identical
```

## Coverage of acceptance criteria
All of AC1-AC9 are covered (AC1-AC8 by round-0 tester and developer tests, AC9 / architect items 1-3 by the five new tests plus the developer's six in `coupled.rs`). None uncovered.

## Notes on the handoff
- The worktree path `.worktrees/t_f02ec718` is empty; the branch is checked out in the main checkout, where I worked.
- Reviewer's literal numbers (C0 72.6136 BTU/hr) solve `ok` with C1 under the cap when C0 is first, as the handoff says; the test accepts either allowed outcome.
- Deviation noted by the developer (air error wins when only the rating is wrong and the air solve fails) is pinned by an existing test; not a failure.

---

# Round 2 (fix round on PR #89, developer head c2e7f59)

Tester file: `api/tests/v3_live_binary_tester.rs` (3 new live-binary tests, `r2_*`, each POSTs to the real `fluid-api` binary). No application code or existing test was changed.

| Case | Result |
|---|---|
| `r2_bad_rating_is_never_masked_by_an_air_error` (1a: RC-B alone and with R1 setpoint 109.95 F: the same single `invalid_parameter` on C1 `parameters.nominal.capacity_btu_hr`, same message; 1b control: valid rating + 109.95 F gives only `room_dt_too_small` on R1; RC-B + no ducts: rating error plus a structural error) | PASS |
| `r2_first_saturation_in_a_pass_gives_no_range_error` (2a, 2b: B1 249 F, C1 nominal 175,000, heating Direct C0 dT 140 before C1, load 99,562.24 and 100,000: exactly one `flow_conflict` on C0, related `[C1]`, no `temperature_out_of_range`) | PASS |
| `r2_c_results_stay_as_they_were` (2c: 0.5 GPM / 15,000 gives one `coil_capacity_exceeded` "1.00 GPM (2 × nominal)"; CH1 58/200/249 F gives `coil_water_temp_unusable`; Direct 150 F dT still gives `temperature_out_of_range`; `rc-k-110` and `rc-k-max-15` still `ok`) | PASS |

Round-1 live tests and all earlier AC tests still pass.

## Commands
```
cargo fmt --check                                          # clean
cargo clippy --workspace --all-targets -- -D warnings      # clean
cargo test --workspace                                     # 597 passed, 0 failed (594 developer head + 3 new tester)
git diff origin/main -- engine/tests/golden engine/tests/golden.rs   # empty: goldens byte-identical
```

## Criteria / handoff notes
Architect items 1(a-b), 2(a-c) are covered live and in the developer's `coupled.rs` tests; item 4 (goldens) checked. The only existing-test edit is the allowed input-only change in `airside_network.rs::setpoint_wrong_side_for_a_coil`. Uncovered: none. Handoff followed as written (commands run from the main checkout, as the handoff says).
