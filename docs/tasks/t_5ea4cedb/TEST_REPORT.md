# T2 tester report — round 2

Tested card `t_91cad12c` on `wt/t_5ea4cedb`. The implementation candidate examined before adding this independent regression was `abfb08dc0ee6a68d09dfeaad07743a1e586fd2a5` (draft PR #5). Its `ci` check was green before the tester-test commit; CI for the new final head is the merge gate and is recorded in the Kanban verdict.

## Independent automated coverage added

`engine/tests/round2_tester.rs` exercises the public `parse_system` and `calculate_json` entry points rather than the deserializer implementation:

| Case | Expected result | Status before final-head CI |
|---|---|---|
| Valid `single-loop` strings | Parses and reserializes `from.port`, `to.port`, and coil `mode` as strings | Added; pending Rust CI execution |
| `from.port = {"out": null}` | Parser error; `calculate_json` has exactly one `schema_violation`, never `internal_error` | Added; pending Rust CI execution |
| `to.port = {"in": null}` | Same structural rejection | Added; pending Rust CI execution |
| Coil `mode = {"heating": null}` | Same structural rejection through the internally tagged component path | Added; pending Rust CI execution |
| `port = 0` | Same structural rejection | Added; pending Rust CI execution |
| Unknown `"left"` port / `"warming"` mode | Structural rejection; unknown-port error keeps both allowed port names | Added; pending Rust CI execution |
| Omitted endpoint port | Parser still accepts it | Added; pending Rust CI execution |
| `pipe-from-in-port` / `pipe-to-out-port` fixtures | Parser still accepts the intentionally value-invalid reversed string ports | Added; pending Rust CI execution |

## Commands and results

| Command | Result |
|---|---|
| `cargo test -p fluid-engine --test round2_tester -- --nocapture` | Not runnable locally: `bash: cargo: command not found` (exit 127). No Rust compiler or `rustup` binary exists in this test sandbox. |
| `cargo test -p fluid-engine --test contract enum_fields_accept_only_strings -- --nocapture` | Not runnable locally for the same missing-toolchain reason. |
| `cargo fmt --all --check` | Not runnable locally for the same missing-toolchain reason. |
| `npm ci && npm run lint && npm run typecheck && npm test && npm run build` in `ui/` | **PASS**: lint and typecheck exit 0; Vitest reports 5 files / 37 tests passed; production build succeeds. `npm ci` reports 0 vulnerabilities. |
| Earlier candidate exact-head CI, `abfb08d` | **PASS**: `ci` completed successfully (run 46782601622). This does not replace CI verification for the tester-test commit. |

## Acceptance-criterion coverage

| Criterion | Covering automated checks | Result |
|---|---|---|
| AC1 valid request fixtures parse and round-trip | Existing `every_valid_fixture_passes_schema_and_parses`, `serde_round_trip_of_every_valid_fixture_is_lossless`, UI valid-fixture tests; independent valid-string check | Covered; Rust execution deferred to final-head CI |
| AC2 invalid request/schema and parser behavior | Existing fixture/structural tests and `enum_fields_accept_only_strings`; independent enum-object, number, unknown-string, omitted-port, and reversed-port checks | Covered; Rust execution deferred to final-head CI |
| AC3 result fixtures and Rust results satisfy result schema | Existing result-fixture and engine-output contract tests; UI result-fixture tests | Covered; Rust execution deferred to final-head CI |
| AC4 exact issue-code strings/severity | Existing `issue_code_*` Rust tests and UI issue-code tests | Covered; Rust execution deferred to final-head CI |
| AC5 documentation completeness | Existing documentation contract coverage plus manual inspection of the round-2 double-rounding wording in `docs/SCHEMA.md` | Covered |

**Uncovered criteria:** none.

## Handoff clarity

The handoff's Rust total was stale after adding the independent round-2 tester regression. It is updated in this push from 37 to **38** (32 contract + 3 round-1 tester + 1 round-2 tester + 2 API); the UI total remains 37. The local handoff's claim that the Rust toolchain installs itself could not be followed in this sandbox because neither `cargo` nor `rustup` is installed or on `PATH`; final-head GitHub CI is therefore required to verify Rust compilation, formatting, clippy, and the 38-test Rust suite.