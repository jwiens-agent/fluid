# Test report: V2.1-T6 Air network (PR #76)

Tester run on developer head 95fb7fc. The handoff's 27 cases in `engine/tests/airside_network.rs` already cover each case it lists, so I added no new test file. I verified them independently as below.

## Commands and results
- `cargo fmt --check`: clean.
- `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace`: **448 passed, 0 failed** (27 in airside_network.rs, 28 contract_v3, 9 golden).
- `git diff origin/main -- engine/tests/golden engine/tests/golden.rs`: empty (0 lines). Golden is byte-identical.
- `git diff origin/main --name-status -- engine/tests api/tests`: `A airside_network.rs`, `M contract_v3.rs`. Nothing else was edited. The contract_v3.rs diff touches only the three owner-approved tests (renamed, expectations moved to T6 outcomes) and a comment block. The fixture `interim-airside-not-available.result.json` is regenerated (C1 and C2 only) and is checked against the result schema in the test.

## Independent recomputation (/tmp script, cp = 0.240278972)
| Case | My value | Engine / reference (`airside_ref.out.txt`) |
|---|---|---|
| RC-R1 mass flow | 4994.194831 lb/hr | same, CFM 1080.03097 |
| RC-R2 mass flow | 4994.194831 lb/hr | same (30000/(cp x 25)), CFM 1163.970657 (extra ref) |
| RC-N room 2 | 2937.761665 lb/hr | same |
| RC-N total | 7931.956496 lb/hr | same |
| RC-N mixed return | 73.88888889 F | same |
| RC-N coil load | 36000 | same |
Return duct 1778.29807 CFM comes from the reference output; the test asserts it.

## Cases
| Case | Result |
|---|---|
| AC1 RC-R1 | PASS |
| AC2 RC-R2 | PASS |
| AC3 RC-N and balances, rc-s coupled air flows, order independence | PASS |
| AC4 all error tests (wrong side room/coil, dt too small, no_source, coil_no_air_flow, invalid_port, duplicate_id, range, flow_conflict, direction_conflict, port_unconnected, both-drawing report, not_converged) | PASS |
| AC5 same code as water (`solve_flows`/`solve_thermal` equality, no air-specific solver copy) | PASS |
| AC6 CI | see below |

## API run (`FLUID_ADDR=127.0.0.1:8099 cargo run -p fluid-api`, POST to /api/v1/calculate)
- rc-r1, rc-r2, rc-n: HTTP 200, version 3, status invalid, results {}, one interim `invalid_parameter` on C1 (`parameters.coil_type`).
- rc-s: same, interim error on C1 and C2 only. Nothing about rooms, ducts or junctions.
- rc-r1 with room setpoint 50: `setpoint_wrong_side` on R1, `parameters.setpoint_f`.
- rc-r1 with no rooms and ducts: `coil_no_air_flow` on C1, no field.
- rc-r1 with duct D1 end a on CH1: `invalid_port` on D1, field `a`, "Duct D1 ends at chiller CH1, which has no air ports."
All HTTP 200 with status invalid.

## Uncovered criteria
None.

## Handoff notes
Handoff was accurate and followable. Scope note: lib.rs, drawing.rs, flow.rs, README.md and SCHEMA.md are outside the PLAN 62.1 file list; the developer disclosed this. The design call (within 0.1 F of setpoint is `room_dt_too_small`, even slightly on the wrong side) is flagged for the owner.

## CI
See the verdict comment on the card for the job conclusions on the final head.

## Round 1 addendum (card t_ea5d011d), tested on 8514b27

Commands: `cargo fmt --check` (clean); `cargo clippy --workspace --all-targets -- -D warnings` (clean); `cargo test --workspace` = 450 passed, 0 failed (airside_network 29); `git diff 8a18f94 HEAD -- engine/tests/golden.rs schema` empty (goldens untouched).

Source diff: `solve.rs` only adds `ROOM_MIN_DT_TOLERANCE_F = 1e-9` and compares `|setpoint - t_in| < ROOM_MIN_DT_F - ROOM_MIN_DT_TOLERANCE_F`; ΔT check still precedes wrong-side. OWNER_GUIDE.md line 11 (|…| formula) and the R2/R3 ring row match the architect's text.

Boundary cases through the real `fluid-api` binary (POST /api/v1/calculate, rc-r1/rc-r2 with edited setpoints). Pass = only the interim `invalid_parameter` on C1 (air stage passed):
- PASS 55/55.1, 65/65.1, 75/75.1 (cooling); supply 70.1/room 70, supply 95.1/room 95 (heating).
- Controls still refused with `room_dt_too_small` on R1: 55.05/55, 65.099/65, supply 70.099/room 70, and exact 55/55.
Unit tests added by the developer cover the same pairs plus exact-message failures.

Uncovered criteria: none. Handoff note: the round-1 section of TEST_HANDOFF.md was accurate.
