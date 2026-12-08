# Owner guide: V2.1-T4 fix round 1

**What changed.** A v3-shaped drawing labelled with another version (4, 0, -1, 99) used to get a confusing "unknown field airside" error. Now it gets `unsupported_version` in a version 3 result (HTTP 200), as the contract says. v2-shaped drawings still answer in a version 2 result; bodies neither shape can read stay a 422 `schema_violation`. SCHEMA.md §8.3 now lists the messages of the six new codes, and §8.4 explains the version rule. The main guide is `docs/tasks/t_e22bcc23/OWNER_GUIDE.md` (updated: 367 tests, version-4 rows, golden tolerance note).

**Check it.** `cargo test --workspace` (367 pass). `cargo run -p fluid-api`, then post `schema/examples/v3/valid/water-only.json` with `"version": 4`: expect `"version":3` and `unsupported_version`.

**Files to read.** `engine/src/lib.rs` (`calculate_json`), `engine/tests/contract_v3.rs`, `api/tests/http.rs`, `docs/SCHEMA.md` §8.3-8.4.

**Limits.** Trailing text after a v3-shaped version-4 body gives the v2 error (unknown field `airside`), not a root-path error; the original v2 error is kept deliberately.
