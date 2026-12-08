# V2.1-T3 Owner guide: dry coil port and attribution

**This card needs your approval before merge**, because it adds third-party licence text and a port of
BSD-licensed code. Nothing in the app changes yet: no screen, no API, no drawing format. It adds a pure
calculation module that later cards (T6, T7) will call.

## What changed and why

- `engine/src/drycoil.rs`: a Rust port of the steady-state equations of the Modelica Buildings
  `DryCoilEffectivenessNTU` air-to-water coil (effectiveness–NTU method). Given a coil's rating (capacity, water
  flow, air flow, entering temperatures, configuration), it works out the coil's conductance (UA), then for any water
  and air flow gives the heat transferred, and, for a required load, the water flow that delivers it (by bisection).
- A coil also has a **maximum water flow**: your decision from the plan review. It defaults to 2 × the nominal water
  flow and can be set per coil. If the load cannot be reached at that flow, the result is "capacity exceeded".
- `THIRD_PARTY_NOTICES.md`: the Buildings Library licence (v14.0.0) and the Modelica Standard Library licence (4.1.0).
- The code carries attribution comments, and `README.md` links the notice.
- Every reference number in the tests comes from the independent hand-calculation script in `docs/reference/`.
  The engine agrees with it to 1e-6 (most values to 1e-9).

## What you need to check (approval items)

1. **The notice file, `THIRD_PARTY_NOTICES.md`.**
   - Open it. It names "Modelica Buildings Library", version v14.0.0, and the URL https://github.com/lbl-srg/modelica-buildings.
   - The licence block starts with "License / Modelica Buildings Library. Copyright (c) 1998-2026 …" and has the NOTICE
     paragraph (U.S. Government rights), the three conditions, the disclaimer, the "Enhancements" paragraph and the closing
     note. Compare it with https://github.com/lbl-srg/modelica-buildings/blob/v14.0.0/Buildings/legal.html.
     Only the HTML tags are gone and the three conditions are numbered 1 to 3.
   - The second block is the Modelica Standard Library 4.1.0 BSD 3-clause licence. The only MSL item used is one constant
     (the gas constant of air), in `air.rs`.
   - It states that fluid contains a Rust port of the equations and **no Modelica source file**.
   - The file list includes `Utilities/Psychrometrics/Functions/density_pTX.mo` (added in fix round 1).
   - Confirm that the list of files is acceptable and that you are happy to ship the notice with the app.
2. **The attribution comments.**
   - `engine/src/drycoil.rs` starts with a module comment naming the library, version, copyright holders, licence and
     `THIRD_PARTY_NOTICES.md`. Each ported function has a `Port of Buildings.… (<file>), Buildings v14.0.0.` line.
     `grep -n "Port of" engine/src/drycoil.rs` lists them. (`air.rs` already has the same style from T2.)
3. **The README line.** The last line of `README.md` links `THIRD_PARTY_NOTICES.md`. (The README has no licence section yet,
   so it sits at the end, after Status.)

**One deliberate difference from Modelica (for your information).** For the "CMin unmixed, CMax mixed" cross-flow regime at
0.01 < Z <= 0.03, the nominal NTU uses the exact inverse instead of Buildings' smoothed guard, so the coil reproduces its
rated capacity exactly (SPEC V2.1-5). Buildings itself would be off by up to about 0.03 % there, or fail. PLAN 57.4/57.6 will be
reworded in the next plan amendment.

If you want the wording changed (for example a different place in the README), say so on the PR.

## How to run it on the Mac

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_37539e86
cargo test -p fluid-engine --lib drycoil
cargo test -p fluid-engine --test drycoil
cargo test --workspace
```

Expected: 7 passed; 21 passed; the whole suite 361 passed, 0 failed. There is nothing to see in the app.

## Manual checks

| Step | Expected |
|---|---|
| Open `THIRD_PARTY_NOTICES.md` | Both licence blocks present, as above |
| `grep -n "Port of" engine/src/drycoil.rs` | 13 lines, one per ported item |
| `tail -3 README.md` | The line linking `THIRD_PARTY_NOTICES.md` |
| `cargo test -p fluid-engine --test drycoil rc_k` | passes: coil C cannot reach 120 F at 2 × flow (max 116.14 F), and reaches 110 F at 1.485 × nominal |
| `cargo test -p fluid-engine --test drycoil max_water` | passes: 1.45 × nominal gives "capacity exceeded"; 1.5 × solves; below nominal is refused; absent equals 2 × nominal exactly |

## Files worth reading, in order

1. `THIRD_PARTY_NOTICES.md`: the licence text (your approval).
2. `engine/src/drycoil.rs`, top 70 lines: the attribution header, the units note (SI inside, US units at the edge) and the
   list of deliberate differences from Modelica.
3. `engine/src/drycoil.rs`, `RatedCoil::new`, `operate`, `water_flow_for`: the public behaviour.
4. `engine/tests/drycoil.rs`: the acceptance tests with the reference values.
5. `README.md` (last line).

## Things to know

- **`Nominal` has an extra field `heating: bool`** that the plan's API sketch (57.7) omitted. Without it the engine cannot
  tell "wrong side for the mode" (a required error) and cannot check the water temperature. T7 will fill it from the coil's mode.
- The returned load Q is always a positive magnitude. The mode gives its direction.
- The README's expected Rust test count was stale (298) and is now 361 (it includes the golden tests merged from main).
- `ConstantTemperaturePhaseChange` is not offered, as in the plan.
- Water cp is passed in by the caller, so this module does not depend on the water or air modules. The tests use the cp values from the reference output.

## Known limits, not tested

- No Modelica-generated reference (the plan expects up to about 0.4 % difference from Modelica's constant water cp when one is added).
- The regime-3 (cross flow unmixed) inverse uses bisection, where Modelica uses its own nonlinear solver. Both solve the same equation, and the test round-trips to 1e-9.
- Not wired to the solver or the UI yet (T6, T7).
- CI results on the pushed head are the tester's to confirm; macOS portability is ignored by your decision.
