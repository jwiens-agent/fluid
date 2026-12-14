# Owner guide: V2.1.1-T2 Signed loads (engine)

## What changed and why
Inside the engine, a room and a Direct load coil now carry one signed number, the
load: positive adds heat to the air or water (a room warms, a coil warms its
water), negative takes heat out. Before, they carried a positive load plus a
"heating/cooling" mode. Old v1/v2/v3 requests still say heating or cooling; that
word is turned into a sign the moment the file is read (cooling = +Q, heating = -Q),
so their results do not change by a single byte. This is the groundwork for v4
(the plan's R31). The Air side coil still reads its mode; T3 removes that.

Visible differences, all internal or in error words:
- Room "wrong side" errors now say "its load adds heat, so the supply air must be
  below its 50.0 F setpoint, ..." instead of "it is set to cooling". Code and field
  are the same.
- A zero load is an `invalid_parameter` on `parameters.load_btu_hr` for a Direct load
  coil and a Calculated room. You can only reach it through the internal API until
  v4 exists; old formats still reject it with the old text.

## Run it
In the sandbox (the Mac has no cargo): `cd engine && cargo test -q`. Expect 550 passed.
Check `git diff --stat main -- engine/tests/golden schema` is empty.

## Manual checks
1. `cargo test -q --test signed_loads`: 12 passed.
2. `grep -n "CoilMode" engine/src/{graph,net,solve,thermal}.rs`: nothing.
3. `cargo clippy --all-targets -- -D warnings`: clean.
4. Confirm the PR shows no change under `engine/tests/golden` or `schema/`.

## Files to read, in order
1. `engine/src/graph.rs`: `Duty`, `Coil`/`Room` with a signed load, `duty()`.
2. `engine/src/model.rs`: `CoilMode::signed_load` (the legacy conversion).
3. `engine/src/net.rs`: conversion at parse, `load_problem` (zero rule).
4. `engine/src/solve.rs`, `thermal.rs`, `system.rs`: sign-based logic and new texts.
5. `engine/tests/signed_loads.rs`: the new tests.
6. `docs/tasks/t_64b7da31/TEST_HANDOFF.md`: the list of existing tests I edited (L87).

## Known limits
- `legacy_invalid` is a small flag that keeps the old wording for legacy requests
  with a non-positive load; it goes away with the legacy formats.
- `system.rs`, `drawing.rs` and `model.rs` still name `CoilMode` (Air side coil, serde); T3.
- CI (`ci`, `portability (windows)`) is not run on my commits ([skip ci]); the tester's push runs it.
- Branch note: the worktree branch was `wt/t_64b7da31`; pushed as `feat/v2-1-1-t2` as named in the card.
