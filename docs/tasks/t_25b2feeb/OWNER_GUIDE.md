# T6 owner guide: the engine now computes temperatures and results

## What changed and why

Until now the engine could check a drawing and work out how much water flows
in each pipe, but `calculate` still answered "solver not implemented". T6
finishes it. For a valid drawing the engine now:

1. validates it (T4),
2. guesses each coil's inlet temperature and from that how much water the coil
   needs (`flow = load / (enthalpy drop)`),
3. solves the flows (T5) and then the temperature of every pipe, mixing streams
   by energy (enthalpy), not by averaging temperatures,
4. repeats until the coil flows stop changing (they settle to 1e-10 in a few
   passes), and
5. returns the flows, GPM, temperatures and loads for every object, plus
   warnings.

Any error gives `status: invalid` with no numbers at all.

## Headline numbers (printed by the tests)

| Check | Reference | Engine | Deviation |
|---|---|---|---|
| AC5, boiler 180 F, three coils | PLAN section 5 (IAPWS-95) | worst of every flow, GPM and load | 0.036 % (limit 0.5 %) |
| Chiller 44 F, two coils | PLAN section 5 | worst | 0.0068 % |
| AC6 mix of 1000 lb/hr at 180 F and 3000 lb/hr at 140 F | 150.0115 F | 150.0124 F | 0.0009 F (limit 0.01 F) |
| 200 coils in parallel | under 1 s (debug) | about 30 ms | |

## Run it

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_25b2feeb
cargo test --workspace            # 196 passed, 0 failed (after merging main)
cargo test -p fluid-engine --test acceptance -- --nocapture --test-threads=1   # prints deviations
cargo test -p fluid-engine --test mixing -- --nocapture --test-threads=1       # prints the mix temperatures
```

There is no HTTP route for it yet (that is T7, a separate branch), so you can
try it from a Rust test or the Rust REPL-less way: add a quick test calling
`fluid_engine::calculate_json(include_str!("../../schema/examples/valid/ac5-parallel-coils.json"))`
and print the result.

## Manual checks

1. Run the first command. Expect `196 passed; 0 failed` across all test binaries. (182 was the T6 snapshot before merging `main`; the merge brought in T7 tests and this round added 4 more.)
2. Run the acceptance command. Expect the lines
   `AC5: worst relative deviation 0.03602 %` and
   `Chiller: worst relative deviation 0.00680 %`.
3. Open `docs/PLAN.md` section 5 and compare the boiler line (8151.102 lb/hr,
   16.7734 GPM, return 164.6938 F) with the printed `AC5 B1 ...` lines (they print deviations and temperatures, not raw flow or GPM; read the flow and GPM from the result itself).
4. Run the mixing command. Expect `AC6: engine 150.012400 F`. A plain
   temperature average would be 150.000 F; the engine must be above it.
5. Look at `topology.rs`, test `heating_coil_on_a_40_f_supply_with_dt_20_is_out_of_range`:
   the error names coil C1 and says the outlet would be 20 F, outside 32 to 250 F.
6. Look at `forced_single_iteration_on_a_recirculation_case_is_not_converged`:
   with the iteration limit forced to 1 the injection loop returns one
   `not_converged` error and no numbers.

## Files worth reading, in order

1. `engine/src/thermal.rs`: the temperature solve. One enthalpy per pipe; sources fix theirs, coils add or remove `Q/m`, junctions take the flow-weighted average. Rows are divided by the inlet flow sum so every entry is at most 1 (the architect's note from T5).
2. `engine/src/solve.rs`: the outer loop (seed from the nearest upstream source, solve flows, solve temperatures, update coil flows), then results and the three warnings. `calculate_with_max_iter` is a hidden test hook.
3. `engine/src/lib.rs`: `calculate` is now validate then `solve::solve`. `parse_system` is untouched.
4. `engine/tests/acceptance.rs`: the AC5/chiller oracle checks, the conservation helper, fixtures, the 200-coil timing.
5. `engine/tests/mixing.rs`: AC6, three-inlet and mixed-scale mixes against a hand balance.
6. `engine/tests/topology.rs`: series, two sources, boiler + chiller, independent loops, injection loop, error cases.
7. `engine/tests/contract.rs` (small edit): two old tests expected the stub and now expect real results.
8. `docs/SCHEMA.md` (one paragraph): describes real `calculate` behaviour.

## Behaviour worth knowing

- **Temperature seed.** The first guess for a coil's inlet is the supply of the nearest upstream source (fewest pipes back). It usually only affects how many passes are needed, but in edge cases it can decide success: the check on the seed can reject a loop before its real coil inlet is known (architect design note, a possible later refinement). Ties at equal depth go to the source whose id sorts first, so the seed does not depend on file order.
- **Out of range.** A coil whose outlet would fall outside 32 to 250 F gets `temperature_out_of_range` on the coil. Exactly 32 and 250 are accepted for both inlet and outlet: a value outside the range by no more than 1e-7 F (round-off from the enthalpy inverse) is snapped to the bound; anything larger, e.g. a dT of 20.01 F onto a 52 F boiler, is rejected.
- **Warnings** (never block results): `mode_conflict` (heating coil with no boiler upstream, or cooling with no chiller), `source_load_reversed` (a boiler removing heat or a chiller adding it), `series_dt_adjusted` (a series coil whose actual dT differs from the entered one by more than 0.01 F).
- **Results shape.** Source load: boiler = heat added, chiller = heat removed. GPM basis: coil inlet temperature, source supply temperature.

## Known limits and not tested

- The branch is `wt/t_25b2feeb` (the worktree's own branch) rather than the `feat/t6-thermal` name in the card text.
- `region1_si` is never called by solver code (T3 decision); verified by grep, not by an automated test.
- Not tested: systems with many hundred junctions in a ladder layout (the 200-coil test uses two headers); the 1 s target is measured only for that layout.
- The UI and HTTP API do not show results yet (T7, T12).
- `README.md` was not touched, to avoid conflicts with the parallel T7 work.

## Round 1 fixes (architect decision on PR #13)

- `main` (with T7) is merged in with a normal merge commit. `api/tests/http.rs`: `valid_fixtures_match_calculate_json` now compares the raw HTTP bytes with `serde_json::to_vec(&calculate_json(..))` (re-parsing floats can differ by 1 ULP).
- `required_flow` snaps a coil inlet/outlet within 1e-7 F of 32 or 250 F to the bound. Tests in `topology.rs`: 52 F boiler + 20 F coil, 230 F chiller + 20 F coil, and dT 20.01 still rejected.
- `mixing.rs`: new case with a junction inlet sum of 2e9 lb/hr. I checked that without the sum normalisation it reports `singular system`.
- Seed ties at equal depth go to the source with the lowest id (byte-wise).
- Counts: Rust 196 passed (was 182 before the merge; the merge brought in T7, this round added 4 tests).
