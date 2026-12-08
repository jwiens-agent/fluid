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
