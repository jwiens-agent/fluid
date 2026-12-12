# Tester handoff: V2.1.1-T2 Signed loads (engine)

Card t_64b7da31. Branch `feat/v2-1-1-t2`. Engine only; nothing in the UI, schema or
result files changes.

## Setup
```
cd engine
export CARGO_TARGET_DIR=/root/cargo-target TMPDIR=$HOME/scratch/t_64b7da31
mkdir -p $TMPDIR
```

## Full suite
```
cargo test -q          # expected: 550 passed, 0 failed across all test binaries
cargo clippy --all-targets -- -D warnings   # expected: no output other than "Finished"
cargo fmt --check      # expected: no output
```
Count passes with: `cargo test -q 2>&1 | grep "test result" | awk '{p+=$4;f+=$6} END{print p,f}'` -> `550 0`.

## Test cases (all in `engine/tests/signed_loads.rs`: `cargo test -q --test signed_loads` -> 12 passed)

| # | Test | Input | Expected | Criterion |
|---|------|-------|----------|-----------|
| 1 | golden / contract | `git diff --stat main -- engine/tests/golden schema` | empty (no golden, no example file touched); `cargo test -q --test golden --test contract --test contract_v3` pass | 1 |
| 2 | `a_direct_load_coil_warms_...` | Direct load coil +24000 BTU/hr on a 55 F stream; -24000 on 75 F | leaves at `T_in + Q/(m cp)` (+) and `T_in - Q/(m cp)` (-), 1e-9 relative | 2 |
| 3 | `a_room_warms_its_air_...` | room +24000 at 75 F setpoint, supply 55 F; room -24000, supply 95 F | air leaves at 75 F both times, equal to the hand formula, 1e-9 | 2 |
| 4 | `v1_and_v2_coils_convert_...` | every coil in `schema/examples/valid` and `v2/valid` | parsed internal load = +Q cooling, -Q heating | 3 |
| 5 | `v3_rooms_and_direct_load_coils_...` | every room and Direct load coil in `v3/valid` | same sign rule | 3 |
| 6 | `a_working_files_do_not_name_coil_mode` | `grep -n "CoilMode" engine/src/{graph,net,solve,thermal}.rs` | empty. `system.rs` and `drawing.rs`/`model.rs` still name it (Air side path and legacy parse, T3) | 4 |
| 7 | `the_room_wrong_side_text_...` | `rc-r1.json` with setpoint 50 F (+Q), and with mode heating (-Q) | one `setpoint_wrong_side` on `parameters.setpoint_f`; text says "adds heat, so the supply air must be below" / "removes heat, so the supply air must be above"; no "mode" anywhere | 5 |
| 8 | zero load tests (3) | internal API: Calculated room 0, Direct load coil 0; User airflow and Transfer room 0 | one `invalid_parameter` on `parameters.load_btu_hr` for the first two; the last two pass validation | 6 |
| 9 | every fixture keeps its load (new, fix round) | `cargo test -q --test signed_loads every_fixture_reports` | passes: for every v2 and v3 valid/engine-invalid request with results, each room and Direct load coil `load_btu_hr` equals the request value | 1 |
| 10 | named room loads (new, fix round) | `cargo test -q --test signed_loads named_fixtures` | rc-r2 R1 = 30000, rc-k-110 R1 = 96000, rc-k-max-15 R1 = 96000 | 1 |

## Edge cases to check by hand
- A legacy request with `load_btu_hr: 0` or negative still fails with the old text "load must be a number greater than 0 BTU/hr (got ...). Enter a positive load." (L83, kept via `legacy_invalid`). Existing validation tests cover it.
- Air side coil still reads its v3 `mode` (T3 removes it): its `Wrong side` and `mode_conflict` outputs are unchanged.

## L87 test edits (every edit to an existing test)
- `acceptance.rs`, `mixing.rs`, `topology.rs`: Rust-built pattern on `ComponentData::Coil { mode }` replaced by the sign of `load_btu_hr` (heat balance and expected leaving temperature).
- `net_core.rs`: `ComponentData::{coil,room}` built with a signed load instead of `CoilMode` (`Heating` -> negative); `room.mode()` assertion -> `room.duty()`; zero-load error text "load must not be zero".
- `airside_network.rs`, `series_rooms.rs`: expected `setpoint_wrong_side` texts reworded without "mode"/"set to cooling" (4 messages in 2 files).
- `validation.rs`: expects load -60000 for a heating Coil.
No other test, golden file or example was touched.

## Fix round 1 (architect decision on PR #98)
- `RoomResult.load_btu_hr` now reports `load_btu_hr.abs()` (as the Direct load coil result does). Before it leaked the internal signed value (rc-r2 R1 -30000, rc-k-110 and rc-k-max-15 R1 -96000). Results are now unchanged from main again; goldens and `schema/` stay untouched.
- Two new tests in `signed_loads.rs` (cases 9 and 10 above). Both fail on 861177f (R1 got -30000 / -96000) and pass now.
- `every_fixture_result_is_byte_identical_to_its_golden_file` (signed_loads_tester.rs): doc comment now says it covers golden v1/v2 fixtures on Linux/macOS (golden.rs covers Windows); v3 coverage is the new test.
- Totals: `cargo test -q` -> 550 passed, 0 failed; `--test signed_loads` -> 12 passed. fmt and clippy clean.
- Check scope: `git diff --stat 861177f HEAD` lists only engine/src/system.rs, engine/tests/signed_loads*.rs, docs/tasks/t_64b7da31/**.
