# fluid

A web-based hydronic system design tool: draw a boiler or chiller system with
coils on a snapping grid, press **Calculate**, and a Rust calculation engine
returns mass flow (lb/hr), GPM and temperatures for every component and pipe.
Water only, US units, runs entirely on your machine.

- [docs/OWNER_GUIDE.md](docs/OWNER_GUIDE.md): the full guide (install, drawing
  the AC5 example with the Pipe tool, reading results and errors, selection,
  shortcuts, undo, copy and paste, segment dragging, themes and colours, files
  and v1 drawings, troubleshooting, limitations, SPEC traceability tables).
  Start here.
- [SPEC.md](SPEC.md): the product spec.
- [docs/PLAN.md](docs/PLAN.md): architecture and implementation plan.
- [docs/SCHEMA.md](docs/SCHEMA.md): the JSON contract between the UI and the engine.

## Quickstart

Prerequisites: Git, Rust via [rustup](https://rustup.rs) (the toolchain pinned
in `rust-toolchain.toml` installs automatically on the first `cargo` run), and
Node 24 LTS with npm. Rust also needs a C linker:

- **macOS:** Xcode Command Line Tools: run `xcode-select --install` once.
- **Windows:** Visual Studio C++ Build Tools (MSVC): install "Build Tools for
  Visual Studio" and tick **Desktop development with C++**. Use PowerShell.
- **Linux:** a C compiler, e.g. `sudo apt install build-essential`.

Commands below are shell-neutral (one per line, no `&&`) unless a macOS/Linux
(bash/zsh) and a Windows (PowerShell) variant are shown.

**Windows PowerShell:** type `npm.cmd` wherever this README says `npm`
(`npm.cmd ci`, `npm.cmd run dev`, `npm.cmd test`, and so on). Bare `npm` runs
`npm.ps1`, which the default execution policy blocks. You do not need to change
the policy.

```
git clone https://github.com/jwiens-agent/fluid.git
cd fluid
cd ui
npm ci
cd ..
```

Then start the two halves, each in its own terminal, both opened in the
`fluid/` folder:

```
# terminal 1: engine API on http://127.0.0.1:8080
cargo run -p fluid-api
```

```
# terminal 2: UI on http://localhost:5173 (proxies /api to the engine)
cd ui
npm run dev
```

Check the connection. Plain `curl` is `Invoke-WebRequest` in Windows
PowerShell 5.1, so use `curl.exe` there:

```bash
# macOS / Linux (bash, zsh)
curl http://localhost:5173/api/v1/health
```

```powershell
# Windows (PowerShell)
curl.exe http://localhost:5173/api/v1/health
```

Expected: `{"status":"ok","engine_version":"0.1.0","schema_version":4}`. Then open
<http://localhost:5173>. The first `cargo run` compiles the
dependencies and takes a few minutes. The first calculation to try is the
boiler with three parallel coils: draw it with the Pipe tool (section 4 of the
owner guide), or in the app click **Open file…** and choose
`schema/examples/v2/valid/ac5-parallel-coils.json`, then press **Calculate**.

**Different engine port** (default 8080): set `FLUID_ADDR` for the engine and
`FLUID_API_URL` for the UI.

```bash
# macOS / Linux (bash, zsh)
FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api
# in the second terminal:
cd ui
FLUID_API_URL=http://127.0.0.1:9000 npm run dev
```

```powershell
# Windows (PowerShell)
$env:FLUID_ADDR="127.0.0.1:9000"; cargo run -p fluid-api
# in the second terminal:
cd ui
$env:FLUID_API_URL="http://127.0.0.1:9000"; npm.cmd run dev
```

In Windows `cmd`, put `set FLUID_ADDR=127.0.0.1:9000` on its own line first.

Your drawing is saved automatically in the browser (`localStorage`, key
`fluid.drawing.v3`). **New drawing** in the toolbar clears it. **Save to file**
downloads `fluid-drawing.json` (always file version 3) and **Open file…** loads
one back. A drawing from an earlier release is converted when the app starts:
`fluid.drawing.v3` is read first, then `fluid.drawing.v2`, then `fluid.drawing.v1`,
and only `fluid.drawing.v3` is ever written (on your first edit). The older
entries are never changed, so an older build still opens its own drawing. Files
of version 1, 2 and 3 can be opened; files are always saved as version 3, and an
older build cannot open a version 3 file.

## Editing values in the Inspector

Typed fields (names, supply temperature, load, design dT) save only when you
press **Enter** or leave the field (click the canvas, another field, a tab,
the toolbar or **Calculate**). Until then the text is a draft: the drawing and
the undo history do not change. **Esc** inside a field puts the stored value
back. An out-of-range value is not saved; its message stays and **Calculate**
stays greyed out until it is fixed. Dropdowns and checkboxes still apply at
once.

## Changing component Type (V2.1.1-T10)

Select a placed component to use **Type** in the Inspector. Water offers
Boiler, Chiller and Coil; Airside offers Room and Coil. This is separate from
**Coil type**, which chooses Air side or Direct load within a coil.
Changing Type assigns a new id with the new type's prefix and resets its
parameters to the new type's defaults, while keeping name, colour, position
and connector layout. Pipes and ducts stay where they are: matching endpoints
connect by geometry and the rest open. A new coil waits in the other view's
**Coils (n)** tab; a coil changed to another type disappears from the other
view, opening its old connections there. Select several placed components of
one type to change them together in one undo step (including Air side coils).
Mixed selections and unplaced coils do not offer Type. Undo restores the
previous document exactly. Before using undo/redo shortcuts, move focus out
of the native dropdown and onto the canvas; editor shortcuts do nothing
while a select has focus.

See [the T10 owner guide](docs/tasks/t_2667bcd8/OWNER_GUIDE.md) for a walkthrough
and [the tester handoff](docs/tasks/t_2667bcd8/TEST_HANDOFF.md) for checks and
Chromium evidence.

## Rooms and Air side coils in the Inspector

Select a **room** (Airside view) to set its Mode, Sensible load, Room setpoint
and **Airflow mode**: Calculated (the room sets its own flow), User airflow (you
type the Airflow, which starts empty) or Transfer (the room takes the flow of
its duct stream). Select a **coil** in either view to choose its **Coil type**:
Direct load or Air side. A new coil is Air side (cooling set: 55 F leaving air,
24000 BTU/hr nominal), whichever palette places it; the Airside palette has a
**Coil** button. The Airside view shows Air side coils only: a Direct load coil
is not drawn there. Air side shows the leaving air temperature, the
nominal condition, the configuration and, under Advanced, r_nominal, n_w, n_a
and the Maximum water flow (empty means 2 × the nominal water flow). Changing a
coil to Direct load keeps its ducts but opens their ends on that coil. All of
these fields follow the Enter-or-leave rule above. Two or more rooms edit
together; so do two or more Direct load coils.

**Unplaced coils (V2.1.1-T8).** A new coil is placed only in the view you put
it in. In the other view it waits in the side panel's **Coils (n)** tab: the
Water tab lists every coil without a Water position, the Airside tab every Air
side coil without an Airside position. Drag a row onto the canvas to place it
(Escape, or a drop outside the canvas, cancels); click a row to see and edit its
fields; press Delete to remove the coil everywhere. An unplaced coil is still
calculated, so until it is connected Calculate reports the missing pipes or
ducts. Changing a coil to Air side puts it in the Airside tab.

**One component base (V2.1.1-T5).** Boiler, chiller, coil and room are built on
one registry, `ui/src/model/kinds.ts`. The node, the connector markers, the
Connectors group, selection, placement, the palette, the Inspector and the
multi-edit view read it, and a source test (`kinds.source.test.ts`) fails if a
type literal creeps back into that shared code. A **room** now has the same
**Connectors** group as a boiler (Switch in/out, the arrangement, the sides),
with the same pictures, defaults and undo. A coil keeps one layout per view:
the Water layout moves its water connectors, the Airside layout its air
connectors, and the two are independent. Changing a layout still cuts the end
section of a pipe or duct on a connector that moved (V2.1.1-T9 changes that
rule for every type at once).

## Tests and lint (same as CI)

From the repo root:

```
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: 361 Rust tests pass.

```
cd ui
npm run lint
npm run typecheck
npm test
npm run build
cd ..
```

Expected: 2555 UI tests pass (127 files). The last line returns to the repo root.
On Windows PowerShell type `npm.cmd` instead of `npm`.

The `portability` workflow (`.github/workflows/portability.yml`) runs on every
code PR on real macOS and Windows runners. On both it runs `cargo test`,
`npm ci`, `npm test` and `npm run build` (`npm.cmd` in Windows PowerShell 5.1),
then starts the engine on a changed port (9000) and the UI against it and checks
the health endpoint. `cargo fmt`, `cargo clippy`, `npm run lint` and
`npm run typecheck` run only in the Linux `ci` job.

## Status

v1 is complete (tasks T1 to T13 in [docs/PLAN.md](docs/PLAN.md) section 11).
Phase 2 (pipe tool, selection, undo, copy and paste, segment dragging, themes
and colours, files, engine-computed flow direction; tasks P2-T1 to P2-T17 in
`docs/PLAN.md` section 20) is complete. Known limits are in section 12 of the
owner guide; the P2-1 to P2-12 traceability table is section 14.

Third-party licence notices (the Modelica Buildings Library and Modelica Standard Library equations ported into the engine): [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Engine layout (V2.1-T5, V2.1-T6, V2.1-T15)

The engine solves one medium-neutral network, `engine/src/net.rs`, with the
working fluid (`Medium::Water` or `Medium::Air`) carried on
the validated `Graph`. `validate`, `orient`, `flow`, `thermal` and `solve` work
on that network; water property formulas live only in `medium.rs`, `water.rs`
and `air.rs`. Behaviour for version 1 and 2 documents is unchanged and guarded
by the golden files in `engine/tests/golden/`.

Since V2.1-T6 a version 3 drawing with rooms, ducts, duct junctions or Air side
coils goes through `engine/src/system.rs`: the structure checks of the water
and the air network, then the air solve (each room is a load that fixes its
air flow from its setpoint; each Air side coil is a source at its leaving-air
setpoint). Since V2.1-T7 the water solve is coupled to it: each Air side coil
is a load on the water network whose flow is the one that gives the heat its air
needs (the dry-coil model of `engine/src/drycoil.rs`), found at the water
temperature entering it, so the whole drawing solves in one call. A coil that
cannot reach its setpoint at its maximum water flow is
`coil_capacity_exceeded`, and one whose entering water is on the wrong side of
the setpoint is `coil_water_temp_unusable`. The air reference cases are
`schema/examples/v3/valid/rc-r1.json`, `rc-r2.json` and `rc-n.json`, tested in
`engine/tests/airside_network.rs`; the coupled ones (RC-S, RC-K, RC-K-max) are
tested in `engine/tests/coupled.rs`.

Since V2.1-T15 a room has an **airflow mode** (`parameters.airflow_mode`:
`calculated` (the default), `user` with `airflow_cfm`, or `transfer`) and rooms
may sit in series on one duct stream (transfer air). The first Calculated or
User airflow room of a stream sets its flow; later ones must match it within
0.5 CFM (`flow_conflict` otherwise), and a Transfer room takes the stream's
flow. Any room that misses its setpoint by more than 0.5 F (in practice a User
airflow room, a Transfer room or a Calculated follower) gets the
`room_setpoint_missed` warning. A stream whose flow no component fixes (a
boiler, chiller, coil air outlet or Transfer room on it) must carry its flow in
the drawn sense; if the real flows need it to run backwards, the one
`reverse_flow` error says which components and which junction balance force it
(judged on the real flows, never on a first guess). The rules are in
`docs/SCHEMA.md` 8.3.1 and `docs/PLAN.md` sections 67 and 67.10, and the
reference cases RC-V1 … RC-V18 are tested in `engine/tests/series_rooms.rs`.
The app UI does not show the modes yet (V2.1-T11).

Since V2.1.1-T2 the engine works with a signed load on rooms and Direct load
coils (positive adds heat to the air or water, negative takes it out). v1, v2
and v3 requests keep their heating/cooling mode in the file; it is turned into
a sign when the file is read, and their results are unchanged.
