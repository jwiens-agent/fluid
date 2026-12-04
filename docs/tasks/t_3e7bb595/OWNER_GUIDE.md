# P3-T2 owner guide: engine accepts and ignores `connectors`

## What changed and why
Phase 3 lets boilers, chillers and coils carry a `connectors` layout (which sides the in/out connectors sit on, and whether they are swapped). The engine's parser now accepts that field so such drawings reach Calculate, and then ignores it: the results are exactly those of the same drawing without the field (SPEC R12). Omitted is fine, `null` or unknown keys are rejected as `schema_violation`. Calculation code is untouched.

## Run it on the Mac
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_3e7bb595
cargo test --workspace
```
Expect everything green (305 tests, 7 of them new in `engine/tests/connectors.rs`).

## Manual checks
1. `cargo test -p fluid-engine --test connectors` -> 7 passed.
2. `cargo run -p fluid-api`, then POST `schema/examples/v2/connectors/valid/ac5-layouts.json` and `schema/examples/v2/valid/ac5-parallel-coils.json` to `/api/v1/calculate`: the two results are identical.
3. POST `connectors/invalid/bad-sides.json`: a `schema_violation` naming `components[1]` and `diagonal`.
4. POST `connectors/valid/all-layouts.json`: 24 `pipe_open_end` errors, nothing else.

## Files worth reading, in order
1. `engine/src/model.rs`: new `Connectors` and `ConnectorSides`, and a `connectors` field on the v2 boiler/chiller and coil (same handling as `color`).
2. `engine/tests/connectors.rs`: the seven tests for the acceptance criteria.

## Known limits
- For errors inside a component's `connectors`, the reported JSON path stops at `components[N]` (existing behaviour of the tagged component type); the message names the cause.
- Nothing reads the field; geometry rules (spots, anchors) are enforced only by the UI.
- The Windows CI job was not run locally.
