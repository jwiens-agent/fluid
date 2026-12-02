# fluid v1: owner guide

fluid lets you draw a boiler or chiller system on a grid and see the water
flow and temperatures worked out for you. You draw in the browser. A separate
calculation program (the "engine", written in Rust) does the math. Everything
runs on your own machine.

This guide takes you from a fresh clone to a calculated drawing of the
reference example (SPEC acceptance criterion 5, "AC5"): one boiler at 180 F
feeding three heating coils in parallel.

Contents: 1 Prerequisites, 2 Install, 3 Start the engine and the UI,
4 Draw the AC5 example, 5 Read the results, 6 Read the errors, 7 Where data is
stored and how to reset, 8 Run the tests, 9 Troubleshooting, 10 v1
limitations, 11 SPEC traceability table.

---

## 1. Prerequisites

| Need | Version | Check with |
|---|---|---|
| Git | any recent | `git --version` |
| Rust, installed with [rustup](https://rustup.rs) | the exact version is pinned in `rust-toolchain.toml` (1.100.1); rustup downloads it by itself the first time you run `cargo` inside the repo | `cargo --version` |
| Node.js and npm | Node 24 LTS (`ui/.nvmrc` says `24`) | `node --version` |
| A web browser | any current Chrome, Edge, Firefox or Safari | |

Rust also needs a C linker. **macOS:** install the Xcode Command Line Tools
once with `xcode-select --install`. **Windows:** install "Build Tools for
Visual Studio" and tick **Desktop development with C++** (MSVC), and use
PowerShell. **Linux:** `sudo apt install build-essential` or the equivalent.
Works on macOS, Linux and Windows; where a Windows command differs, the
PowerShell variant is shown. Memory is not a concern: the first
`cargo build` stays well under 4 GB. The first Rust build takes a few
minutes because it downloads and compiles the dependencies. Later runs are
quick.

## 2. Install

**Windows PowerShell:** type `npm.cmd` wherever this guide says `npm`
(`npm.cmd ci`, `npm.cmd run dev`, `npm.cmd test`, and so on). Bare `npm` runs
`npm.ps1`, which the default execution policy blocks. You do not need to change
the policy.

Run these once, in a terminal:

```
git clone https://github.com/jwiens-agent/fluid.git
cd fluid
cd ui
npm ci
cd ..
```

You are back in the repo root (`fluid/`). The Rust dependencies are fetched
automatically by the first `cargo run` in the next step. Use `npm ci`, not
`npm install`: it installs exactly the versions in `ui/package-lock.json`.

## 3. Start the engine and the UI

You need two terminals, both opened in the `fluid/` folder.

**Terminal 1: the engine** (calculation server on http://127.0.0.1:8080):

```
cargo run -p fluid-api
```

Wait for the line `fluid-api listening on 127.0.0.1:8080`. Leave it running.

**Terminal 2: the UI** (the drawing app on http://localhost:5173):

```
cd ui
npm run dev
```

Wait for `Local: http://localhost:5173/`. Leave it running. (If port 5173 is
taken, Vite says so and uses the next free port; use the address it prints
wherever this guide says 5173.)

Check that the two are connected. In a third terminal:

```bash
curl http://localhost:5173/api/v1/health
```

On Windows PowerShell use `curl.exe` (plain `curl` is a different command
there):

```powershell
curl.exe http://localhost:5173/api/v1/health
```

Expected: `{"status":"ok","engine_version":"0.1.0","schema_version":1}`. That
request went to the UI server, which passed it on to the engine, so it proves
the whole chain works.

Open **http://localhost:5173** in your browser. You see a toolbar on top
(title, **Calculate** button, **New drawing** button), a palette on the left
(**Boiler**, **Chiller**, **Coil**, **Junction**), the grid canvas in the
middle, and a side panel on the right with three tabs: **Inspector**,
**JSON**, **Issues**.

To stop, press Ctrl-C in each terminal.

## 4. Draw the AC5 example step by step

The system: a boiler with supply water at 180 F, three heating coils side by
side, a supply junction before the coils and a return junction after them.

```
              ┌── C1 (60,000 BTU/hr, dT 20) ──┐
 Boiler ─ S ──┼── C2 (40,000 BTU/hr, dT 15) ──┼── R ─ (back to the boiler)
              └── C3 (25,000 BTU/hr, dT 10) ──┘
```

### 4.1 Place the objects

1. Click **Boiler** in the palette once. A boiler appears in the middle of
   the canvas. Its id is `B1`.
2. Click **Coil** three times. The coils get the ids `C1`, `C2`, `C3` in the
   order you create them. Each new object is shifted one grid cell from the
   previous one so they do not sit exactly on top of each other.
3. Click **Junction** twice (`J1`, `J2`). A junction is a small circle where
   pipes join or split.
4. Drag the objects apart by their boxes so there is room (everything snaps
   to a 20 px grid). A layout that works well: the boiler on the left,
   `J1` (the supply junction) to its right, the three coils stacked in a
   column further right, and `J2` (the return junction) below the boiler
   row, to the right of the coils.

### 4.2 Set the inputs

Click an object. The **Inspector** tab shows its inputs.

| Object | Field | Value |
|---|---|---|
| Boiler `B1` | Supply temperature | 180 (already the default) |
| Coil `C1` | Load (BTU/hr) | 60000 |
| Coil `C1` | Design dT (F) | 20 |
| Coil `C2` | Load (BTU/hr) | 40000 |
| Coil `C2` | Design dT (F) | 15 |
| Coil `C3` | Load (BTU/hr) | 25000 |
| Coil `C3` | Design dT (F) | 10 |

Leave every coil's mode on **heating**. A bad value (empty, text, zero or
negative load or dT, a supply temperature outside 32 to 250 F) shows a red
message under the field and is not saved. Calculate stays greyed out until
every field is valid.

### 4.3 Draw the pipes

Drag from a dot to a dot. On a component, the dot on its **right** edge is
`out` and the dot on its **left** edge is `in`. A junction has one dot in
the centre that works as both its inlet and its outlet. Flow runs from the
dot you start at to the dot you end at. Draw all eight pipes:

1. Boiler `out` to `J1`
2. `J1` to `C1` `in`
3. `J1` to `C2` `in`
4. `J1` to `C3` `in`
5. `C1` `out` to `J2`
6. `C2` `out` to `J2`
7. `C3` `out` to `J2`
8. `J2` to Boiler `in`

Pipes are drawn with square corners and an arrow at the end. If you try an
illegal connection (`in` to `in`, `out` to `out`, an object to itself, a
second pipe on a component dot) nothing is drawn. Each component dot takes
exactly one pipe; use a junction wherever you need a branch. To delete
something, click it and press Delete or Backspace.

Open the **JSON** tab at any time to see exactly what will be sent to the
engine. It is read-only and updates as you draw.

### 4.4 Calculate

Click **Calculate**. The status next to the button changes to
`Calculated`. See section 5 for what you should see.

### Shortcut: load the finished drawing instead of drawing it

If you only want to see the result, open the browser's developer tools
console on http://localhost:5173 and run (replace `PASTE` with the full
text of `schema/examples/valid/ac5-parallel-coils.json`, which you can print
with `cat schema/examples/valid/ac5-parallel-coils.json`):

```js
localStorage.setItem('fluid.drawing.v1', String.raw`PASTE`)
```

Reload the page (the drawing loads as if you had saved it), then click
**Calculate**. The shortcut file uses the ids `B1`, `C1`, `C2`, `C3` and so
on, the same naming as above.

## 5. Read the results

After a successful calculation, every component and junction shows a small
block of numbers under its box, and every pipe has a one-line label.

| Where | What it shows |
|---|---|
| Boiler or chiller | mass flow (lb/hr), GPM at the supply temperature, return temperature → supply temperature |
| Coil | mass flow (lb/hr), GPM at the coil inlet temperature, inlet → outlet temperature |
| **Junction** | **mass flow (lb/hr) and mixed temperature only. Junctions show no GPM.** |
| Pipe | mass flow (lb/hr), GPM at the pipe temperature, temperature |

Click a component: the Inspector's **Results** section also lists its load
(for a boiler, the heat it adds; for a chiller, the heat it removes).

Display rounding: lb/hr and BTU/hr whole numbers with commas, GPM two
decimals, temperatures one decimal. The engine itself returns full-precision
numbers. The UI does no calculation, only rounding.

What you should see for the AC5 example (independent reference values
computed with IAPWS-95 water properties, from `docs/PLAN.md` section 5). The
engine agrees to within 0.1%, so the last digit can differ; the requirement
(SPEC AC5) is 0.5%.

| Object | Mass flow (lb/hr) | GPM | Temperatures (F) |
|---|---|---|---|
| C1 | 2,995 | 6.16 | 180.0 → 160.0 |
| C2 | 2,662 | 5.48 | 180.0 → 165.0 |
| C3 | 2,495 | 5.13 | 180.0 → 170.0 |
| Boiler | 8,151 | 16.77 | return 164.7 → supply 180.0; load 125,000 BTU/hr |

A real run of the engine shows the boiler at about 8,154 lb/hr and 16.78 GPM,
C1 at 2,996 lb/hr and 6.17 GPM, C2 at 2,662 and 5.48, C3 at 2,495 and 5.13.
That is 0.00% to 0.04% from the reference. The supply pipes are labelled
`180.0 F` and the return pipe `164.7 F`. Flow at a junction is the sum of the
streams through it; where streams converge the mixed temperature comes from
an enthalpy balance, not a plain average.

Two behaviours to know:

- **Any edit clears the results.** Changing a value, moving, adding or
  deleting an object, renaming or drawing a pipe removes every number at once,
  so you never see stale values. Selecting an object does not clear them.
  Press **Calculate** again.
- GPM is flow at the temperature of that point, from the water density at
  that temperature. fluid never uses the rule of thumb `GPM = Q / (500 × dT)`
  (which is about 2.6% off for C1).

## 6. Read the errors

If the drawing cannot be calculated, the status says, for example,
`1 error — see the Issues tab`. **No numbers are shown next to errors**; the
engine returns either results or errors, never a mix.

- Objects at fault get a **red outline**. Hover over one to read the message.
- The same message appears in the Inspector (select the object, look at its
  **Issues** section) and in the **Issues** tab, which lists everything. Click
  a line there to select that object on the canvas. Lines without an object
  (system-level problems such as an empty drawing) come first and are not
  clickable.
- An **amber outline** is a warning. Numbers are still shown.

Common messages and what to do:

| Code | What it means | Fix |
|---|---|---|
| `empty_system` | nothing on the canvas | add components |
| `port_unconnected` | a component dot has no pipe | connect it or delete the component |
| `port_multiple_pipes` | a component dot has two pipes | use a junction to branch |
| `node_no_inlet` / `node_no_outlet` | a junction has nothing coming in, or going out | connect the missing pipe |
| `no_source` | nothing here is fed by a boiler or chiller | connect a source upstream, or draw the loop through a source |
| `flow_undetermined` | no coil fixes the split of the flow (two sources in parallel on a common header, a bypass or decoupler with no coil) | give each source branch its own coil, or remove the bypass |
| `flow_conflict` | two series coils need different flows (more than 0.5% apart), or the coil flows cannot balance at a junction | make the series coils' load/dT agree, or put them in parallel |
| `reverse_flow` / `zero_flow` | a pipe is drawn against the flow, or carries nothing | redraw the pipe in the flow direction, or remove the dead branch |
| `temperature_out_of_range` | a computed temperature leaves 32 to 250 F (for example a heating coil at 40 F supply with dT 20) | change the supply temperature or dT |
| `invalid_parameter` | a bad number in the engine | the Inspector normally prevents this |
| `mode_conflict` (warning) | a heating coil with no boiler upstream, or a cooling coil with no chiller upstream | check the mode |
| `source_load_reversed` (warning) | a boiler removing heat or a chiller adding heat (for example two sources in series) | check the layout |
| `series_dt_adjusted` (warning) | a downstream series coil runs at a different dT than entered, because the flow is set by the upstream coil | informational |

The full list with every field is in [docs/SCHEMA.md](SCHEMA.md).

If the engine is not running, a red banner next to the button reads
``Engine not reachable — start it with `cargo run -p fluid-api` ``. Start the
engine (section 3) and press **Calculate** again. The banner goes away.

## 7. Where data is stored and how to reset

fluid has no server-side storage, no account and no cloud. The **only** thing
saved is your current drawing, in your browser's `localStorage`, under the key
`fluid.drawing.v1`:

- It is saved automatically half a second after every change and loaded when
  the page opens, so a drawing survives a page reload.
- It is the same JSON you see in the **JSON** tab.
- It belongs to one browser profile and one address. `http://localhost:5173`
  and `http://localhost:4173` (the preview server in section 9) are
  different places and do not share drawings.
- Calculation results are not saved. Press **Calculate** after a reload.
- If the saved data is damaged or from a different schema version, the app
  starts empty and shows a notice with a **Dismiss** button. The stored value
  is left untouched until you make your first edit.

To reset:

- Click **New drawing** in the toolbar and confirm. This clears the canvas and
  replaces the saved drawing with an empty one.
- Or in the developer tools console: `localStorage.removeItem('fluid.drawing.v1')`,
  then reload.

To keep a copy of a drawing, use the **Copy** button in the **JSON** tab and
save the text yourself. Loading a drawing from a file is not a v1 feature
(JSON is one-way: canvas to JSON).

Build output goes to `target/` (Rust) and `ui/node_modules/`, `ui/dist/`
(UI). All three are git-ignored and safe to delete.

## 8. Run the tests

These are the same checks CI runs. From the repo root:

```
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: no formatting or lint output, then **196 passed, 0 failed** across
all test files.

```
cd ui
npm run lint
npm run typecheck
npm test
npm run build
cd ..
```

Expected: no lint or type errors, **296 passed (21 test files)**, and a
finished build.

(Test counts are for the v1 release; they grow if tests are added.)

## 9. Troubleshooting

| Problem | What to do |
|---|---|
| `failed to bind 127.0.0.1:8080: Address already in use` when starting the engine | Something is already on port 8080 (often an earlier engine). Stop it, or pick another port: `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api`. Then start the UI with the matching address: `cd ui`, then `FLUID_API_URL=http://127.0.0.1:9000 npm run dev`. **Windows PowerShell:** `$env:FLUID_ADDR="127.0.0.1:9000"; cargo run -p fluid-api`, then in `ui`: `$env:FLUID_API_URL="http://127.0.0.1:9000"; npm.cmd run dev` (cmd: `set FLUID_ADDR=127.0.0.1:9000` on its own line first). |
| UI says port 5173 is in use | Vite then uses the next free port and prints it (for example 5174). Open the address it prints. Drawings are saved per address (section 7). |
| Banner: "Engine not reachable" | The engine is not running or is on a different port. Start `cargo run -p fluid-api` in the repo root. Check with `curl http://127.0.0.1:8080/api/v1/health` (Windows PowerShell: `curl.exe`). If you changed the engine port, restart the UI with `FLUID_API_URL` (above). |
| Banner: "The engine sent an unexpected reply" | Another program is answering on the engine port. Stop it, or move the engine with `FLUID_ADDR`. |
| `npm ci` complains about the Node version, or the UI will not build | Use Node 24 LTS (`node --version`). **macOS/Linux with nvm:** `cd ui`, then `nvm install`, then `nvm use` (one per line; it reads `ui/.nvmrc`). **Windows:** install Node 24 LTS from nodejs.org, or with nvm-windows run `nvm install 24`, then `nvm use 24` (nvm-windows does not read `.nvmrc`). |
| `linker 'cc' not found` or `xcrun: error` (macOS) | Run `xcode-select --install`, then retry. |
| `linker 'link.exe' not found` (Windows) | Install Visual Studio C++ Build Tools with **Desktop development with C++**, then open a new PowerShell. |
| `npm.ps1 cannot be loaded because running scripts is disabled on this system` (Windows PowerShell) | Use `npm.cmd` instead of `npm` (`npm.cmd ci`, `npm.cmd run dev`). Do not change the execution policy. |
| `&&` is not a valid statement separator (Windows PowerShell 5.1) | Run the commands one per line, as shown above. |
| `cargo` downloads a toolchain on first run, or says the toolchain is missing | Expected: `rust-toolchain.toml` pins Rust 1.100.1 and rustup installs it. You need internet access once. If `cargo` is not found at all, install rustup from https://rustup.rs and open a new terminal. |
| First `cargo run` seems stuck | It is compiling the dependencies. Allow a few minutes the first time. |
| The page is blank or errors in the console with `504 (Outdated Optimize Dep)` | A known quirk of the Vite dev server on a fresh browser profile. Reload once. If it persists, build and use the preview server instead (it has the same `/api` proxy): `cd ui`, then `npm run build`, then `npm run preview -- --port 4173` (one per line; `npm.cmd` in Windows PowerShell), and open http://localhost:4173. If you changed the engine port, set `FLUID_API_URL` for the preview exactly as for `npm run dev`. |
| My drawing disappeared | Drawings live in the browser (section 7). A different browser, profile, private window or address (5173 vs 4173) shows a different, probably empty, drawing. |
| Calculate is greyed out | A field in the Inspector is invalid. Select each object and fix the red message. |
| Numbers vanished | You edited the drawing after calculating. Press **Calculate** again. |

## 10. v1 limitations

### What the engine supports (docs/PLAN.md section 4.6)

| Arrangement | v1 behaviour |
|---|---|
| One source, supply/return headers, N parallel coils (the SPEC acceptance case) | Solved |
| Series coils with consistent flows (within 0.5%) | Solved, the upstream coil sets the flow |
| Series coils with inconsistent flows | `flow_conflict` |
| Two independent loops on one canvas (for example a boiler loop and a chiller loop) | Solved independently |
| Two sources in series in one loop, including boiler + chiller | Solved. The second source resets the temperature. Warnings flag reversed loads and mode conflicts. |
| Injection or recirculation loop where every stream's flow is fixed by coils | Solved |
| Two sources in parallel, each branch with its own coil in series | Solved (each branch flow is fixed by its coil) |
| Two sources in parallel on a common header (no coil in the source branches) | `flow_undetermined` (v1 sources have no flow input) |
| Bypass or decoupler pipe with no coil | `flow_undetermined` |
| Closed loop with no source | `no_source` |

### Other limits to know

- **Junctions show mass flow and mixed temperature only**, no GPM. (Pipes,
  boilers, chillers and coils show GPM.)
- Water only, at a fixed 50 psia reference pressure. Valid from 32 to 250 F;
  temperatures outside that are errors, not extrapolations. Property error is
  below 0.1% (docs/PLAN.md section 3).
- US customary units only (BTU/hr, F, GPM, lb/hr).
- A component dot takes exactly one pipe. Branch with junctions.
- Pipes are square-cornered lines between dots. You cannot place your own
  bend points; use junctions to bend or branch (docs/PLAN.md Q1; bend points
  are suggested for v1.1).
- Coil mode (heating/cooling) is set by you and only checked, with a
  `mode_conflict` warning. A boiler and a chiller in one loop is allowed when
  the layout is well-posed.
- One drawing at a time, kept in browser localStorage. No file save, no
  export, no loading JSON back into the canvas (the JSON view is read-only).
- The engine only listens on your own machine (`127.0.0.1`). It is not
  exposed to the network, and there is no hosted version.
- Pipe result labels are one line of text and can overlap on very short
  pipes. Spread the drawing out.
- When validation fails the engine reports validation errors first; for
  example an unconnected port hides flow errors until you fix it.

### Out of scope for v1 (SPEC)

Pipe sizing, pressure drop, pumps, valves, controls, glycol, SI units, other
component types, editing the JSON to change the canvas, user accounts, cloud
storage, hosting, export to PDF or CAD.

### Design note for v1.1: seed-based first-pass checks

*(From the architect's review note on PR #13, "Design note for the owner".)*
The engine starts each calculation with a first guess of every coil's inlet
temperature, taken from the nearest source (docs/PLAN.md section 4.4), before
the real inlet temperatures are known. Some range checks and the series-flow
check run on that first guess. As a result, a **mixed-mode or borderline
series loop can be rejected even though it might converge to a valid answer.**
Example: a 240 F boiler, then a heating coil with a 40 F dT, then a cooling
coil with a 20 F dT. The cooling coil is seeded at 240 F, which gives a 260 F
outlet and a `temperature_out_of_range` error. Series conflicts can likewise
be judged on seeded flows. These arrangements already draw `mode_conflict`
warnings. The implementation follows the plan exactly; the idea for **v1.1**
is a clamped seed, plus judging series conflicts only after convergence.
Ordinary parallel systems, like AC5, are not affected.

## 11. SPEC traceability table

Every acceptance criterion in [SPEC.md](../SPEC.md) maps to automated tests
(run in section 8) and, where it concerns what you see in a browser, to a
manual step in this guide.

| SPEC | Criterion (short) | Automated tests | Manual step |
|---|---|---|---|
| AC1 | Place chiller, boiler, coil on a snapping grid; move, delete, connect with pipes | `ui/src/canvas/canvas.test.tsx`, `ui/src/canvas/canvas.tester.test.tsx`, `ui/src/model/connections.test.ts`, `ui/src/model/ids.test.ts`, `ui/src/store.test.ts`, `ui/src/store.tester.test.ts` | Section 4.1 and 4.3: place, drag (snaps to the 20 px grid), draw pipes, try illegal connections, delete with Delete |
| AC2 | Inputs editable and validated (numeric, positive where required) | `ui/src/inspector/validation.test.ts`, `ui/src/inspector/Inspector.test.tsx`, `ui/src/inspector/tester.integration.test.tsx` | Section 4.2: type `0` into a coil's Design dT and see the red message and the greyed-out Calculate |
| AC3 | UI shows the JSON system description | `ui/src/json/JsonView.test.tsx`, `ui/src/model/serialize.test.ts`, `ui/src/model/schema.test.ts`, `ui/src/model/schema.tester.test.ts`, `engine/tests/contract.rs` | Section 4.3: open the **JSON** tab while drawing |
| AC4 | Calculate sends to the engine and shows mass flow, GPM, temperatures on components and pipes | `api/tests/http.rs`, `ui/src/api/client.test.ts`, `ui/src/results/results.test.tsx`, `ui/src/results/format.test.ts` | Sections 3, 4.4 and 5: Calculate on the AC5 drawing |
| AC5 | Boiler 180 F with three parallel coils matches an independent calculation within 0.5% | `engine/tests/acceptance.rs` (prints the actual deviation) | Section 4 and the table in section 5 |
| AC6 | Mixing at a converging junction matches a hand energy balance | `engine/tests/mixing.rs` | none (engine test only) |
| AC7 | Invalid systems give readable errors on the offending objects | `engine/tests/validation.rs`, `engine/tests/flow.rs`, `engine/tests/topology.rs`, `ui/src/results/results.test.tsx` | Section 6: leave a coil port unconnected, Calculate, hover the red coil, open the **Issues** tab and click the line |
| AC8 | Drawing saves to and loads from localStorage and survives a reload | `ui/src/storage/persistence.test.tsx`, `ui/src/storage/persistence.fixtures.tester.test.tsx` | Section 7: draw, wait one second, reload the page, the drawing is still there |
| AC9 | Engine unit tests (properties, mixing, conservation, topology-agnostic, errors); UI serialization tests; CI runs both; owner guide explains how to run | properties `engine/tests/water.rs`; mixing and conservation `engine/tests/mixing.rs`, `engine/tests/topology.rs`, `engine/tests/acceptance.rs`; topology-agnostic `engine/tests/topology.rs`, `engine/tests/flow.rs`; errors `engine/tests/validation.rs`, `engine/tests/topology.rs`; serialization `ui/src/model/serialize.test.ts`; CI `.github/workflows/ci.yml` | This guide, followed on a fresh clone, reaches a calculated AC5 drawing |

The `*tester*` files were added by the independent test reviews of each
task; they are part of the suites above.
