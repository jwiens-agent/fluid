# Test report, fix round 3 (head 82916c8)
- S1 `cargo test -q -p fluid-engine --test contract_v4`: pass (24 tests).
- S2 mutation (inject -0.0 vs 0.0 in `normalised`): `every_v3_fixture_has` FAILS ("ac5-parallel-coils.json and its v4 counterpart differ"). Reverted.
- S3 byte_comparison_tells_negative_zero_from_zero: pass.
- S4 relabel mutation: FAILS "raw result version" left 3, right 4. Restored.
- S5 R2 paths use ../schema: consistent. S6 OWNER_GUIDE and PR body wording: verified (PR body has 60 3→4 + version-2 control, 70.4.4 Air side exceptions, no "before,.").
- S7 `cargo test -q --workspace`: 673 passed, 0 failed.
- Diff vs 48427e1: only contract_v4.rs, OWNER_GUIDE, TEST_HANDOFF; no engine code.
- CI on 82916c8: ci, portability (windows), portability (macos) all pass.
- Uncovered criteria: none. Handoff: clear.
