# fluid (Phase 3): owner guide

fluid lets you draw a boiler or chiller system on a grid and see the water
flow and temperatures worked out for you. You draw in the browser. A separate
calculation program (the "engine", written in Rust) does the math. Everything
runs on your own machine.

This guide takes you from a fresh clone to a calculated, saved drawing of the
reference example (SPEC acceptance criterion 5, "AC5"): one boiler at 180 F
feeding three heating coils in parallel, drawn with the **Pipe** tool.

Contents: 1 Prerequisites, 2 Install, 3 Start the engine and the UI,
4 Draw the AC5 example, 5 Read the results, 6 Read the errors, 7 Edit the
drawing (selection, shortcuts, undo, copy and paste, segment dragging),
8 Themes and colours, 9 Files, saved data and v1 drawings, 10 Run the tests,
11 Troubleshooting, 12 Limitations, 13 SPEC traceability (v1 criteria AC1 to
AC9), 14 Phase 2 traceability (P2-1 to P2-12), 15 Phase 3 (segments in the
selection, connector layouts, multi-edit, limitations), 16 Phase 3
traceability (P3-1 to P3-8).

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

Expected: `{"status":"ok","engine_version":"0.1.0","schema_version":2}`. That
request went to the UI server, which passed it on to the engine, so it proves
the whole chain works.

Open **http://localhost:5173** in your browser. You see:

- a toolbar on top: the title, the **Calculate** button, **New drawing**,
  **Save to file**, **Open file…**, and a **System / Light / Dark** switch on
  the right;
- a palette on the left with five buttons: **Boiler**, **Chiller**, **Coil**,
  **Junction**, **Pipe**;
- the grid canvas in the middle (the window is filled with no page
  scrollbars, down to 1024×640);
- a side panel on the right with three tabs: **Inspector**, **JSON**,
  **Issues**.

To stop, press Ctrl-C in each terminal.

## 4. Draw the AC5 example step by step

The system: a boiler with supply water at 180 F, three heating coils side by
side, a supply junction before the coils and a return junction after them.

```
              ┌── C1 (60,000 BTU/hr, dT 20) ──┐
 Boiler ─ J1 ─┼── C2 (40,000 BTU/hr, dT 15) ──┼── J2 ─ (back to the boiler)
              └── C3 (25,000 BTU/hr, dT 10) ──┘
```

Nothing on the canvas shows grid coordinates, so this guide counts **grid
squares** (the cells of the background grid). At the starting zoom one square
is 20 px. Keep the starting zoom while you place objects (the mouse wheel
zooms, the middle mouse button drags the view). Everything you place or click
snaps to a grid crossing.

If you would rather not draw it, skip to section 4.5.

### 4.1 Place the objects

Choosing a palette button does not drop an object at once. A translucent
"ghost" follows the pointer on the grid, and **one click** places the real
object with its centre on that grid point. The new object is selected and
gets the next id of its kind. **Esc**, or choosing another palette button,
cancels with nothing placed.

Pick any empty spot for the boiler's centre and call it the **origin**. Then
place the others, counting squares from the origin (right is +x, down is +y):

| Click palette button | Centre (squares from the origin) | Id you get |
|---|---|---|
| **Boiler** | 0, 0 | `B1` |
| **Junction** | 8 right, 0 | `J1` (the supply junction) |
| **Coil** | 15 right, 4 up | `C1` |
| **Coil** | 15 right, 0 | `C2` |
| **Coil** | 15 right, 4 down | `C3` |
| **Junction** | 21 right, 0 | `J2` (the return junction) |

A boiler or coil is a box 4 squares wide and 2 high. Its **in** connector
(dot) is 2 squares left of its centre and its **out** connector is 2 squares
right. A junction is a small circle; its centre is the point where pipes
join. To undo a wrong placement press Ctrl/Cmd+Z, or select the object and
press Delete.

### 4.2 Set the inputs

Click an object (with no palette button or Pipe tool active). The
**Inspector** tab shows its inputs.

| Object | Field | Value |
|---|---|---|
| Boiler `B1` | Supply temperature | 180 (already the default) |
| Coil `C1` | Load (BTU/hr) | 60000 |
| Coil `C1` | Design dT (F) | 20 (already the default) |
| Coil `C2` | Load (BTU/hr) | 40000 |
| Coil `C2` | Design dT (F) | 15 |
| Coil `C3` | Load (BTU/hr) | 25000 |
| Coil `C3` | Design dT (F) | 10 |

A new coil starts at 10,000 BTU/hr, dT 20 F, heating. Leave every coil's mode
on **heating**. A bad value (empty, text, zero or negative load or dT, a
supply temperature outside 32 to 250 F) shows a red message under the field
and is not saved. Calculate stays greyed out until every field is valid.

### 4.3 Draw the pipes with the Pipe tool

Click **Pipe** in the palette. It stays highlighted until you turn it off.
How the tool works:

- **First click** starts a pipe on a connector, a junction, a point of an
  existing pipe, or empty grid. Nothing is stored yet.
- **Every further click** adds to the pipe. A click on empty grid adds a bend.
  A click on a connector, a junction or another pipe **ends** the pipe there.
- A dashed preview follows the pointer. When the pointer is not in line with
  the last point the preview is an L (horizontal first, unless the last piece
  was horizontal, then vertical first), and the L is what you get when you
  click. A ring shows what is under the pointer: blue is accepted, red is
  refused.
- Refused clicks show a short notice and keep what you have drawn. They are:
  a connector that already has a pipe, a component's body (not its
  connector), the point where the pipe already ends, doubling back along the
  previous piece, and ending on the object you started from.
- **Esc** ends a pipe in progress with an open end (if it has at least one
  piece). With nothing in progress, Esc turns the Pipe tool off.
- Flow direction does not depend on which way you draw: the engine works it
  out (section 5).

Draw all eight pipes. Coordinates are in squares from the origin, as in 4.1.
"Empty (x, y)" means click the grid crossing at that spot to add a bend. The
Pipe tool stays on between pipes. Click exactly on a connector's dot or a
junction's centre.

| # | Pipe | Clicks, in order |
|---|---|---|
| 1 | Boiler to `J1` | `B1` out connector, then `J1` |
| 2 | `J1` to `C1` | `J1`, empty (8, -4), `C1` in connector |
| 3 | `J1` to `C2` | `J1`, `C2` in connector |
| 4 | `J1` to `C3` | `J1`, empty (8, 4), `C3` in connector |
| 5 | `C1` to `J2` | `C1` out connector, `J2` |
| 6 | `C2` to `J2` | `C2` out connector, `J2` |
| 7 | `C3` to `J2` | `C3` out connector, `J2` |
| 8 | `J2` back to the boiler | `J2`, empty (24, 0), empty (24, 9), empty (-5, 9), empty (-5, 0), `B1` in connector |

The new pipes are numbered `P1` to `P8` in the order you draw them. When you
have drawn all eight, press **Esc** once to turn the Pipe tool off.

Notes:

- Each component connector takes exactly **one** pipe. Use a junction wherever
  you need a branch. If you click on the middle of an existing pipe, the tool
  creates a junction there and splits the pipe in two (both halves keep the
  pipe's colour), so you can also branch that way instead of placing a
  junction first.
- A pipe that crosses another without ending on it is **not** connected. The
  vertical one is drawn with a small break at the crossing so it never looks
  like a connection. A pipe that ends on another pipe makes a junction dot,
  with no break.
- A pipe may pass over a component (nothing prevents it). Use bends to keep it
  clear.
- Open the **JSON** tab at any time to see exactly what will be sent to the
  engine and saved. It is read-only, updates as you draw, and has a **Copy**
  button.

### 4.4 Calculate and save

Click **Calculate**. The status next to the button changes to `Calculated`.
Every pipe gets an arrow along the flow the engine worked out, with its result
label beside it. See section 5 for the numbers you should see.

Then click **Save to file**. Your browser downloads `fluid-drawing.json`
(see section 9). The drawing is also saved in the browser automatically.

### 4.5 Shortcut: open the finished drawing instead of drawing it

Click **Open file…** in the toolbar and choose
`schema/examples/v2/valid/ac5-parallel-coils.json` from your clone. The app
asks `Replace the current drawing with ac5-parallel-coils.json?`. Click OK.
The finished AC5 drawing appears, with the same ids (`B1`, `C1`, `C2`, `C3`,
`J1`, `J2`, `P1` to `P8`). Press **Calculate**. (This replaces the old
developer-console shortcut: you no longer need to touch `localStorage`.) The
shipped file routes a few pipes with different bends than the walk-through
above, which makes no difference to the numbers.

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
(for a boiler, the heat it adds; for a chiller, the heat it removes). Click a
pipe: the Inspector shows its **Ends** (for example `B1 out ↔ J1`, or `open`)
and, after Calculate, its **Flow direction**.

**Arrows.** After Calculate every pipe has an arrow pointing the way the
engine found the water flows (the result's `direction`). The arrow and the
label sit at the middle of the pipe's longest piece. If a crossing sits right
there they slide along the pipe to the nearest clear spot, so the crossing
stays visibly broken. Before Calculate, and after any edit, there are no
arrows.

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
  deleting an object, renaming or drawing a pipe, and also undo and redo,
  removes every number and arrow at once, so you never see stale values.
  Selecting an object does not clear them. Press **Calculate** again.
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
- **Open ends are shown before you calculate.** A pipe end that is not
  connected shows a red open circle. The **Issues** tab lists it in a
  **Drawing** group (click the row to select the pipe), and hovering the pipe
  at the circle shows `Open end: connect it or delete the pipe`. To connect
  it, start or finish another pipe on the open circle: that creates a junction
  there and attaches the open end to it. Open ends do not stop you drawing,
  but Calculate reports them as `pipe_open_end` errors.

Common messages and what to do:

| Code | What it means | Fix |
|---|---|---|
| `empty_system` | nothing on the canvas | add components |
| `pipe_open_end` | a pipe end is not connected to anything | connect the end (see above) or delete the pipe |
| `port_unconnected` | a component dot has no pipe | connect it or delete the component |
| `port_multiple_pipes` | a component dot has two pipes | use a junction to branch |
| `junction_dead_end` | a junction has fewer than two pipes | connect the missing pipe or delete the junction |
| `direction_conflict` | a pipe, or a chain of pipes through junctions, joins two `out` connectors or two `in` connectors (for example boiler `out` to coil `out`) | redraw it from an `out` connector to an `in` connector |
| `node_no_inlet` / `node_no_outlet` | a branching junction only receives flow, or only sends it, so it cannot balance | connect the missing pipe |
| `no_source` | nothing here is fed by a boiler or chiller | connect a source upstream, or draw the loop through a source |
| `flow_undetermined` | no coil fixes the split of the flow (two sources in parallel on a common header, a bypass or decoupler with no coil) | give each source branch its own coil, or remove the bypass |
| `flow_conflict` | two series coils need different flows (more than 0.5% apart), or the coil flows cannot balance at a junction | make the series coils' load/dT agree, or put them in parallel |
| `reverse_flow` / `zero_flow` | the flow balance needs water to run backwards through a boiler or chiller, or a pipe carries nothing | rearrange the loop, or remove the dead branch |
| `temperature_out_of_range` | a computed temperature leaves 32 to 250 F (for example a heating coil at 40 F supply with dT 20) | change the supply temperature or dT |
| `invalid_parameter` | a bad number in the engine | the Inspector normally prevents this |
| `schema_violation` / `unsupported_version` | the engine could not read the request | the app never sends these; they appear only when you call the engine yourself |
| `mode_conflict` (warning) | a heating coil with no boiler upstream, or a cooling coil with no chiller upstream | check the mode |
| `source_load_reversed` (warning) | a boiler removing heat or a chiller adding heat (for example two sources in series) | check the layout |
| `series_dt_adjusted` (warning) | a downstream series coil runs at a different dT than entered, because the flow is set by the upstream coil | informational |

`pipe_open_end`, `junction_dead_end` and `direction_conflict` are new in
Phase 2. Pipes no longer carry a direction of their own, so `reverse_flow`
now means the water would have to run backwards through a source, not that
"a pipe was drawn against the flow". The full list (26 codes) with every field
is in [SCHEMA.md](SCHEMA.md).

If the engine is not running, a red banner next to the button reads
``Engine not reachable — start it with `cargo run -p fluid-api` ``. Start the
engine (section 3) and press **Calculate** again. The banner goes away.

## 7. Edit the drawing

### 7.1 Selecting

| Do this | Result |
|---|---|
| Click an object (component, junction or pipe piece) | selects it; the Inspector shows it |
| Ctrl/Cmd+click another | adds it to the selection |
| Shift+click a selected one | removes it from the selection |
| Click empty canvas | clears the selection |
| Drag on empty canvas | a blue box; on release everything fully inside is selected (hold Ctrl/Cmd to add to the current selection) |

With several objects selected, the Inspector shows `N objects selected`, the
colour row (section 8) and **Delete**.

### 7.2 Moving and nudging

- **Drag** a selected component or junction: everything selected moves, the
  pipes attached follow, the JSON updates on release, and the whole drag is
  **one undo step**. Esc during a drag cancels it.
- **Arrow keys** move the selection exactly one grid square, in every
  direction, including junctions (the v1 bug where a junction moved two
  squares right/down and not at all left/up is fixed). The canvas must have
  focus (click it first). The page never scrolls.

### 7.3 Keyboard shortcuts

On macOS use Cmd where Ctrl is shown. Shortcuts do nothing while you type in a
text box.

| Key | Action |
|---|---|
| Ctrl/Cmd+Z | undo |
| Ctrl/Cmd+Y, or Ctrl/Cmd+Shift+Z | redo |
| Ctrl/Cmd+C, X, V | copy, cut, paste |
| Delete or Backspace (canvas focused) | delete the selection (deleting a component or junction also removes its pipes) |
| Arrow keys (canvas focused, something selected) | move the selection one square |
| Esc | in order: cancel a drag, else finish the pipe in progress or turn the Pipe tool off, else cancel a pending placement, else clear the selection |

### 7.4 Undo and redo

Every edit is one undo step: a placement, a pipe, a drag, a nudge, a delete, a
paste, a colour change, **New drawing** and **Open file…**. Typing in one
Inspector field counts as one step until you leave the field. Up to 200 steps
are kept, in memory only (a reload starts with empty history). Selecting,
zooming, panning and switching theme are not undo steps. Undo and redo also
clear any Calculate results.

### 7.5 Copy, cut and paste

Ctrl/Cmd+C copies the selected **components** (junctions and pipes are not
copied). Ctrl/Cmd+X cuts them (the cut components' pipes are removed, in one
undo step). Ctrl/Cmd+V pastes the copies centred on the pointer (or the middle
of the view if the pointer is not over the canvas), as one undo step. Each copy
gets the next free id and keeps its name, parameters and colour. Pasted objects
are not connected to anything and become the new selection.

### 7.6 Dragging a pipe segment

Click any straight piece of a pipe: the whole pipe gets a highlight and the
clicked piece a thicker one; the Inspector shows the pipe. **Drag that piece
sideways.** The neighbouring pieces stretch so every piece stays horizontal or
vertical. Ends that are attached to a connector or junction stay put, and a
small jog is added there. Open ends move with the piece. A piece that shrinks
to zero length disappears. Dragging never connects the pipe to anything it
passes over. One drag is one undo step. A drag that would leave the drawing
area (±1,000,000 squares) is refused with a notice. Esc, or undo, before you
release cancels it. A click without moving only selects.

## 8. Themes and colours

**Theme.** The **System / Light / Dark** switch in the toolbar sets the look.
**System** (the default) follows your operating system's appearance, live.
Light and Dark override it, and the choice is remembered in the browser
(`localStorage` key `fluid.theme`). In dark mode uncoloured pipes and junction
dots are white; in light mode they are near-black.

**Colours.** Select a component or a pipe and use the **Colour** row in the
Inspector: 8 swatches (red, orange, green, teal, blue, indigo, purple, pink)
plus **Default**, which returns to the theme's colour. A component's colour
applies to its outline and type label. With several objects selected, the
colour applies to every component and pipe in the selection, as one undo step.
Junctions have no colour. Colours are saved in the drawing and the file. Each
swatch is checked for readable contrast on both the light and the dark canvas.

## 9. Files, saved data and v1 drawings

### 9.1 What is stored where

fluid has no server-side storage, no account and no cloud. The drawing lives in
your browser and in files you choose to save:

- **Autosave.** The current drawing is saved automatically half a second after
  every change, and when you leave the page, in your browser's `localStorage`
  under the key `fluid.drawing.v2`. It is loaded when the page opens, so a
  drawing survives a reload. It is the same JSON you see in the **JSON** tab,
  so the saved drawing is exactly what you drew.
- It belongs to one browser profile and one address. `http://localhost:5173`
  and `http://localhost:4173` (the preview server in section 11) are
  different places and do not share drawings.
- Calculation results are not saved. Press **Calculate** after a reload.
- If the saved data is damaged, the app starts empty and shows a notice with a
  **Dismiss** button. The stored value is left untouched until you make your
  first edit.
- Your theme choice is stored separately (`fluid.theme`).

### 9.2 Save to file and Open file

- **Save to file** downloads `fluid-drawing.json`, the same JSON as the JSON
  tab, pretty-printed.
- **Open file…** reads a `.json` file. It checks the file first. If the file is
  acceptable it asks `Replace the current drawing with <file name>?`; OK loads
  it as **one undo step** (Ctrl/Cmd+Z brings your old drawing back), Cancel
  changes nothing. If the file is not acceptable (not JSON, wrong structure, a
  pipe whose route does not start at its connector, and so on) a readable
  message appears, there is no confirmation, and the drawing is unchanged.
  Dismiss clears the message.
- Save then open gives back exactly the same drawing.
- Open ends, an unconnected connector and two pipes on one connector are not
  refused by Open file. They load and show as errors, so you can fix them.

### 9.3 v1 drawings

- **At start.** If the browser has no v2 drawing but has an old v1 drawing
  (key `fluid.drawing.v1`, saved by `release/v1`), it is converted to the new
  grid format when the page opens, with no prompt. The old v1 entry is only
  read: it is never changed or deleted. Your edits are saved under
  `fluid.drawing.v2`. So the **`release/v1` branch still opens your old
  drawing**, exactly as it was.
- **From a file.** **Open file…** also accepts a v1 file (for example
  `schema/examples/valid/ac5-parallel-coils.json`) and converts it.
- **How it is converted.** Ids, names, parameters and component order are kept.
  Positions become whole grid squares (the old pixel position divided by 20 and
  rounded). Each v1 pipe becomes a pipe between the same two connectors, with
  v1 `from` as end `a` and `to` as end `b`, and a square-cornered route that
  bends halfway between the two ends (like the v1 pipe did). Nothing is
  coloured. The converted drawing calculates to the same numbers. The exact
  rules are in `docs/PLAN.md` section 14.5 and `docs/SCHEMA.md` ("version 1").
- If the v2 key exists but is corrupted, the app starts empty and does **not**
  fall back to v1 (the v2 key wins, even when broken).
- The engine itself still accepts v1 requests.

### 9.4 Reset

- Click **New drawing** in the toolbar and confirm. This clears the canvas and
  replaces the saved drawing with an empty one. It is one undo step.
- To also stop a v1 drawing from being converted again, use **New drawing**
  rather than deleting storage keys: if you remove `fluid.drawing.v2` and reload
  while `fluid.drawing.v1` still exists, the app converts the v1 drawing again.

Build output goes to `target/` (Rust) and `ui/node_modules/`, `ui/dist/`
(UI). All three are git-ignored and safe to delete.

## 10. Run the tests

These are the same checks CI runs. From the repo root:

```
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: no formatting or lint output, then **306 passed, 0 failed** across
all test files.

```
cd ui
npm run lint
npm run typecheck
npm test
npm run build
cd ..
```

Expected: no lint or type errors, **1501 passed (72 test files)**, and a
finished build. (On Windows PowerShell type `npm.cmd` instead of `npm`.)

(Test counts are for Phase 3 on main; they grow if tests are added.)

The `portability` workflow (`.github/workflows/portability.yml`) repeats the
build and tests on real macOS and Windows runners for every code pull request.
Pull requests that change only Markdown skip CI by design.

## 11. Troubleshooting

| Problem | What to do |
|---|---|
| `failed to bind 127.0.0.1:8080: Address already in use` when starting the engine | Something is already on port 8080 (often an earlier engine). Stop it, or pick another port: `FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api`. Then start the UI with the matching address: `cd ui`, then `FLUID_API_URL=http://127.0.0.1:9000 npm run dev`. **Windows PowerShell:** `$env:FLUID_ADDR="127.0.0.1:9000"; cargo run -p fluid-api`, then in `ui`: `$env:FLUID_API_URL="http://127.0.0.1:9000"; npm.cmd run dev` (cmd: `set FLUID_ADDR=127.0.0.1:9000` on its own line first). |
| UI says port 5173 is in use | Vite then uses the next free port and prints it (for example 5174). Open the address it prints. Drawings are saved per address (section 9). |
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
| My drawing disappeared | Drawings live in the browser (section 9). A different browser, profile, private window or address (5173 vs 4173) shows a different, probably empty, drawing. Use **Save to file** to keep a copy. |
| Calculate is greyed out | A field in the Inspector is invalid. Select each object and fix the red message. |
| Numbers vanished | You edited the drawing after calculating. Press **Calculate** again. |
| Arrow keys, Delete or Backspace do nothing | They act only while the canvas has focus: click the canvas (or an object) first. They are ignored while you are typing in a text box. |
| A click with the Pipe tool shows a notice and draws nothing | The click was refused (section 4.3 lists the reasons). Click a connector, a junction, a pipe or empty grid. |

## 12. Limitations

### What the engine supports (docs/PLAN.md section 4.6)

| Arrangement | Behaviour |
|---|---|
| One source, supply/return headers, N parallel coils (the SPEC acceptance case) | Solved |
| Series coils with consistent flows (within 0.5%) | Solved, the upstream coil sets the flow |
| Series coils with inconsistent flows | `flow_conflict` |
| Two independent loops on one canvas (for example a boiler loop and a chiller loop) | Solved independently |
| Two sources in series in one loop, including boiler + chiller | Solved. The second source resets the temperature. Warnings flag reversed loads and mode conflicts. |
| Injection or recirculation loop where every stream's flow is fixed by coils | Solved |
| Two sources in parallel, each branch with its own coil in series | Solved (each branch flow is fixed by its coil) |
| Two sources in parallel on a common header (no coil in the source branches) | `flow_undetermined` (sources have no flow input) |
| Bypass or decoupler pipe with no coil | `flow_undetermined` |
| Closed loop with no source | `no_source` |
| A cross pipe between two branches whose coils' load/dT balance exactly (for example 40000 BTU/hr at dT 20 against 80000 at dT 40) | `zero_flow` on the cross pipe. A real design does not balance that exactly, so the engine treats it as an input mistake rather than solving for a tiny flow. Change a load or a dT. |

### Drawing limits (Phase 2)

- **No obstacle avoidance.** Pipes follow exactly the points you click. A pipe
  can pass over a component or run along another pipe; nothing re-routes it.
  Add bends to keep it clear.
- **Deleting a junction removes the pipes attached to it** (as v1 did). It is
  one undo step, so Ctrl/Cmd+Z brings them back. They are not left with open
  ends (PLAN Q-P2-2).
- **Collinear overlaps and bends touching another pipe are allowed and not
  flagged** (PLAN Q-P2-3). The Pipe tool cannot create them by clicking (a
  click on a pipe always ends there); an L-corner or a segment drag can. Only a
  proper crossing (one horizontal and one vertical piece cutting each other)
  is drawn with a break; an overlap or a bend that merely touches another pipe
  gets no break and no junction.
- **Colours** are the 8 swatches plus Default; there is no free colour
  picker (PLAN Q-P2-4). Junctions cannot be coloured.
- **A neighbouring pipe's result label can sit over another pipe's crossing
  gap** (accepted known issue from the P2-T14 review). The break itself is
  always drawn; only the label can cover part of it. Result labels are one line
  of text, and labels of neighbouring pipes can also overlap on dense drawings
  or very short pipes. Spread the drawing out.
- If no clear spot exists on any piece of a pipe, the arrow stays at the
  midpoint of its longest piece, even over a crossing.
- Open file and New drawing are undoable; the load at start-up is not.
- History is kept in memory only: a reload clears undo and redo.

### Other limits to know

- **Junctions show mass flow and mixed temperature only**, no GPM. (Pipes,
  boilers, chillers and coils show GPM.)
- Water only, at a fixed 50 psia reference pressure. Valid from 32 to 250 F;
  temperatures outside that are errors, not extrapolations. Property error is
  below 0.1% (docs/PLAN.md section 3).
- US customary units only (BTU/hr, F, GPM, lb/hr).
- A component dot takes exactly one pipe. Branch with junctions or by landing
  a pipe on a pipe.
- Coil mode (heating/cooling) is set by you and only checked, with a
  `mode_conflict` warning. A boiler and a chiller in one loop is allowed when
  the layout is well-posed.
- One drawing at a time in the browser. Save to file and Open file give you
  copies; the JSON tab is read-only (you cannot edit the JSON to change the
  canvas).
- By default the engine listens only on your own machine (`127.0.0.1`). It is
  not exposed to the network, and there is no hosted version. If you change the
  port with `FLUID_ADDR`, keep the `127.0.0.1:` part.
- Real-browser behaviour (pointer, zoom, panning, downloads) is checked by the
  testers by hand; the automated UI tests run in jsdom (no real browser).
- When validation fails the engine reports validation errors first; for
  example an unconnected port hides flow errors until you fix it.

### Out of scope (SPEC)

Pipe sizing, pressure drop, pumps, valves, controls, glycol, SI units, other
component types, editing the JSON to change the canvas, user accounts, cloud
storage, hosting, export to PDF or CAD.

### Design note for a later version: seed-based first-pass checks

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
warnings. The implementation follows the plan exactly; the idea for a later
version is a clamped seed, plus judging series conflicts only after
convergence. Ordinary parallel systems, like AC5, are not affected.

## 13. SPEC traceability: v1 criteria AC1 to AC9

Every acceptance criterion in [SPEC.md](../SPEC.md) maps to automated tests
(run in section 10) and, where it concerns what you see in a browser, to a
manual step in this guide. These were written for v1 and still hold; the
Phase 2 changes are in section 14.

| SPEC | Criterion (short) | Automated tests | Manual step |
|---|---|---|---|
| AC1 | Place chiller, boiler, coil on a snapping grid; move, delete, connect with pipes | `ui/src/canvas/canvas.test.tsx`, `ui/src/canvas/place/place.test.tsx`, `ui/src/canvas/select/select.test.tsx`, `ui/src/canvas/pipe/pipe.test.tsx`, `ui/src/model/ids.test.ts`, `ui/src/store.test.ts` | Sections 4.1 and 4.3: place, draw pipes, try refused clicks, move and delete (section 7) |
| AC2 | Inputs editable and validated (numeric, positive where required) | `ui/src/inspector/validation.test.ts`, `ui/src/inspector/Inspector.test.tsx`, `ui/src/inspector/tester.integration.test.tsx` | Section 4.2: type `0` into a coil's Design dT and see the red message and the greyed-out Calculate |
| AC3 | UI shows the JSON system description | `ui/src/json/JsonView.test.tsx`, `ui/src/model/schema.test.ts`, `ui/src/model/schema.v2.test.ts`, `engine/tests/contract.rs` | Section 4.3: open the **JSON** tab while drawing |
| AC4 | Calculate sends to the engine and shows mass flow, GPM, temperatures on components and pipes | `api/tests/http.rs`, `ui/src/api/client.test.ts`, `ui/src/results/results.test.tsx`, `ui/src/results/format.test.ts` | Sections 3, 4.4 and 5: Calculate on the AC5 drawing |
| AC5 | Boiler 180 F with three parallel coils matches an independent calculation within 0.5% | `engine/tests/acceptance.rs` (prints the actual deviation) | Section 4 and the table in section 5 |
| AC6 | Mixing at a converging junction matches a hand energy balance | `engine/tests/mixing.rs` | none (engine test only) |
| AC7 | Invalid systems give readable errors on the offending objects | `engine/tests/validation.rs`, `engine/tests/flow.rs`, `engine/tests/topology.rs`, `ui/src/results/results.test.tsx` | Section 6: leave a coil connector without a pipe, Calculate, hover the red coil, open the **Issues** tab and click the line |
| AC8 | Drawing saves to and loads from localStorage and survives a reload | `ui/src/storage/persistence.test.tsx`, `ui/src/storage/persistence.fixtures.tester.test.tsx` | Section 9.1: draw, wait one second, reload the page, the drawing is still there |
| AC9 | Engine unit tests (properties, mixing, conservation, topology-agnostic, errors); UI serialization tests; CI runs both; owner guide explains how to run | properties `engine/tests/water.rs`; mixing and conservation `engine/tests/mixing.rs`, `engine/tests/topology.rs`, `engine/tests/acceptance.rs`; topology-agnostic `engine/tests/topology.rs`, `engine/tests/flow.rs`; errors `engine/tests/validation.rs`, `engine/tests/topology.rs`; serialization `ui/src/model/checkDrawing.test.ts`; CI `.github/workflows/ci.yml` | This guide, followed on a fresh clone, reaches a calculated AC5 drawing |

The `*tester*` files were added by the independent test reviews of each
task; they are part of the suites above.

## 14. Phase 2 traceability: P2-1 to P2-12

Each Phase 2 criterion (the P2 criteria in [SPEC.md](../SPEC.md); the plan is
`docs/PLAN.md` sections 20 and 21) maps to automated tests, and to a manual
step you can do in a browser. Paths are under the repo root. "Task" is the
Phase 2 task in `docs/PLAN.md`.

| SPEC | Criterion | Automated tests | Task | Manual step in a browser |
|---|---|---|---|---|
| P2-1 | Layout fills the window, no page scrollbars, usable at 1024×640 | `ui/src/App.test.tsx`, `ui/src/side-panel.accessibility.test.tsx`, `ui/src/theme/theme.test.ts` (shell, tabs and theme; live resize and no-scroll are checked in a real browser: `docs/tasks/t_56664d23/TEST_REPORT.md`) | P2-T4 | Section 3: resize the window; the toolbar stays one slim row and nothing scrolls |
| P2-2 | Copy, cut and paste | `ui/src/model/clipboard.test.ts`, `ui/src/canvas/keyboard.test.tsx`, `ui/src/canvas/keyboard.tester.test.tsx`, `ui/src/store.test.ts` | P2-T6, P2-T10 | Section 7.5: select a coil, Ctrl/Cmd+C, move the pointer, Ctrl/Cmd+V |
| P2-3 | Undo and redo | `ui/src/model/history.test.ts`, `ui/src/store.test.ts`, `ui/src/canvas/keyboard.test.tsx`, `ui/src/inspector/colours.test.tsx`, `ui/src/inspector/inspector.tester.test.tsx` | P2-T6, P2-T9, P2-T15 | Section 7.4: place, drag, colour, then Ctrl/Cmd+Z and Ctrl/Cmd+Y |
| P2-4 | Selection (click, add, remove, box) | `ui/src/model/selection.test.ts`, `ui/src/canvas/select/select.test.tsx` | P2-T6, P2-T10 | Section 7.1 |
| P2-5 | Nudging with the arrow keys, junctions included | `ui/src/model/routing.test.ts`, `ui/src/model/routing.property.test.ts`, `ui/src/canvas/keyboard.test.tsx`, `ui/src/canvas/keyboard.tester.test.tsx` | P2-T7, P2-T10 | Section 7.2: select a junction, press each arrow once; it moves exactly one square |
| P2-6 | Pipe tool draws AC5 | `ui/src/model/pipeTool.test.ts`, `ui/src/model/pipeTool.tester.test.ts`, `ui/src/canvas/pipe/pipe.test.tsx`, `ui/src/canvas/pipe/pipe.tester.test.tsx` | P2-T8, P2-T12 | Sections 4.3 and 4.4: draw, calculate, save AC5 |
| P2-7 | A crossing is not a junction | `ui/src/model/geometry.test.ts`, `ui/src/model/pipeTool.test.ts`, `ui/src/canvas/pipeRendering.test.tsx`, `ui/src/canvas/pipeRendering.tester.test.tsx` | P2-T5, P2-T8, P2-T14 | Section 4.3 notes: cross one pipe over another (a break, no dot), then end one on another (a dot, no break) |
| P2-8 | Open ends and Esc | `ui/src/model/pipeTool.test.ts`, `ui/src/canvas/pipeRendering.test.tsx`, `ui/src/canvas/pipe/pipe.test.tsx`, `ui/src/results/results.test.tsx` | P2-T8, P2-T12, P2-T14 | Section 6: with the Pipe tool, click an empty grid point, click a different empty grid point, then press Esc; a red open circle and a **Drawing** row appear. Press Esc again; the Pipe tool turns off |
| P2-8a | Segment dragging | `ui/src/model/routing.test.ts`, `ui/src/canvas/select/segmentGestures.test.tsx`, `ui/src/canvas/select/segmentGestures.tester.test.tsx` | P2-T7, P2-T13 | Section 7.6 |
| P2-8b | Placement with a ghost under the pointer | `ui/src/canvas/place/place.test.tsx`, `ui/src/canvas/place/place.tester.test.tsx` | P2-T11 | Section 4.1: click **Boiler**, a ghost follows the pointer, click to place |
| P2-8c | Exact save and load | `ui/src/model/checkDrawing.test.ts`, `ui/src/store.test.ts`, `ui/src/storage/persistence.test.tsx`, `ui/src/storage/fileio.test.tsx`, `ui/src/storage/files.tester.test.tsx` | P2-T5, P2-T9, P2-T16 | Section 9.2: Save to file, New drawing, Open file with the saved file; the JSON tab text is identical |
| P2-9 | Engine works out the flow direction | `engine/tests/direction.rs`, `engine/tests/orient.rs`, `engine/tests/openend_port_tester.rs`, `api/tests/direction_live_binary_tester.rs`, `ui/src/canvas/pipeRendering.test.tsx` | P2-T2, P2-T3, P2-T14 | Open file… `schema/examples/v2/valid/ac5-backwards.json`, Calculate; every arrow points along the flow (flow direction is explained in section 5) |
| P2-10 | v1 drawings convert | `ui/src/model/migrate.test.ts`, `engine/tests/contract.rs`, `api/tests/v2_live_binary_tester.rs`, `ui/src/storage/persistence.v1.test.tsx` | P2-T2, P2-T5, P2-T16 | Section 9.3: open `schema/examples/valid/ac5-parallel-coils.json` (a v1 file) with Open file… |
| P2-11 | Themes and colours | `ui/src/theme/theme.test.ts`, `ui/src/theme/colors.test.ts`, `ui/src/inspector/colours.test.tsx` | P2-T4, P2-T15 | Section 8: flip System / Light / Dark, then colour a coil and a pipe |
| P2-12 | Tests, CI and this guide | all of the above; `.github/workflows/ci.yml`, `.github/workflows/portability.yml`, `tests/portability/check_docs_vs_workflow.sh` | all; PLAN section 18 | This guide, followed on a fresh clone (section 4 end to end) |

Notes: the criterion wording is shortened from SPEC.md (P2-1 to P2-12); the
table follows `docs/PLAN.md` section 21. Code pull
requests need both the `ci` and the `portability` checks green; a
Markdown-only pull request such as the one that added this guide skips CI by
design, and its check is the tester's walk-through.

## 15. Phase 3: segments in the selection, connector layouts, multi-edit

Phase 3 (SPEC.md, "Phase 3: connector layout and multi-object editing")
changes only the drawing screen. The engine and its calculation rules are
the same: the engine reads the new `connectors` field and ignores it, so a
drawing gives the same results in every layout. The steps below use files
that are already in the repo, so nothing needs drawing by hand. Start the
engine and the UI as in section 3 first, and open http://localhost:5173/.

### 15.1 Selecting, nudging and dragging segments with components

A pipe segment (one straight piece of a pipe) is now part of the selection
like a component or a junction.

- **Ctrl/Cmd+click** a segment adds it to the selection. **Shift+click**
  removes it (components and junctions work the same way).
- **Press any selected object and drag:** the **whole selection** moves
  (segments, components and junctions together) and stays selected. A
  click without moving selects only the object you clicked.
- **Arrow keys** (canvas focused) move selected segments one grid square,
  together with the selected components and junctions. A segment moves only
  sideways: a horizontal one moves up or down, a vertical one left or
  right. The part of a move along its length is ignored for that segment, so
  Right leaves a selected horizontal segment where it is.
- One whole drag, or one arrow press, is **one undo step**. Esc before you
  release cancels a drag. A move that would leave the drawing area, or make
  the drawing invalid, is refused as a whole with a notice.
- A **box selection** takes whole pipes, not segments. Pressing a segment of
  a box-selected pipe selects only that segment (Q-P3-4, section 15.6). To
  move a box selection, press one of its components or junctions.

Try it: click **Open file…** and choose `schema/examples/v2/valid/ac5-bent.json` and accept the prompt to replace
the drawing.

1. Click one **vertical** pipe segment. Expect a thick halo on that segment, a
   thin halo on its pipe, and the pipe in the Inspector.
2. Ctrl/Cmd+click a **vertical** segment of another pipe, then Ctrl/Cmd+click
   a coil. Expect all three highlighted and the Inspector saying `3 objects selected`.
3. Press any one of the three and drag it **left or right**. Expect all three to move
   (each segment only across its own direction), the highlights to stay,
   and every pipe to stay horizontal and vertical.
4. Press Ctrl/Cmd+Z once. Expect the drawing back exactly as it was.
5. Select the same three again as in steps 1 and 2 (undo drops segments whose
   pipe changed), then click one of them without moving. Expect only it
   selected.
6. Select two vertical segments and press the right arrow twice. Expect
   both to move one square per press. Undo twice returns them. Select one
   horizontal segment and press Right: nothing happens. Press Up: it moves.
7. Start a drag and press Esc before you release. Expect nothing to change
   and no new undo step.

### 15.2 The Connectors group and the 12 layouts

Every connector now shows a small **triangle**: on the `in` connector it
points **into** the box, on the `out` connector it points **out** of it. The
triangles show on the canvas and on the placement ghost, in both themes, in
the component's colour.

Select one boiler, chiller or coil: the Inspector has a **Connectors** group
with three controls.

1. **Switch in/out** (one checkbox) swaps which of the two connectors is `in`.
2. **Arrangement**: two pictures, **Opposite sides** and **Same side**.
3. **Sides**: pictures that depend on the arrangement. Opposite sides:
   **Horizontal** and **Vertical**. Same side: **Top, Right, Bottom, Left**.

The pictures show the real result, including the in/out triangles, and update
when you tick Switch. Junctions and pipes have no Connectors group.

The box stays 4 x 2 squares. Its centre is (x, y), and it spans x-2…x+2 and
y-1…y+1. "First" is the left or upper connector of a pair. Without Switch,
`in` is the first and `out` the second. With Switch it is the other way
round. The 6 layouts, each with or without Switch, make 12 spots, all
different grid points on the box edge:

| Layout (arrangement, sides) | First connector (offset from centre) | Second connector (offset from centre) |
|---|---|---|
| Opposite, Horizontal (the default, as in Phase 2) | left edge (-2, 0) | right edge (+2, 0) |
| Opposite, Vertical | top edge (0, -1) | bottom edge (0, +1) |
| Same side, Top | top edge (-1, -1) | top edge (+1, -1) |
| Same side, Bottom | bottom edge (-1, +1) | bottom edge (+1, +1) |
| Same side, Left | left edge, top corner (-2, -1) | left edge, bottom corner (-2, +1) |
| Same side, Right | right edge, top corner (+2, -1) | right edge, bottom corner (+2, +1) |

Try it:

1. Click **Open file…** and choose `schema/examples/v2/connectors/valid/all-layouts.json`.
   Expect all 12 layouts on the canvas, each with pipes attached.
2. Switch to the dark theme and back. Expect the triangles to stay visible.
3. Use the palette to place a boiler. Expect the ghost to show a triangle on
   each end, both pointing right, and the placed boiler to match.
4. Select that boiler. Expect Switch in/out unticked, Opposite sides and
   Horizontal selected.
5. Click **Same side**. Expect four side pictures with Left selected.
6. Click the other pictures one by one. Expect the connectors to move to
   the picture's side each time.

### 15.3 What happens to pipes on Switch and on a side change

- **Switch in/out** moves no connector. Every pipe stays attached at the same
  spot and now belongs to the other role (a pipe on the left connector stays
  on the left connector, which is now `out`). No notice, and it is one undo
  step. Selecting such a pipe shows the other port in its **Ends** row.
- **Changing the arrangement or the side** moves both connectors of that
  component (see Q-P3-1). For each connector that moved, the **end section**
  of the pipe attached to it is deleted. The rest of that pipe stays, with
  an open end where the section was (a red open circle, an error until you
  reconnect it). A pipe of one segment is removed whole. Pipes on other
  components are untouched. A notice says how many pipe sections were removed
  (for example `Connector layout changed: 1 pipe section removed.`). The
  layout change and the removals are **one undo step**.

Try it: place a boiler, and a coil at least six squares to the right and two
rows lower (not on the same row). With the Pipe tool click the boiler's `out`
connector, then the coil's `in` connector: the pipe is an L of two sections
(section 4.3). Press Esc to turn the Pipe tool off.

1. Select the boiler, click **Same side**. Expect the notice
   `Connector layout changed: 1 pipe section removed.`, the pipe's section
   from the boiler to the bend gone, and a red open end at the bend. (A pipe
   of one straight section is removed whole, with the same notice.)
2. Press Ctrl/Cmd+Z once. Expect the layout and the pipe back together.
3. Select the boiler again if needed, then tick **Switch in/out**. Expect the
   triangles to swap, the pipe to stay
   attached, and no notice.
4. Select the pipe. Expect its Ends row to name the other port of the boiler.

### 15.4 Editing several components at once, and "mixed"

Select **only components of one type** (for example three coils, with a box
selection or Ctrl/Cmd+click). The Inspector then shows that type's fields,
the Connectors group, colour and Delete. Name and id are not shown.

- A field shows its value when all of them agree, and an empty box with the
  hint **mixed** when they differ. In the Connectors group a shared choice
  shows as selected, and a mixed one shows no choice (Switch shows a
  half-ticked box).
- Typing a valid value commits it to **every** selected component as **one
  undo step**. Fields you did not edit keep each component's own value.
- An invalid value is refused exactly as for one component: a red message,
  nothing committed, and **Calculate** stays greyed out until it is fixed.
- If the selection mixes types, or includes a junction or a pipe, the
  Inspector shows only the count, colour and Delete, as in Phase 2.

Try it:

1. Place three coils. Give them different Load values and the same Design dT.
   Box-select all three. Expect `3 coils selected`, the dT shown, and Load
   empty with the hint `mixed`.
2. Type a new dT. Expect all three to change. Click an empty spot of the
   canvas (shortcuts need canvas focus, section 7.3; this also clears the
   selection), press Ctrl/Cmd+Z once, then box-select the three again. Expect
   all three back to the old dT.
3. Type `0` in Design dT. Expect a red message and Calculate greyed out.
   Type `25`: the message goes.
4. Click **Switch in/out** in the Connectors group. Expect all three coils to
   switch. Click an empty spot of the canvas, then press Ctrl/Cmd+Z once.
   Expect all three back in one step.
5. Place a boiler and join it to one coil with the Pipe tool, then press Esc.
   Click the boiler and Ctrl/Cmd+click a coil. Expect only `2 objects
   selected`, colour and Delete. Click a coil, then Ctrl/Cmd+click a second
   coil and the pipe: the same count-only view.

### 15.5 Saving, copying and the engine

The layout is saved with the drawing (browser storage and file), copied by
copy and paste, and ignored by the engine. `connectors` is left out of the
file for the default layout, so a drawing that uses only default layouts is
the same file as before. Drawings from Phase 2, and v1 drawings through the
conversion in section 9.3, open unchanged with the default layout.

Try it: open `all-layouts.json`, wait one second, reload the page (the same
drawing and layouts return), then **Save to file**, **New drawing** and
**Open file…** with the saved file (the JSON tab text is identical). Select
two components and use Ctrl/Cmd+C then Ctrl/Cmd+V: the copies keep their
layouts. To check the engine ignores layouts, open
`schema/examples/v2/connectors/valid/ac5-layouts.json` (the AC5 system with
non-default layouts) and press **Calculate**; the numbers equal the table in
section 5.

### 15.6 Phase 3 limitations

These are the Phase 3 decisions (PLAN section 31, "Q-P3") and known gaps.
The defaults stand until you say otherwise.

- **Q-P3-1: every side change moves both connectors.** No two layouts share a
  spot, so a change of arrangement or side always cuts both attached end
  sections (a switch never cuts). Sharing spots so a pipe survives some
  changes is not done.
- **Q-P3-2: a Phase 2 build cannot open a drawing that uses layouts.** Its
  schema rejects the `connectors` field. Drawings that use only default
  layouts are identical to Phase 2 and open in both. The `release/v1` build
  reads only v1 files and is not affected.
- **Q-P3-3: drawing from a top or bottom connector.** The Pipe tool's
  preview still goes horizontal first, so the first leg can run along the
  box edge until you click a bend. Leaving at right angles to the connector
  is a small follow-up if you want it.
- **Q-P3-4: a box-selected pipe is a whole object.** Pressing one of its
  segments selects only that segment. Box selection is unchanged and picks
  no segments.
- **Q-P3-5: which side an arrangement change picks.** To same side:
  Horizontal becomes Left and Vertical becomes Top. To opposite sides:
  Left/Right becomes Horizontal and Top/Bottom becomes Vertical. You then
  pick the side. Both steps are undoable.
- **Known owner follow-up: a pipe leaving a bottom connector runs through that
  component's result card.** The result card sits just below the box (6 px
  clear of the bottom triangles), and a pipe that leaves a bottom connector
  heads down across it. Move the component or bend the pipe.
- **Known owner follow-up: the left and right same-side connectors sit on
  the box corners.** The short sides have only three grid points, so the
  pair uses the two corners. A pipe may leave along the box edge, which is
  allowed and visible.
- Junctions have no connector options. Rotating or resizing the box, bends
  turned into junctions and handles on bends are out of scope.
- Real-browser behaviour was checked by hand by the testers, not by a
  browser suite in CI.

## 16. Phase 3 traceability: P3-1 to P3-8

Each Phase 3 criterion (SPEC.md, "Acceptance criteria (Phase 3)"; plan in
`docs/PLAN.md` sections 24 to 33) maps to automated tests and to the tester's
real-browser steps. Test paths are under the repo root; names in quotes are
the start of the test titles. Each per-task folder under `docs/tasks/` has
`TEST_HANDOFF.md` (the tester cases), `TEST_REPORT.md` (the results) and
`OWNER_GUIDE.md` (the manual steps). Task cards: T1 `t_d31a0e05`,
T2 `t_3e7bb595`, T3 `t_c59ecf82`, T4 `t_dbff8323`, T5 `t_a89e881c`,
T6 `t_c89ac259`, T7 `t_9987fe6e`, T8 `t_3bcc97d6`, T9 `t_99fc6d51`.

| SPEC | Criterion | Automated tests | Tester steps (guides) | Manual step here |
|---|---|---|---|---|
| P3-1 | Press and drag a mixed selection; click narrows | `ui/src/canvas/select/mixedSelection.test.tsx` ("dragging moves everything, keeps the selection, one undo step restores the drawing", "a click without movement on a selected object selects only that object"); `ui/src/model/routing.selected.test.ts` ("segments on two pipes together with a component and a junction"); `ui/src/store.segments.test.tsx` ("moves segments, a junction and a component together as one step") | T7 `docs/tasks/t_9987fe6e/` (`tester/browser-check.mjs`); T6 `docs/tasks/t_c89ac259/` (`tester/browser-check.mjs`; single segment and Ctrl cases) | 15.1 steps 1 to 5 |
| P3-2 | Arrow keys move segments across their length, one undo step | `ui/src/model/routing.selected.test.ts` ("Right/Left move a vertical segment by one in x, a horizontal one is unchanged"); `ui/src/model/selection.segments.test.ts`; `ui/src/store.segments.test.tsx` ("arrows nudge two segments of different pipes plus a junction: each by its across part, one undo step per press", "arrows act with only segments selected; a segment-only nudge along its length changes nothing") | T6 `docs/tasks/t_c89ac259/`; T7 `docs/tasks/t_9987fe6e/`; T3 `docs/tasks/t_c59ecf82/` (rule cases) | 15.1 steps 6 and 7 |
| P3-3 | Triangles on every connector, all layouts, both themes, preview | `ui/src/model/connectors.test.ts` ("all 12 spots of one centre are distinct, integer, on the box edge"); `ui/src/canvas/nodes/markers.test.tsx` ("every layout has exactly two markers, in/out, with the spec points", "shows the two default-layout markers for a component, none for a junction"); `ui/src/canvas/nodes/markers.tester.test.tsx` | T5 `docs/tasks/t_a89e881c/` (screenshots of all 12 layouts, both themes, ghosts and three zoom levels under `tester/`) | 15.2 steps 1 to 3 |
| P3-4 | Connectors group and pictures | `ui/src/inspector/connectors.test.tsx` ("default layout: switch off, Opposite sides and Horizontal checked, two side pictures", "same side shows four pictures and exactly one is checked", "picture geometry: anchors are the documented grid points for every layout"); `ui/src/model/connectors.test.ts` (table cases); `ui/src/model/connectors.contract.test.ts` | T8 `docs/tasks/t_3bcc97d6/` (`tester/browser_check.py`, screenshots); T1 `docs/tasks/t_d31a0e05/` (table check against PLAN 24.2) | 15.2 steps 4 to 6 |
| P3-5 | Switch keeps pipes, side change cuts end sections, notice, one undo | `ui/src/model/layout.test.ts` ("swaps the pipe port on the component and nothing else", "a pipe between two changed components loses both end sections; 2 segments go entirely", "has the exact texts"); `ui/src/model/layout.tester.test.ts`; `ui/src/store.segments.test.tsx` ("a switch changes the layout and the pipe ends in one step, with no notice", "is one history entry, shows the cut notice, and undo restores the cut pipes too"); `ui/src/inspector/connectors.test.tsx` ("a side change cuts only the moved end section, leaves an open end, shows the count, one undo") | T8 `docs/tasks/t_3bcc97d6/`; T4 `docs/tasks/t_dbff8323/`; T6 `docs/tasks/t_c89ac259/` | 15.3 steps 1 to 4 |
| P3-6 | Save and load, copy and paste, Phase 2 files, results unchanged | `ui/src/storage/persistence.layouts.test.tsx` ("Save to file -> Open file gives JSON.stringify equality", "autosave -> reload gives JSON.stringify equality", "copy -> paste keeps every layout"); `engine/tests/connectors.rs` (`ac5_layouts_result_is_byte_identical_to_the_default_layout`, `layout_invariance_over_every_v2_valid_fixture_and_layout`, `all_layouts_gives_exactly_24_open_end_errors_and_nothing_else`); `ui/src/model/connectors.contract.test.ts` | T2 `docs/tasks/t_3e7bb595/` (`tester/post_connectors.py`, real binary); T4 `docs/tasks/t_dbff8323/` (persistence); T1 `docs/tasks/t_d31a0e05/`; T8 `docs/tasks/t_3bcc97d6/` (reload, Save/Open, copy and paste keep the layout; Calculate on `ac5-layouts.json` equals `ac5-bent`) | 15.5 |
| P3-7 | Multi-edit of one type, "mixed", one undo, invalid refused | `ui/src/inspector/multiEdit.test.tsx` ("shows a shared value, and an empty \"mixed\" field where values differ", "one edit sets all, leaves other fields alone, and one undo restores all", "refuses an invalid value, shows the message, registers it and disables Calculate until fixed", "keeps the count view for mixed types"); `ui/src/model/ops.many.test.ts` (`updateParametersMany`); `ui/src/store.segments.test.tsx` (`updateParametersMany` block); `ui/src/inspector/inspector.tester.test.tsx` | T9 `docs/tasks/t_99fc6d51/` (`tester/browser_check.py`, 44 of 44 checks) | 15.4 steps 1 to 5 |
| P3-8 | Unit tests, real-browser checks, CI, this guide | the whole suite of section 10 (1501 UI tests in 72 files and 306 engine tests at the time of writing); `.github/workflows/ci.yml`, `.github/workflows/portability.yml` | every task's `TEST_REPORT.md` above; the walk-through of this guide: `docs/tasks/t_9bd9b4db/` | sections 15.1 to 15.5 followed on a fresh clone |

Notes: the criterion wording is shortened from SPEC.md. Phase 3 code pull
requests needed `ci` and `portability (windows)` green on their exact head.
The pull request that added sections 15 and 16 changes only files under
`docs/`, which both workflows ignore (`paths-ignore`), so it runs no CI by
design. Its checks are the tester's walk-through of section 15 and
`tests/portability/check_docs_vs_workflow.sh`.
