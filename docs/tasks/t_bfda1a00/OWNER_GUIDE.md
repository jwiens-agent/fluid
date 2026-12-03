# Owner guide: P2-T18 Engine: proxy-zero streams decided by real flows

Kanban card: t_bfda1a00

## What changed and why

Before the engine solves, it guesses each pipe's direction from simple proxy flows (`Q / dT`). Your reviewer example R has two coils whose proxies are both 2000 lb/hr, so the cross pipe X looked like it carried exactly zero and the engine rejected it with `zero_flow`. Version 1 solved the same drawing (X ≈ 4.6408 lb/hr from Ja to Jb), because the real flows differ slightly.

Now such a pipe is **provisional**: the engine gives it a trial direction and lets the real flows decide. A true zero still gives `zero_flow`, as in v1. A wrong trial direction costs one of the existing re-orientations.

Trial directions are chosen by an **outward search from the sources** (PLAN 15.1, your option A). The search keeps every part of the drawing fed from a boiler or chiller, and gives every junction both an inlet and an outlet. That second property fixes the hub drawing the reviewer found: three loops joined to one junction by zero-flow pipes. The first version of this task returned `internal_error` for it, where main gives `zero_flow` on each of the three pipes. Now it gives `zero_flow` on each, as main does.

Source streams (boilers and chillers) are deliberately unchanged (Q-P2-7 in the plan).

## Run it

```
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test --workspace      # 309 pass (298 on main + 11 new)
```

## Manual checks

1. `cargo test -p fluid-engine --test direction p2_t18` should show 7 passing tests. Expected: R solves with X = 4.6408, R0 gives `zero_flow` on X, H and H′ give `zero_flow` on X only, and the hub drawings Z, Z′, Z″ give `zero_flow` on X1, X2, X3.
2. Optional, with the API (`cargo run -p fluid-api`): POST drawing R (see TEST_HANDOFF.md) to `/api/v1/calculate`. Expected: `status: ok`, pipe X about 4.6408 lb/hr. Change C3 to 40000 BTU/hr at 20 °F (R0). Expected: `invalid`, one `zero_flow` error on X.

## Files worth reading, in order

1. `engine/src/orient.rs`: `orient` (the new `provisional` list and the skipped `zero_flow`), `orient_provisional` (the outward search loop) and the `Search` helper at the end of the file (the reach rule).
2. `engine/src/lib.rs`: doc comment only; stage 4 needed no change.
3. `engine/tests/direction.rs`: the `p2_t18_*` tests at the end (drawings R, R0, H, H′, and the hub Z with its variants).
4. `engine/tests/orient.rs`: four stage-3 tests at the end (the last one is the hub).
5. `docs/tasks/t_bfda1a00/tester/`: the tester's live-binary replay, kept as evidence only (not part of the Cargo build).

## Known limits

- Source streams with a zero proxy flow are still rejected (Q-P2-7), as the plan says.
- macOS portability CI is ignored by your decision. Windows and `ci` must be green on the final head.
- No existing test expectation was changed. No production code in `api/` or `ui/` changed, and the final diff contains no `api/` file (the tester's API test moved under `docs/tasks/`). I did not run the UI.
