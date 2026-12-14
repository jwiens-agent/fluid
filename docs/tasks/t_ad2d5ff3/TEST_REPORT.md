# T3 test report (tester, round 0)

Head under test: af6bbf3 (PR #102) plus my new file `engine/tests/airside_duty_tester.rs`.

## Commands
- `cargo test -q --workspace` -> **626 passed, 0 failed** (51 binaries), before my file.
- `cargo test -q -p fluid-engine --test airside_duty` -> 14 passed (developer's tests).
- `cargo test -q -p fluid-engine --test airside_duty_tester` -> 7 passed (mine).
- `cargo fmt --check`, `cargo clippy -q --workspace --all-targets` -> clean.
- `grep -rn CoilMode engine/src` -> no output.

## My cases (black box through `calculate_json`, other numbers than the developer's)
| Criterion | Test | Result |
|---|---|---|
| 2 | `ac2_cooling_other_numbers_and_mode_swap_identical` (50 F water, 58 F set, 75 F air; flip mode -> byte-identical) | pass |
| 2 | `ac2_mode_is_ignored_on_every_v3_fixture` (flip mode on every v3 valid fixture with an air side coil) | pass |
| 3 | `ac3_unusable_water_one_issue_no_mode_word` (70 F water, both modes: one `coil_water_temp_unusable` on C1, "entering water ... towards the setpoint", no "mode") | pass |
| 4 | `ac4_zero_duty_has_no_coil_issue` (RC-R1, setpoint = entering air 75 F: no coil issue; result is invalid on the room R1 `RoomDtTooSmall`, not on C1 - the 72.1-2 case) | pass |
| 5 | `ac5_nominal_equal_refused_and_reverse_direction_accepted` | pass |
| 6 | `ac6_crossing_sweep_never_panics` (rc-r1 and rc-k-110, offsets 1 F ... 1e-12 F both sides) | pass |
| 7 | `ac7_no_coilmode_in_engine_src` (word match over all of engine/src) | pass |
| 1 | developer's tests keep `golden.rs`, contract tests and T2's every-fixture load test green (in the 626). I did not re-run the developer's before/after byte comparison over all fixtures. | covered by the full suite only |
| T2 item (saturated heating coil sign) | developer's `a_saturated_heating_coil_cools_its_water_...` (14-test file) | pass |

## Coverage
All criteria 1-7 and the T2 item are covered. Criterion 1 relies on the existing golden tests and the developer's before/after run, not on a new test.

## Handoff notes
- The handoff said RC-S zero-duty gives `setpoint_wrong_side` on R2. For RC-R1 I saw `RoomDtTooSmall` on R1: a different fixture, not a contradiction.
- In my zero-duty test the coil result is absent (status invalid), so zero flow is checked only by the developer's network-level tests.
- `OWNER_GUIDE` lists 2 engine-invalid fixtures that change; not independently re-derived.
- CI: see the verdict comment on the card.

## Fix round 1 (head 2728dbf)

Scope check: `git diff --stat 53cc026 2728dbf` touches only graph.rs (one arm: `Duty::None => 0.0`), airside_duty.rs, SCHEMA.md (the two spots), docs/tasks/t_ad2d5ff3/**. Goldens untouched.

New tester file `engine/tests/airside_duty_tester_r1.rs` (3 tests, all pass), with loads different from the architect's table:
| Case | Result |
|---|---|
| intermediate_loads_are_settled_exactly (loads 0.5/10/300; 44 cooling and 180 heating ok with entering air > / < 55; wrong-water cases exactly one coil_water_temp_unusable on C1; max_iter 1/2 same issues or one not_converged) | PASS |
| off_band_ends_on_zero_flow_both_pipes (loads 1e-12, 1e-11, 1e-7, both modes, 44/180 F; exactly [zero_flow P1, P2], no warnings; max_iter 1/2) | PASS |
| sweep_points_are_deterministic | PASS |

Commands: `cargo test -q -p fluid-engine --test airside_duty_tester_r1`; `cargo test -q --workspace` -> 53 result lines, 638 passed, 0 failed (developer's 635 + my 3); `cargo clippy --workspace --all-targets` clean; `cargo fmt --all --check` clean.

Developer's round-1 tests (airside_duty.rs, 16) pass in the full run and cover: off coil heat 0.0 (equal and in-band 60+5e-10), full-path rc-r1 zero_flow, strict sweep table with max_iter 1/2, SCHEMA/docs items by inspection.

Criteria: all of round 1's required changes 1-3 are covered. SCHEMA.md edits and PR-body wording verified by reading the diff.

Unclear/deviation: architect asked that network-level `solve::solve` on an off coil give only `zero_flow` errors; the engine gives one `internal_error` there (flow.rs guard), and `zero_flow` appears only in the full Calculate path. Documented by the developer, reachable from no full Calculate, proposed as backlog. I accept it as non-blocking. Also SCHEMA.md L663 still has a coil clause for `setpoint_wrong_side`, and the 626 -> 635 workspace count is not reconciled (backlog).
