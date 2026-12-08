# V2.1-T17: The general orientation proxy (owner guide)

Kanban card: t_d8eac87e. Branch: `feat/v2-1-t17-general-proxy`. **Owner approval before merge** (covered by the blanket approval of 2026-12-08).

## What changed and why

Before drawing the pipes' directions, the engine makes a first guess of how much each coil or room needs, to decide which way a cross pipe or branch runs. That guess used a different formula for every kind of component (`Q / dT` for a coil, `Q / 20 F` for a Calculated room, `1.08 × CFM` for a User airflow room). Two coils that need very different flows could cancel in that guess (40000 BTU/hr at dT 20 against 80000 at dT 40), and the engine reported `zero_flow` on a pipe that really carries water.

Your decision (Q-V2.1-14 (b)) replaces this with one rule. **Every guess is the load's own seed flow**: the flow its own rule gives at its own supply temperature. That is the same number the iteration uses for its first pass, and it comes from the same function (`solve::seed_flow`). There is no formula per kind any more, so a future load (the rated air coil of V2.1-T7) gets its guess just by having a flow rule (R19.4).

The zero rule stays: a pipe whose two seed flows cancel exactly is still `zero_flow`.

## What changes for you (API example)

**Example R** (boiler at 180 F, coils C1 60000/20, C2 40000/20, C3 80000/40, free cross pipe X between Ja and Jb). `POST /api/v1/calculate` with the R document:

- before: `{"status":"invalid", "errors":[{"code":"zero_flow","object_id":"X", ...}]}`
- now: `{"status":"ok", ...}` with
  `"X":{"kind":"pipe","direction":"a_to_b","mass_flow_lb_hr":4.640771319312989,...}`
  (the value v1 gave; `b_to_a` if you draw X from Jb to Ja, the water still runs Ja to Jb).

**R0** (C3 = 40000 at dT 20, so C2 and C3 need exactly the same flow): unchanged. `{"status":"invalid","errors":[{"code":"zero_flow","object_id":"X","field":null}]}`. R with X replaced by a second boiler B2 now solves (B2 carries X's flow); with R0's C3 it gives `zero_flow` on B2's two pipes.

**RC-V20** (`schema/examples/v3/valid/rc-v20-equal-room-loads.json`: two rooms with equal loads of 12000 BTU/hr on a split return, one Transfer room R3):

- before: `zero_flow` on ducts D6 and D7 (the `Q / 20 F` guesses cancelled).
- now: the air side solves (`ok`): R2 and R3 each 2497.097416 lb/hr (550.5 CFM), R1 4994.194831, C1 load 25000 BTU/hr at 1123.75 CFM, entering air 75.83 F. It has one warning, `room_setpoint_missed` on R3, field `parameters.airflow_mode`: *Room R3: in Transfer mode it takes 550.5 CFM from its duct stream and reaches 66.7 F, not its 68.0 F setpoint. To reach the setpoint, lower the airflow of its duct stream or raise the supply air temperature.* A POST of the whole file still ends in the interim "Airside calculation is not available in this build yet" error on C1, until V2.1-T7; that error is the proof that orientation no longer refuses the drawing.

If a load's own rule refuses its seed temperature (a coil whose outlet would be below 32 F, for example), stage 3 now reports that error one stage earlier, in coil-id order, with the same text as before. A drawing whose balance cannot be solved at all (parallel sources) still reports `flow_undetermined` first.

## How to run it on the Mac

```
cd <the repo>
git checkout feat/v2-1-t17-general-proxy
cargo test --workspace            # 540 tests pass
cargo run -p fluid-api            # API on 127.0.0.1:8080 (FLUID_ADDR to change)
```

## Manual checks

1. In another terminal, save example R as `r.json` (see `engine/tests/proxy_rule.rs`, `Doc::r`, or the card's TEST_HANDOFF) and run
   `curl -s -X POST localhost:8080/api/v1/calculate -H 'content-type: application/json' --data @r.json | jq -c '.status, .results.X'`.
   Expect `"ok"` and X = 4.640771319312989 lb/hr, `a_to_b`.
2. Change C3 to `"load_btu_hr":40000,"dt_f":20` and repeat. Expect `invalid` with one `zero_flow` on X.
3. POST `schema/examples/v3/valid/rc-v20-equal-room-loads.json`. Expect the one interim error on C1 and no `zero_flow` / `reverse_flow` / `flow_undetermined`.
4. `cargo test -p fluid-engine --test proxy_rule` (15 tests) and `cargo test -p fluid-engine --lib proxy_tests` (3 tests) pass. `cargo test -p fluid-engine --test golden` passes with no golden file touched.

## Files worth reading, in order

1. `engine/src/solve.rs`: `LoadRef` and `seed_flow` (the one function), `SeriesPlan::seed_flows` (the seed step uses it); the flow rules now take a medium and a `LoadRef` instead of a directed graph.
2. `engine/src/orient.rs`: `proxy_flows` (stage 3: seed flows or the rule-failure issues), `flow_order` (a ring takes stage 4's start: just after the out port of its source with the smallest id) used by `load_roles` (which loads get a proxy, by roles only) and by the fixed governor flow in `orient`, `seed_temperature` (the seed walk on the undirected topology). The two kind constants are gone.
3. `engine/src/lib.rs`, `engine/src/system.rs`: the two call sites return the proxy issues; `system.rs` also holds the unit test that every proxy equals the seed step bit for bit.
4. `engine/tests/proxy_rule.rs`: the acceptance tests (R, R0, boiler variants, RC-V20, precedence, source-text test, order independence).
5. `schema/examples/v3/valid/rc-v20-equal-room-loads.json`, `docs/SCHEMA.md` (fixture list), `docs/OWNER_GUIDE.md` (the one row of 67.10.10, exact text).
6. `engine/tests/direction.rs`, `engine/tests/series_rooms.rs`: comment-only edits granted by 67.10.10.

## Known limits, and what is not tested

- The seed walk can pick a different source in stage 3 than in the iteration only where sources of different supply temperatures are joined through an open stream. Then the proxy is a guess at another temperature, which is all a proxy is: stage 4 seeds again and re-orients on real flows (audit A17 limit, unchanged).
- RC-V19 (a branch whose direction is judged on the converged state) is V2.1-T16's case and still reports `reverse_flow`.
- Windows and macOS were not run locally; CI (`ci` and `portability (windows)`) decides. The new source-text test normalises CRLF to LF.
- The 40 F rule-failure cases and R-B2 are covered in `proxy_rule.rs`; a ring with a lead-in is covered by the ring regression tests (round 1): `proxy_rule.rs` solves RC-V10 (R2 heating 4,000 @ 75 F) and RC-V8 (R2 heating 2,000 @ 70 F) with the duct D2 and with D2 renamed D0, and `system::proxy_tests` checks every proxy against the seed step on both renamed drawings.

## Round 1: rings (closed streams)

The architect found that renaming one duct changed the answer on a ring (a loop of rooms and a coil with no branch), because stage 3 started walking the ring at the smallest pipe id while stage 4 starts after the source. Now both start at the same place, and the order of loads (which is the governor) and the lead-in (rooms just upstream of a load) are taken from there, so no duct or link name matters (SPEC R19.4). This was needed in two places in `engine/src/orient.rs` (`load_roles` and the fixed flow of the governor in `orient`), through one helper, `flow_order`.

Manual checks:
1. `cargo test -p fluid-engine --test proxy_rule` shows 15 passed. The new ones are `rc_v10_with_a_heating_r2_does_not_depend_on_a_duct_name` and `rc_v8_with_a_heating_r2_does_not_depend_on_a_duct_name` (both `ok`, R2 at 4161.829026 lb/hr, results bit-identical with D2 or D0), and `the_unchanged_rc_v10_and_rc_v8_give_the_same_numbers_with_a_renamed_duct`.
2. `cargo test -p fluid-engine --lib proxy_tests` shows 3 passed; the new one checks every proxy against the seed step on RC-V10 and RC-V8 with D2 renamed D0.

Limit: with the duct renamed, the unchanged drawings agree to 1e-9, not to the last bit (the iteration's float rounding follows link id order, e.g. 54.99999999999999 against 55.0 F). The heating cases are bit-identical.
