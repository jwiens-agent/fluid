# Owner guide: V2.1.1-T4 Schema v4 and the engine accepts it

Kanban card: t_cf738808. Needs your approval before merge.

## What changed and why
The engine now accepts a new request format, **version 4**. In v4 a coil may be missing from the Water view or the Airside view (so the UI can have "not placed yet" coils), and loads carry their own sign (positive adds heat to the fluid, negative removes it) so the Cooling/Heating `mode` field is gone. A v4 drawing is converted inside the engine to the same internal model as before. Scope of the guarantees, as measured: (1) well-formed v3 drawings converted to v4 give the same result apart from the version; (2) invalid fixtures may differ in the serde location (` at line N column M`), and four fixtures differ on purpose (listed below); (3) requests still sent as v1, v2 or v3 give byte-identical output, which is a separate guarantee: no golden file changed, so there are no 70.4.4 Air side exceptions to list.

**Migration scope (measured).** A test calculates every v3 fixture (65 files in `valid/`, `engine-invalid/`, `invalid/`) together with its v4 counterpart. 61 pairs (60 `3 → 4` pairs plus the unchanged version-2 control `bad-version-2.json`) give exactly the same serialized result bytes apart from `"version": 3` → `4`; in `schema_violation` messages the serde position ` at line N column M` is masked first, because the conversion deletes the `mode` lines and moves it. Four fixtures differ on purpose (70.1.1) and each has its own pinned v4 outcome: `air-side-unknown-field` and `direct-load-with-air-field` (the expected-field list no longer names `mode`), `coil-without-airside` (now valid) and `room-load-zero` (the engine answers `invalid_parameter`). The test fails if a new v3 fixture has neither a counterpart nor a listed exception.

**Unplaced coils.** The engine never reads placement. It connects pipes and ducts only through the stored `a`/`b` ends; the editor must make sure no end references an unplaced coil. If a hand-written request still does, the coil is calculated as connected (not checked, like G3). The "no pipes" / `coil_no_air_flow` errors apply to an unplaced coil that nothing references. Please confirm this reading when you approve the merge. No UI change; the UI moves to v4 in T6.

## Run it on the Mac
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_cf738808
cargo test -q --no-fail-fast        # expect 672 passed, 0 failed
cargo run -q -p fluid-api           # then, in a second terminal:
curl -s -X POST http://127.0.0.1:8080/api/v1/calculate --data-binary @schema/examples/v4/valid/ac5-two-rooms.json | head -c 200
```
(the engine listens on `127.0.0.1:8080` by default; `FLUID_ADDR` changes it, see README.md).

## Manual checks
1. The curl above prints `"version": 4` and `"status": "ok"`.
2. `curl -s http://127.0.0.1:8080/api/v1/health` shows `"schema_version":4`.
3. Edit a copy of `schema/examples/v4/valid/rc-s.json`: add `"mode": "cooling"` to a room's `parameters`. POST it: HTTP 422, message names `mode`.
4. Set a room's `load_btu_hr` to `0`: HTTP 200, `invalid_parameter` on `parameters.load_btu_hr`.
5. Set `"version": 5`: `unsupported_version`, text ends "Set `version` to 4."
6. **Self-connected pipe**: `schema/examples/v4/engine-invalid/self-connected-pipe.json` has one pipe (`PSELF`) from `B1` out back to `B1` in. Today the engine answers `invalid_pipe`: "Pipe PSELF: both of its ends are on `B1`. Connect the pipe to two different objects." A test pins this exact answer, and I changed no behaviour. Once T6 lands you can open this file in the UI to see how it draws.
7. **AC5 with two rooms**: `schema/examples/v4/valid/ac5-two-rooms.json` (result in `results/ac5-two-rooms.result.json`): AC5's water side, with C1 an Air side coil serving RC-N's rooms R1 and R2; C2 and C3 stay Direct load. I used a 44 F chiller instead of the 180 F boiler, since a cooling coil cannot run on hot water; C2 and C3 became +40000 and +25000 (cooling) accordingly.

## Files worth reading, in order
1. `docs/SCHEMA.md` section 9 (and 8.4): the v4 field table, sign convention, migration table, fixtures.
2. `schema/system-description.v4.schema.json`: the schema (compare with v3: no `mode`, optional `position`/`airside`, `not: {const: 0}` on Direct load).
3. `engine/src/drawing.rs` (end of file): `DrawingV4`, `CoilComponentV4`, `from_v4`, `calculate_drawing_v4`.
4. `engine/src/model.rs`, `engine/src/net.rs`: a coil or room can carry a signed load; one-line use sites.
5. `engine/src/lib.rs`: version 4 dispatch and the new `unsupported_version` text.
6. `engine/tests/contract_v4.rs` (the migration test, `every_v3_fixture_has_a_v4_counterpart_...`), `engine/tests/contract_v4_tester.rs` (the Water and Airside unplaced-coil pins), `api/tests/contract_v4_http.rs`: the tests.
7. `schema/examples/v4/**`: converted copy of every v3 fixture plus the new ones.

## Known limits
- Rooms and coils with load 0 inside a **v3** document behave as before (refused by the schema); only v4 allows a zero room load.
- `from_v2` still invents a placeholder Airside position for v1/v2 documents (the engine never reads positions, so output is the same); the UI migration in T6 is where positions stop being invented.
- Inside the engine a v4 drawing is converted to the v3 model with placeholder positions and a signed-load override; a deeper refactor was out of scope.
- Not tested: the UI (untouched), a Windows run (CI `portability (windows)` does that).
- `ui/` still treats `schema_version` 3 as current until T6.


Kanban card: t_cf738808
