# Test report: V2.1-T4 Contract v3 (tester)

Developer head 5e99b4c. Tester adds `engine/tests/contract_v3_tester.rs` and this report only.

## Commands and results
- `cargo fmt --check`: clean. `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace` on 5e99b4c: all `test result` lines ok, 0 failed (developer's 361). `contract_v3.rs` 28, `contract.rs` 49, `golden.rs` 9.
- `git diff origin/main -- engine/tests/golden engine/tests/golden.rs`: empty (golden untouched).
- Tester file `contract_v3_tester.rs`: 6 passed.

## AC7 live API (binary built from this worktree, 127.0.0.1:8080)
Note: a stale server from another worktree already held port 8080 on my first attempt (it reported schema_version 2); I killed it and redid everything against this build (log: "fluid-api listening on 127.0.0.1:8080").
- `GET /api/v1/health` -> `{"status":"ok","engine_version":"0.1.0","schema_version":3}`.
- POST all 22 fixtures (`schema/examples/valid`, `v2/valid`, `v2/engine-invalid`, `v2/connectors/valid`): every body equals its golden file (`jq -S`): 22 identical, 0 diffs.
- POST `v3/valid/water-only.json`: HTTP 200, `version` 3, `status` ok, results B1, C1, P1, P2 (C1 6.165 GPM, 60000 Btu/hr); equals `v3/results/water-only.result.json`.
- POST `v3/valid/rc-s.json`: HTTP 200, `version` 3, `invalid`, 15 errors on C1, C2, R1, R2, R3, DJ1, DJ2, D1..D8, empty results; equals `v3/results/interim-airside-not-available.result.json`.

## Independent schema validation
Ajv 8.20 (draft 2020-12, JS, not the Rust crate) over the two v3 schemas: 38 files, 0 mismatches. `v3/valid` and `v3/engine-invalid` pass the request schema, `v3/invalid` (25) all fail it, `v3/results` pass the result schema.

## Hand cases (contract_v3_tester.rs), all pass
`max_water_gpm` as string/true/[20] -> one `schema_violation`, version 3; coil `parameters` as array -> `schema_violation`; room `connectors.sides` "diagonal" -> `schema_violation` naming `sides`; v2-shaped doc with `version: 3` -> `schema_violation` in a version 3 envelope; v2-shaped doc with `version: 4` -> one `unsupported_version`, exact message "versions 1, 2 and 3 ... Set `version` to 3.", object_id null; duct end naming pipe P1 -> `invalid_port`.

## Criteria coverage
AC1 schemas, AC2 codes (ALL = 32, v2 enum excludes six), AC3 compatibility (bit-for-bit + golden), AC4 interim, AC5 versions/health: covered by `contract_v3.rs`, `contract.rs`, api tests, plus live check. AC6: diff stat of tests shows only the listed files plus `api/tests/http.rs::domain_errors_are_200_invalid` (v3 -> 4, justified) and `solve.rs` one match arm. AC7: done above. Uncovered: none. The six new codes cannot be raised yet (T6/T7), so only schema-level coverage exists for them (known gap).

## Handoff notes
- Handoff says version 4 "v2-shaped"; a v3-shaped document with version 4 gives `schema_violation` (it is parsed with v2 types, as PLAN 59.4 designs), not `unsupported_version`. Not a defect; worth knowing.
- Handoff step 2 omits that port 8080 may be occupied; check `/health` reports 3.
