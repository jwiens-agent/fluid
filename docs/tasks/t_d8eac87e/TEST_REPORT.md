# TEST_REPORT: V2.1-T17 The general orientation proxy (card t_d8eac87e)

Developer commit tested: fdbfdfa (PR #87). Tester adds only `api/tests/t17_live_binary_tester.rs` and this report.

## Commands and results

| Command | Result |
|---|---|
| `cargo fmt --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 533 passed, 0 failed over 46 test binaries (before my 3 new tests; 536 with them) |
| `git diff origin/main --stat -- engine/tests/golden engine/tests/golden.rs` | empty: goldens byte-identical |
| `git diff origin/main -- engine/tests/direction.rs engine/tests/series_rooms.rs`, non-comment +/- lines | none: comment-only edits |
| `cargo test -p fluid-api --test t17_live_binary_tester -- --nocapture` | 3 passed, 0 failed |

## Developer cases (handoff cases 1-15)
Cases 1-13 are the developer's tests in `engine/tests/proxy_rule.rs` and `system::proxy_tests`; all pass in the full suite (proxy_rule 15, proxy_tests 3). Cases 14-15 (golden, existing tests) pass. The handoff's setup, counts and expectations matched what I saw.

## Tester API cases (real `fluid-api` binary, built from this branch)
| Case | Result |
|---|---|
| `example_r_v1_and_v2_both_drawings_solve_over_http`: R, v1 and v2, X Ja->Jb and Jb->Ja | PASS. `ok`; X 4.640771319312989 lb/hr, gpm 0.00954969988686809, direction a_to_b / b_to_a as drawn, in all four |
| `example_r0_is_zero_flow_on_x_only_over_http`: R0 (C3 40000/20), v1 and v2 | PASS. `invalid`, exactly one error: `zero_flow` on X |
| `rc_v20_over_http_is_not_refused_by_orientation` | PASS. `invalid`, version 3, one `invalid_parameter` on C1 `parameters.coil_type` (the interim Airside error), so orientation did not refuse it |

R0 response, recorded: `{"errors":[{"code":"zero_flow","object_id":"X","message":"Pipe X: the solved flow is -0.000 lb/hr, so it carries no flow. ..."}],"status":"invalid","version":2}`.

## Acceptance criteria coverage
AC1 (R solves as in v1): proxy_rule case 1 and API case 1. AC2 (R0 zero_flow, B2 variants): cases 2-4 and API case 2. AC3 (RC-V20): cases 5-7 and API case 3. AC4 (T15 cases): existing `series_rooms.rs`. AC5 (rule-failure precedence): cases 8-9. AC6 (proxy equals seed step bit for bit): case 10-11. AC7 (no per-kind formula): case 12. AC8 (goldens, order independence): cases 13-14. AC10 (live API): API cases. No uncovered criterion.

## Unclear / notes
- The R0 message prints "-0.000 lb/hr" (negative zero). Cosmetic only; no criterion covers it.
- The handoff's reference to "the live API check, criterion 10" matches the card's tester list, not a numbered AC in the body; fine.
- The full RC-V20 airside values can only be checked at engine level (the API refuses Air coils with the interim error), which the developer's case 5 does.

## CI
See the verdict note on the card; the final run is on the pushed head.

## Round 1 additions (developer, real `fluid-api` binary built from the round-1 head)
- R-B2 (R with X replaced by a second boiler B2, Ja → B2.in, B2.out → Jb; pipes Q1, Q2) POSTed to `/api/v1/calculate`, v1 and v2 forms: `ok`; Q1 `a_to_b` 4.640771319313899 lb/hr, Q2 `a_to_b` 4.640771319313899 lb/hr, in both versions.
- Comparison with the v1 reference X = 4.640771319312989 lb/hr: difference 9.1e-13 lb/hr, relative 1.96e-13 (within the 1e-9 the tests use).
- RC-V20 POST: `invalid`, one `invalid_parameter` on C1, `parameters.coil_type`, message "Coil C1: it is an Air side coil, but the Airside calculation is not available in this build yet. Remove the Airside objects to calculate the water side."
- Full suite after round 1: 540 passed, 0 failed (proxy_rule 15, proxy_tests 3).

## Round 1 tester verification (head 7e4328c plus the tester file)
New file `engine/tests/t17_ring_tester.rs` (an engine test folder file, as the architect's comment places tester files; no application code changed). It renames duct D2 to each of D0, A1, Z9, D10, D1x (connection references too) and records the ducts, rooms, components and pipes in original, reversed and rotated order, on RC-V10 (R2 heating 4,000 @ 75 F) and RC-V8 (R2 heating 2,000 @ 70 F). Cases, all PASS:
1. `rc_v10_heating_r2_is_the_same_for_any_duct_name_and_record_order`: status ok, R2 4161.829026 lb/hr (1e-6), supply 79.0 F in all 18 variants.
2. `rc_v8_heating_r2_is_the_same_for_any_duct_name_and_record_order`: R2 4161.829026 lb/hr in all 18 variants.
3. `unchanged_rings_stay_ok_for_any_duct_name`: unchanged RC-V10 and RC-V8 solve with D0 and Z9.
Guard check: with `engine/src/orient.rs` restored to a5a8aad, cases 1 and 2 FAIL with the reviewer's error ("Room R2: it is set to heating at 75.0 F, but the supply air reaching it is 55.0 F ..."); with the round-1 orient.rs they pass.
Commands: `cargo fmt --check` clean; `cargo clippy --workspace --all-targets -- -D warnings` clean; `cargo test --workspace` 543 passed, 0 failed (540 plus 3). `git diff --stat origin/main..HEAD -- engine/tests/golden` is empty (goldens byte-identical). All T17 ACs (1-8, 10) remain covered by the developer cases plus API cases above; no uncovered criterion.
Notes: the developer's "move tests" item was overruled by the architect, so nothing moved; correct. Developer docs say 540 tests; the final count is 543 with the tester file.
