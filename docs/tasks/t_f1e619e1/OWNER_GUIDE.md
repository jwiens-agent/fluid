# P2-T3 Owner guide: the engine finds the pipe directions itself

Kanban card: t_f1e619e1

## What changed and why

Until now the engine assumed every pipe ran from its first end (`a`) to its second (`b`). Phase 2 lets you draw a pipe either way round, so the engine now works out which way the water flows in each pipe, then runs the same calculation as before on the result. Nothing about the numbers changed: AC5, AC6 and every v1 test give the same results, to the last digit in the v1 comparison test. What is new is:

- A pipe drawn "backwards" just works. Each pipe result says `direction: "a_to_b"` or `"b_to_a"`.
- Clear per-object errors for drawings that cannot work: an open pipe end, two `out` ports (or two `in` ports) joined together, a junction with only one pipe, a junction that only receives (or only sends) water.
- A free pipe between two points (a cross-connection) takes whichever direction the flows need, even if it changes with the loads.

How it works, in short: it first sorts out the drawing (stage 1 and 2 checks), then solves a water balance on the junctions using each coil's load divided by its dT as a first guess of its flow (stage 3). That says which way the pipes with no coil in them (free pipes) must run. Then the proven v1 calculation runs (stage 4). In rare cases where a free pipe carries almost nothing, the real coil flows can point it the other way from the first guess. The engine then redoes the direction step with the real flows (at most twice) and continues.

This is `docs/PLAN.md` sections 14.4 and 15. The UI is not touched (that is the UI tasks), so you will not see this in the browser yet; you see it through the API.

## How to run it on the Mac

Use the pinned toolchain that is already installed:

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_f1e619e1
export CARGO_HOME=/Users/jwiens/hermes-workspace/.rt/cargo
export RUSTUP_HOME=/Users/jwiens/hermes-workspace/.rt/rustup
export PATH=/Users/jwiens/hermes-workspace/.rt/cargo/bin:$PATH
cargo test --workspace
```

Expected: 292 tests pass, 0 fail (269 at the first developer head; 281 at the reviewed head 1c0055d with the tester files; 287 after the round-1 fix; 292 after the round-2 fix). Then start the engine and try a drawing:

```
cargo build -p fluid-api
FLUID_ADDR=127.0.0.1:18080 ./target/debug/fluid-api &
```

## Manual checks

1. **AC5 drawn backwards.**
   `curl -s -X POST -H 'content-type: application/json' --data @schema/examples/v2/valid/ac5-backwards.json http://127.0.0.1:18080/api/v1/calculate | jq '{status, b1: .results.B1.mass_flow_lb_hr}'`
   Expect `"ok"` and about 8153.8 (the boiler flow; the oracle is 8151.1, within 0.5 %). Pipe directions: `... | jq '[.results[]|select(.kind=="pipe")|.direction]|unique'` gives `["b_to_a"]`.
2. **Same drawing the normal way round.** Repeat with `ac5-parallel-coils.json`. Expect the same numbers and `["a_to_b"]`.
3. **Open end.** `schema/examples/v2/engine-invalid/open-end.json`. Expect one error `pipe_open_end` on P2, field `b`.
4. **Two outputs joined.** `two-out-ports.json`. Expect `direction_conflict` on P1 and P2.
5. **Junction that only receives.** `junction-only-receives.json`. Expect `node_no_outlet` on J1 and `node_no_inlet` on J2.
6. **Dead-end junction.** `junction-dead-end.json`. Expect `junction_dead_end` on J2.
7. **No source.** `no-source.json`. Expect `no_source` on both coils and both pipes.
8. **Parallel boilers.** `parallel-sources-header.json`. Expect `flow_undetermined` on P1, P2, P5, P6.
9. **Stop the engine.** `pkill -f target/debug/fluid-api`.

For the interesting new cases (cross-connection both ways, the near-balanced re-orientation, boiler flow forced backwards) run:

```
cargo test -p fluid-engine --test direction -- --nocapture
```

## Files worth reading, in order

1. `docs/PLAN.md` section 15: what the engine promises.
2. `engine/src/orient.rs`: the new module. Stage 1 (document checks), stage 2 (sources, streams, direction conflicts, one-way junctions), stage 3 (`Topology::orient`, the water balance).
3. `engine/src/lib.rs`: `calculate_traced`, the loop that orients, validates and solves, and re-orients when needed. This replaces the P2-T2 interim bridge.
4. `engine/src/solve.rs`: a small hook only: when the iteration needs a pipe to run backwards, it hands back the coil flows instead of just failing, and it can start from given flows.
5. `engine/tests/orient.rs`: one test per issue code, with ids, fields and related ids.
6. `engine/tests/direction.rs`: invariance harness, AC5/AC6, cross-connections, near-balanced case, 200 coils.
7. `docs/SCHEMA.md` (the "Status of the engine" paragraph only; the open-end suppression sentence is the architect's wording).

## What behaves differently (v1 drawings through the new engine)

- A pipe drawn against the flow used to be `reverse_flow`. It now solves (`b_to_a`). `reverse_flow` now means only: the balance would need water to run backwards **through a boiler or chiller**.
- A component pipe with `from` on an `in` port used to be `invalid_port`. Either end may be either port now.
- A two-pipe junction whose pipes both flow in (or both out) used to be `node_no_outlet` / `node_no_inlet`. It is now `direction_conflict` on the pipes between the two components, because a two-pipe junction is just a bend. `node_no_*` is for junctions with three or more pipes.
- The calculation stops at the first stage that finds an error. Before, an invalid parameter and a `no_source` could be reported together; now you get the parameter error first and the `no_source` after you fix it.
- `port_unconnected` and `junction_dead_end` are not reported for objects connected, through pipes, to a pipe with an open end (usually the other side of that open end). Unrelated parts of the drawing are still checked, so a stray unpiped coil elsewhere is still reported. A pipe with both ends open touches nothing, so the ports it left free are reported as well. An end that names an existing object but a wrong port still counts as connected to that object.
- Warnings are listed in component-id order, so they do not move when you reorder components. Stage-1 document errors are listed in the order the checks find them. Numbers, directions and errors do not depend on the order of components, nodes or pipes in the file, nor on which end of a pipe is called `a` (the reported `direction` is relative to the drawn ends). Stage 4 now sees the document sorted by id, so this is exact (bit-identical), not just within 1e-12.
- Stage-4 sign failures: a `reverse_flow` on a free pipe (no coil, no source) is never returned; the engine re-orients instead (and gives `not_converged` if that runs out of its two tries). `reverse_flow` on a pipe of a boiler or chiller stream is still returned, with the source ids in `related_ids`.

## Known limits, not tested

- If the real flows never settle on one direction for a very small free-pipe flow, the engine gives `not_converged` after two re-orientations. The near-balanced test shows the normal case (one re-orientation, converges). A system that really oscillates is not tested.
- After a re-orientation the iteration continues from the coil flows that triggered it (not from the first-guess temperatures). The converged answer does not depend on the start, but the exact iteration path does.
- The final head needs green `ci` and `portability (windows)`. `portability (macos)` is ignored by your decision.
- No UI change, so nothing to look at in the browser yet.
