# Test report: V2.1.1-T2 Signed loads (engine)

Card t_64b7da31, PR #98, branch `feat/v2-1-1-t2`, developer head a92f519.
Setup: `cd engine; export CARGO_TARGET_DIR=/root/cargo-target TMPDIR=~/scratch/t_64b7da31`.

## Results
| Case | Result |
|---|---|
| Full suite on a92f519: `cargo test -q` (sum of "test result" lines) | 543 passed, 0 failed |
| `cargo clippy -q --all-targets -- -D warnings` | clean (also with my tests) |
| `cargo fmt --check` | clean |
| `git diff origin/main -- engine/tests/golden schema` | empty (criterion 1) |
| `grep CoilMode engine/src/{graph,net,solve,thermal}.rs` | empty (criterion 4) |
| Developer's `tests/signed_loads.rs` (10 cases: criteria 2, 3, 4, 5, 6) | pass |
| Tester `tests/signed_loads_tester.rs`, 5 cases (below) | 5 passed |

Tester cases (end to end through `calculate_json`):
1. `every_fixture_result_is_byte_identical_to_its_golden_file` (non-Windows only; my first version failed on windows CI because golden.rs allows last-digit float differences there, a test bug fixed in the second push): strict byte comparison with no tolerance, more than 20 goldens (criterion 1): pass.
2. `v3_cooling_room_solves_and_heating_room_on_a_55f_supply_is_wrong_side`: sign through the whole parse and solve path, error on R1 only when wrong (criterion 2, 3): pass.
3. `wrong_side_message_has_no_mode_wording_in_either_direction`: code `setpoint_wrong_side`, field `parameters.setpoint_f`, no "mode" (criterion 5): pass.
4. `v1_zero_or_negative_load_keeps_the_legacy_text`: L83 legacy text for 0 and -5: pass.
5. `v1_fixtures_raise_no_new_mode_conflict_codes`: error and warning codes equal the goldens for every v1 fixture (L84): pass.

Full suite with my file: 548 expected (543 + 5); developer's 543 verified before adding mine.

## Acceptance criteria coverage
1 golden/examples: covered (golden.rs, my case 1, empty diff). 2 sign rule 1e-9: covered by developer's signed_loads.rs (hand formula for coil and room) and my case 2 for the room end to end. 3 legacy conversion: developer's two tests over every v1/v2/v3 fixture. 4: developer's grep test and my grep. 5: developer's test and my case 3. 6 zero load: developer's three tests (internal API, as the criterion states). No uncovered criteria.

## Handoff notes
- The handoff was clear and every command reproduced. The v2 conversion path and the zero-load criteria are covered only by the developer's tests; I did not duplicate them.
- Not tested by me: the Air side coil (T3 scope).

## CI
See the final section appended after the CI wait.

## Fix round 1 re-test (head 07d4074)
No new test files; the developer's two new tests were run and checked.

| Case | Result |
|------|--------|
| `every_fixture_reports_room_and_direct_load_coil_loads_as_requested` (all v2 + v3 valid/engine-invalid requests with results) | PASS |
| `named_fixtures_keep_their_positive_room_loads` (rc-r2 R1 30000, rc-k-110 R1 96000, rc-k-max-15 R1 96000) | PASS |
| Same two tests against 861177f's `system.rs` (scratch worktree) | FAIL as required: R1 got -30000 / -96000 / -96000 |
| `git diff --stat main -- engine/tests/golden schema` | empty (goldens, schema untouched) |
| Scope `git diff --stat 861177f 07d4074` | only system.rs, signed_loads*.rs, docs/tasks/t_64b7da31/** |
| Doc comment on `every_fixture_result_is_byte_identical_to_its_golden_file` | updated as requested |

Commands: `cd engine && cargo test -q` -> 550 passed, 0 failed; `cargo test -q --test signed_loads` -> 12 passed.
Uncovered criteria: none. Handoff: accurate; counts (550 / 12) match.
