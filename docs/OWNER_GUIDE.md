# fluid (v2 Phase 1.1): owner guide

fluid lets you draw a boiler or chiller system on a grid and see the water
flow and temperatures worked out for you. Since v2 Phase 1 you can also draw
the air side (rooms, ducts and rated coils) in a second view. You draw in the
browser. A separate calculation program (the "engine", written in Rust) does
the math. Everything runs on your own machine.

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
traceability (P3-1 to P3-8), 17 Phase 3.1 and 3.2: result text and
preferences, 18 Phase 3.1 and 3.2 traceability (P3.1-1 to P3.1-3 and P3.2-1 to
P3.2-8), 19 v2 Phase 1: the Airside view (rooms, ducts, coil types, the
calculation, rooms in series, how directions are decided, errors, a
walk-through and limitations), 20 v2 Phase 1 traceability (R19 to R24 and
V2.1-1 to V2.1-10), **21 v2 Phase 1.1: what changed and how to check it**
(start here if you already know the app), 22 v2 Phase 1.1 traceability
(V2.1.1-1 to V2.1.1-12).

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

Expected: `{"status":"ok","engine_version":"0.1.0","schema_version":4}`. That
request went to the UI server, which passed it on to the engine, so it proves
the whole chain works.

Open **http://localhost:5173** in your browser. You see:

- a toolbar on top: the title, the **Calculate** button, **New drawing**,
  **Save to file**, **Open file…**, and a **System / Light / Dark** switch on
  the right;
- two view buttons after the title, **Water** (pressed) and **Airside**
  (section 19.2; this section 4 stays in the Water view);
- a palette on the left with five buttons in the Water view: **Boiler**,
  **Chiller**, **Coil**, **Junction**, **Pipe**;
- the grid canvas in the middle (the window is filled with no page
  scrollbars, down to 1024×640);
- a side panel on the right with four tabs: **Inspector**, **JSON**,
  **Issues** and **Coils (n)**. The last one lists the coils that are not yet
  placed in the view you are looking at (section 21.2).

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
| Coil `C1` | Coil type | **Direct load** (do this first; the next two fields then appear) |
| Coil `C1` | Load (BTU/hr) | -60000 |
| Coil `C1` | Design dT (F) | 20 (already the default) |
| Coil `C2` | Coil type | **Direct load** |
| Coil `C2` | Load (BTU/hr) | -40000 |
| Coil `C2` | Design dT (F) | 15 |
| Coil `C3` | Coil type | **Direct load** |
| Coil `C3` | Load (BTU/hr) | -25000 |
| Coil `C3` | Design dT (F) | 10 |

**The minus sign matters.** The load is the heat added to the water. A heating
coil takes heat out of the water, so its load is negative. A cooling coil's
load is positive (section 21.7).

**How typed values are saved.** A typed field (name, supply temperature,
load, design dT) saves only when you press **Enter** or leave the field (click
the canvas, another field, a tab, the toolbar or **Calculate**). Until then
the text is a draft and the drawing and undo history do not change. **Esc**
inside a field puts the stored value back. An out-of-range value is not
saved: its message stays and **Calculate** stays greyed out until it is fixed.
Dropdowns and checkboxes apply at once.

A new coil is an **Air side** coil (section 19.5). When you switch it to
**Direct load** it starts at -10,000 BTU/hr and dT 20 F. A bad value (empty,
text, a zero load, a zero or negative dT, a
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
| Coil | mass flow (lb/hr), GPM at the coil inlet temperature, inlet → outlet temperature, then **Duty: Cooling** or **Duty: Heating** (section 21.7) |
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

**Where the text sits and how big it is.** A pipe's label sits beside its
arrow, a small distance off the pipe so it does not touch it. Result text
(cards and pipe labels) keeps the same size on screen when you zoom: zooming
changes the drawing, not the text. The default is 10 pt. In the Preferences
dialog (section 17) you can choose the text size, which values the cards show
(mass flow, flow, temperature, duty) and how many decimals to show, and you can hide
all result text with **Show results**. The Inspector's Results section always
lists every value.

Display rounding (the default, "Standard" decimals): lb/hr and BTU/hr whole
numbers with commas, GPM two decimals, temperatures one decimal. The engine
itself returns full-precision numbers. The UI does no calculation, only
rounding and, if you choose SI, unit conversion for display.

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
| `temperature_out_of_range` | a computed temperature leaves 32 to 250 F (for example a coil with a negative load at 40 F supply with dT 20) | change the supply temperature or dT |
| `invalid_parameter` | a bad number in the engine | the Inspector normally prevents this |
| `schema_violation` / `unsupported_version` | the engine could not read the request | the app never sends these; they appear only when you call the engine yourself |
| `mode_conflict` (warning) | a coil that heats the air with no boiler upstream, or one that cools the air with no chiller upstream | check the sign of the coil's load, or connect the right source. The message still says "Change the coil's mode", but there is no Mode field any more (section 21.9) |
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
| Drag on empty canvas, left to right (window) | a solid blue box; on release only objects completely inside are selected, and a pipe or duct only when all of it is inside (hold Ctrl/Cmd to add to the current selection) |
| Drag on empty canvas, right to left (crossing) | a dashed blue box; on release everything the box touches is selected, including every pipe or duct it crosses. Pipes and ducts are always selected whole |

With several objects selected, the Inspector shows `N objects selected`, the
colour row (section 8) and **Delete**. Objects of one kind show more: see
section 15.4.

### 7.2 Moving and nudging

- **Drag** a component: only the component moves. **Its pipes and ducts stay
  where they are**, and each end it leaves behind becomes an open end (a red
  circle). Drop a connector exactly on an open end and it connects again.
- **Drag** a junction: its pipes or ducts follow.
- With several objects selected, everything selected moves. The JSON updates on
  release, and the whole drag is **one undo step**. Esc during a drag cancels it.
- **Arrow keys** move the selection exactly one grid square, in every
  direction, including junctions (the v1 bug where a junction moved two
  squares right/down and not at all left/up is fixed). The canvas must have
  focus (click it first). The page never scrolls.
- **Shift + arrow key** moves the selection by the **Shift+arrow step** from
  Preferences (default 5 squares; range 2 to 10) in one go. It is **one undo
  step**, however far it moves, and it follows the same rules as dragging the
  selection that distance. If the move would take anything outside the
  drawing area, the whole move is refused with a notice and nothing moves.

### 7.3 Keyboard shortcuts

On macOS use Cmd where Ctrl is shown. Shortcuts do nothing while you type in a
text box.

| Key | Action |
|---|---|
| Ctrl/Cmd+Z | undo |
| Ctrl/Cmd+Y, or Ctrl/Cmd+Shift+Z | redo |
| Ctrl/Cmd+C, X, V | copy, cut, paste |
| Delete or Backspace (canvas focused) | delete the selection (deleting a component or junction also removes its pipes). If **Confirm large deletes** is on in Preferences and more than N objects would go (the pipes that go with them count), the browser asks `Delete N objects? You can undo this with Ctrl+Z.` Cancel changes nothing. The Delete buttons in the Inspector ask the same way. |
| Arrow keys (canvas focused, something selected) | move the selection one square |
| Shift + arrow keys | move the selection by the Shift+arrow step (default 5 squares), one undo step |
| Ctrl/Cmd+, | open Preferences (section 17) |
| Esc | with Preferences open: close it, and nothing else. Otherwise, in order: cancel a drag, else finish the pipe in progress or turn the Pipe tool off, else cancel a pending placement, else clear the selection |

### 7.4 Undo and redo

Every edit is one undo step: a placement, a pipe, a drag, a nudge, a delete, a
paste, a colour change, **New drawing** and **Open file…**. Typing in one
Inspector field counts as one step until you leave the field. Up to 200 steps
are kept, in memory only (a reload starts with empty history). Selecting,
zooming, panning and switching theme are not undo steps. Undo and redo also
clear any Calculate results.

### 7.5 Copy, cut and paste

Ctrl/Cmd+C copies every selected object: components, junctions, and whole pipes
or ducts. Ctrl/Cmd+X copies them and then deletes them, in one undo step.
Ctrl/Cmd+V pastes the copies centred on the pointer (or the middle of the view
if the pointer is not over the canvas), as one undo step. Each copy gets the
next free id and keeps its name, parameters and colour, and the copies become
the new selection.

- A pipe or duct between two copied objects connects to their copies. An end
  that was on an object you did not copy is open in the paste. An open end that
  lands on a connector or junction connects to it, unless several objects share
  that point.
- A pasted coil is placed in the view you paste into. An Air side coil then
  waits in the other view's **Coils** tab. A Direct load coil has no air side,
  so one pasted in Water appears nowhere in Airside.
- You can also copy or cut a coil selected in the **Coils** tab. Cutting it
  removes it from both views, as Delete does. Pasted alone, it lands on the
  pointer, and further coils from the tab go 3 squares below each other. Pasted
  with objects from the canvas, the coils go 6 squares to the right of them,
  starting level with their top.
- Pasting into the other view keeps only what belongs there: boilers, chillers
  and coils in Water; rooms and Air side coils in Airside. Junctions, pipes and
  ducts belong only in the view they came from. A notice says how many objects
  were left out.

### 7.6 Dragging a pipe segment

Click any straight piece of a pipe: the whole pipe gets a highlight and the
clicked piece a thicker one; the Inspector shows the pipe. **Drag that piece
sideways.** The neighbouring pieces stretch so every piece stays horizontal or
vertical. An end attached to a connector stays put, and a
small jog is added there. An end on a junction moves the junction with the
piece, and the junction's other pipes follow. Open ends move with the piece. A piece that shrinks
to zero length disappears. Dragging never connects the pipe to anything it
passes over. One drag is one undo step. A drag that would leave the drawing
area (±1,000,000 squares) is refused with a notice. Esc, or undo, before you
release cancels it. A click without moving only selects.

## 8. Themes and colours

**Theme.** The **System / Light / Dark** switch in the toolbar sets the look.
**System** (the default) follows your operating system's appearance, live.
Light and Dark override it, and the choice is remembered in the browser
(`localStorage` key `fluid.theme`). In dark mode uncoloured pipes and junction
dots are white; in light mode they are near-black. The same theme choice is also in the
Preferences dialog (section 17); the toolbar switch and the dialog always show
the same option.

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
  under the key `fluid.drawing.v4`. It is loaded when the page opens, so a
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
- **Preferences** (section 17) are stored in `localStorage` under the key
  `fluid.preferences.v1`, as one small JSON object. They are not part of the
  drawing: they are not in the autosave, not in a saved file and not copied
  with a drawing. To clear them, open Preferences and press **Reset to
  defaults**. Or open the browser's developer console on the app page, type
  `localStorage.removeItem('fluid.preferences.v1')` and press Enter, then
  reload the page. Stored preferences that are missing or damaged are replaced
  by the defaults, field by field.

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

### 9.3 Older drawings (v1, v2 and v3)

- **At start.** The app looks for a saved drawing under `fluid.drawing.v4`,
  then `.v3`, `.v2` and `.v1`, and opens the first one it finds. An older one
  is converted with no prompt. The old entry is only read: it is never changed
  or deleted. Your edits are saved under `fluid.drawing.v4`. So the
  **`release/v1` branch still opens your old drawing**, exactly as it was.
- Section 21.8 says what changes when a v2 or v3 drawing opens.
- **From a file.** **Open file…** also accepts a v1 file (for example
  `schema/examples/valid/ac5-parallel-coils.json`) and converts it.
- **How a v1 drawing is converted.** Ids, names and component order are kept.
  A coil's mode becomes the sign of its load: heating is negative, cooling is
  positive.
  Positions become whole grid squares (the old pixel position divided by 20 and
  rounded). Each v1 pipe becomes a pipe between the same two connectors, with
  v1 `from` as end `a` and `to` as end `b`, and a square-cornered route that
  bends halfway between the two ends (like the v1 pipe did). Nothing is
  coloured. The converted drawing calculates to the same numbers. The exact
  rules are in `docs/PLAN.md` section 14.5 and `docs/SCHEMA.md` ("version 1").
- If the newest saved drawing is damaged, the app starts empty and does **not**
  fall back to an older one.
- The engine itself still accepts v1 requests.

### 9.4 Reset

- Click **New drawing** in the toolbar and confirm. This clears the canvas and
  replaces the saved drawing with an empty one. It is one undo step.
- To also stop an old drawing from being converted again, use **New drawing**
  rather than deleting storage keys: if you remove `fluid.drawing.v4` and reload
  while an older key still exists, the app converts the older drawing again.

Build output goes to `target/` (Rust) and `ui/node_modules/`, `ui/dist/`
(UI). All three are git-ignored and safe to delete.

## 10. Run the tests

These are the same checks CI runs. From the repo root:

```
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Expected: no formatting or lint output, then **673 passed, 0 failed** across
all test files (engine and API; add up the `test result` lines).

```
cd ui
npm run lint
npm run typecheck
npm test
npm run build
cd ..
```

Expected: no lint or type errors, **3266 passed (174 test files)**, and a
finished build. (On Windows PowerShell type `npm.cmd` instead of `npm`.)

(Test counts are for v2 Phase 1.1 on main at the time of writing (`e8344b2`);
they grow if tests are added. v2 Phase 1 had 597 engine and 2424 UI tests.)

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
| A cross pipe between two branches whose coils need exactly the same flow at their supply temperature (for example two coils of 40000 BTU/hr at dT 20 on one boiler) | `zero_flow` on the cross pipe. A real design does not balance that exactly, so the engine treats it as an input mistake rather than solving for a tiny flow. Change a load or a dT. Loads that only look balanced, such as 40000 BTU/hr at dT 20 against 80000 at dT 40, solve: the engine compares the flows the coils need at their supply temperature. |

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
- The engine and the drawing file work in US customary units only (BTU/hr, F,
  GPM, lb/hr). The SI choice in Preferences (section 17) only changes what is
  shown and typed; the file stays in IP.
- A component dot takes exactly one pipe. Branch with junctions or by landing
  a pipe on a pipe.
- Heating or cooling follows from the sign of a Direct load coil's load, and
  from the calculated temperatures of an Air side coil. It is only checked,
  with a `mode_conflict` warning. A boiler and a chiller in one loop is allowed
  when the layout is well-posed.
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

### Phase 3.1 and 3.2 limits

- **Zoomed out, result text covers more of the drawing.** Result text and
  component labels keep their size on screen, so at low zoom they cover more of
  the drawing than the boxes and pipes they belong to. Component names that
  are two lines tall can overlap the connector triangles above and below the
  box. Zoom in, or choose a smaller text size.
- **SI issue messages depend on the engine's wording.** The engine writes its
  messages as plain text. fluid rewrites the numbers and units it recognises
  into SI. If the engine ever words a message differently, that message shows
  its original IP number and unit unchanged (wrong unit, but nothing breaks).
  A component name that contains something like `20 F` is rewritten too.
- **Preferences do not sync between tabs.** They are read when the page loads.
  With two tabs open, the last change written wins.
- **Cmd+, on a Mac** is taken by some browsers for their own settings. The gear
  button always works.
- Preferences are per browser and per address (5173 and 4173 are different
  places), like drawings.

### Out of scope (SPEC)

Pipe sizing, pressure drop, pumps, valves, controls, glycol, other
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
   and every pipe to stay horizontal and vertical. The coil's own pipes stay
   behind with open ends (red circles), because moving a component does not
   drag its pipes (section 21.4).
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

(Since Phase 1.1 rooms have the same group; section 21.4.)

Every connector now shows a small **triangle**: on the `in` connector it
points **into** the box, on the `out` connector it points **out** of it. The
triangles show on the canvas and on the placement ghost, in both themes, in
the component's colour.

Select one boiler, chiller, coil or room: the Inspector has a **Connectors** group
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
  component (see Q-P3-1). **No pipe is moved or cut** (changed in Phase 1.1).
  Each pipe stays where it is, and its end becomes an open end (a red open
  circle, an error until you connect it again). If a moved connector lands
  exactly on an open end, the two connect. The change is **one undo step**.

Try it: place a boiler, and a coil at least six squares to the right and two
rows lower (not on the same row). With the Pipe tool click the boiler's `out`
connector, then the coil's `in` connector: the pipe is an L of two sections
(section 4.3). Press Esc to turn the Pipe tool off.

1. Select the boiler, click **Same side**. Expect the connectors to move to the
   left edge, the pipe to stay exactly where it was, and a red open circle
   where the boiler's `out` connector used to be. No notice appears.
2. Press Ctrl/Cmd+Z once. Expect the old layout back and the pipe connected.
3. Select the boiler again if needed, then tick **Switch in/out**. Expect the
   triangles to swap, the pipe to stay
   attached, and no notice.
4. Select the pipe. Expect its Ends row to name the other port of the boiler.

### 15.4 Editing several components at once, and "mixed"

Select **only components of one type** (for example three coils, with a box
selection or Ctrl/Cmd+click). The Inspector then shows the **Type** dropdown
(section 21.3), that type's fields, the Connectors group, colour and Delete.
Name and id are not shown. The **Coil type** field is not shown for several
coils: switch coils between Air side and Direct load one at a time.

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

1. Place three coils. Click each one and set **Coil type** to **Direct load**.
   Give them different Load values and the same Design dT. Box-select all
   three. Expect `3 coils selected`, the dT shown, and Load empty with the
   hint `mixed`.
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
  spot, so a change of arrangement or side leaves both attached pipes with an
  open end (a switch never does).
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

## 17. Phase 3.1 and 3.2: result text and preferences

Phase 3.1 made result text a constant size on screen. Phase 3.2 added a
**Preferences** dialog (a gear button in the toolbar) with eleven settings in
three groups: Display, Editing and Units. Nothing in this section changes the
engine, the calculation, the drawing file or the request sent to the engine.

### 17.1 Start the engine and the UI first

Every step below that says **Calculate** needs the engine API running, and the
whole guide needs the UI running. Start both before you begin (section 3 has
more detail). You need two terminals, both opened in the `fluid/` folder.

**Terminal 1: the engine API** (http://127.0.0.1:8080):

```
cargo run -p fluid-api
```

Wait for the line `fluid-api listening on 127.0.0.1:8080`. Leave it running.

**Terminal 2: the UI** (http://localhost:5173):

```
cd ui
npm ci
npm run dev
```

(`npm ci` is only needed the first time.) Wait for `Local: http://localhost:5173/`
and leave it running. Open **http://localhost:5173** in your browser (use the
address Vite prints if it is not 5173). If the page shows the banner
`Engine not reachable`, the engine in terminal 1 is not running: start it, then
press **Calculate** again. To stop, press Ctrl-C in each terminal.

For a clean start, open Preferences (section 17.3), press **Reset to
defaults**, then click **Close**. Press **New drawing** in the toolbar and
confirm.

### 17.2 Result text (Phase 3.1)

After Calculate, the result cards under components and junctions and the
labels on pipes are drawn at one fixed size on screen: **10 pt** by default.
Zooming the drawing in or out does not make the text bigger or smaller, and
the text still follows its component or pipe. A pipe label sits beside the
arrow, a little off the pipe. You can change the size in Preferences (8 to 16
pt), and **Show results** hides or shows all result text at once. Arrows, red
and amber outlines, the Issues tab and the Inspector are not affected by
hiding the text.

### 17.3 Open Preferences, and the Show results button

- Click the **gear** (⚙) at the right end of the toolbar, or press **Ctrl+,**
  (**Cmd+,** on a Mac). Some browsers keep Cmd+, for their own settings; the
  gear always works. The dialog opens and focus is on its first control.
- Close it with **Esc**, the **Close** button, or by **clicking the dark area
  outside the dialog**. Focus returns to the gear every time. While the dialog
  is open, **Tab** stays inside it, and keys such as Delete and Ctrl+Z do
  nothing to the drawing.
- There is no Save button: every change takes effect at once.
  **Reset to defaults** puts every preference back (the theme goes back to
  System) and leaves the dialog open.
- The toolbar has a **Show results** button next to **Calculate**. It is the
  same setting as the **Show results** checkbox in the dialog; the two always
  agree. The **System / Light / Dark** switch in the toolbar and the **Theme**
  choice in the dialog are the same setting too.

### 17.4 Every preference, its range and its default

| Group | Preference | Choices | Default | What it does |
|---|---|---|---|---|
| Display | Result text size | 8 to 16 pt, whole points | 10 pt | Size of result cards and pipe labels, constant on screen at every zoom |
| Display | Show results | on / off | on | Shows or hides all result cards and pipe labels |
| Display | Values on result cards | Mass flow, Flow, Temperature, Duty (four checkboxes) | all on | Leaves an unticked value off the cards and pipe labels. If none is left for an object, it shows no card. Junctions have no Flow line. **Duty** is only on the canvas cards of coils and rooms. The Inspector's Results section still lists everything, Duty included, whatever you tick. |
| Display | Decimal places | Standard, 0, 1, 2, 3 | Standard | Standard is the usual look (section 5 for IP; section 17.7 for SI). 0 to 3 gives every result value that many decimals, with thousands commas. Applies to cards, pipe labels and the Inspector's Results, not to input fields. |
| Display | Component label size | 8 to 16 pt, whole points | 8 pt | Size of the type and name text inside component boxes, constant on screen. Long names are cut with `…` at the box width. |
| Display | Theme | System, Light, Dark | System | Same as the toolbar switch |
| Display | Show grid | on / off | on | Hides or shows the grid lines. Snapping and placement do not change. |
| Editing | Default connector layout | the controls of section 15.2 (Switch in/out, Arrangement, Sides) | in on the left, out on the right | New boilers, chillers, coils and rooms, and the ghost that follows the pointer, use it |
| Editing | Shift+arrow step | 2 to 10 squares | 5 | Distance of one Shift+arrow move (section 7.2) |
| Editing | Confirm large deletes | on / off | off | When on, deleting more than N objects asks first |
| Editing | Ask when deleting more than | 2 to 50 objects | 5 | N for the line above. The box is greyed out while Confirm large deletes is off. |
| Units | Unit system | IP, SI | IP | Section 17.7 |

Some defaults to know:

- **Component labels are 8 pt**, not 10 px (7.5 pt) as before: SPEC asks for a
  range of 8 to 16 pt, and 8 pt is the nearest value inside it.
- **Cards show up to four values** (mass flow, flow, temperature, and Duty on
  coils and rooms). Load is not a card value and stays in the Inspector's
  Results.
- The grid setting is called **Show grid** and hides the grid **lines** (the
  canvas has always drawn lines, not dots).
- **Cut (Ctrl/Cmd+X) is never asked about.** Only Delete, Backspace and the
  Inspector's Delete buttons ask. Cut keeps the objects on the clipboard.
- **Shift+arrow is one move, not N key presses.** It is one undo step. With
  pipe segments selected, one Shift+arrow can differ from pressing the arrow N
  times, because a bend made by the first press would be moved again by the
  next one.
- Decimal places do not change numbers inside issue messages; in SI those use
  the standard SI decimals.

### 17.5 Where preferences are kept

Preferences are stored **in this browser only**, under `localStorage` key
`fluid.preferences.v1` (section 9.1). They are **not** in the drawing, not in a
saved file (**Save to file**), not copied with Copy and Paste, and changing
one is **not an undo step**: Ctrl/Cmd+Z undoes your last drawing edit, never a
preference. They survive a reload. A different browser, profile or address
starts with the defaults. A missing or damaged stored value falls back to its
default, field by field. **Reset to defaults** clears them all.

### 17.6 Walk-through

Do 17.1 first (engine API and UI running). Then, in the browser:

**Clicking a component in this example:** a pipe passes through the middle of
every component box, but a press anywhere inside a component's box selects the
component, not the pipe. Wherever a step says to click or select a component
(C1, C2, C3, B1), check that the Inspector header reads `Boiler` or `Coil`
(not `Pipe`) before you press any key. The same applies to 17.7.

1. Click **Open file…**, choose `schema/examples/v2/valid/ac5-parallel-coils.json`
   from your clone, and click OK. Click **Calculate**. Expected: status
   `Calculated`; a card under each component and junction, a label on each
   pipe (for example `2,996 lb/hr`, `6.17 GPM`, `180.0 → 160.0 F` near C1).
2. Click the gear. Expected: the dialog `Preferences` opens with groups
   Display, Editing and Units. Press **Esc**: it closes and the gear has
   focus. Press Ctrl+, (Cmd+, on a Mac): it opens again. Click the dark area
   outside the dialog: it closes.
3. Open it again. Set **Result text size** to 16 pt. Expected: every card and
   pipe label grows at once. Close the dialog, roll the mouse wheel over the
   canvas to zoom out and in: the drawing changes size, the text keeps the same
   size.
4. Click **Show results** in the toolbar. Expected: all cards and labels
   disappear; arrows stay. Open the dialog: **Show results** is unticked. Tick
   it there: the toolbar button is pressed again and the text returns.
5. Untick **Flow** under **Values on result cards**. Expected: every GPM line
   disappears from cards and labels. Click **Close**, then select coil C1
   (upper or lower part of its box): the Inspector's Results still lists all
   its rows, including GPM. Open Preferences again and tick **Flow** again.
6. Set **Decimal places** to 3. Expected: every number on the canvas and in the
   Inspector's Results has three decimals (for example `6.165 GPM`; the last
   digits can differ slightly). Set it back to **Standard**.
7. Set **Component label size** to 16 pt. Expected: the type and name inside
   every box grow, still centred. Set it back to 8 pt.
8. Pick **Dark** under **Theme**. Expected: the page and the toolbar switch go
   dark. Pick **System** again.
9. Untick **Show grid**. Expected: the grid lines disappear. Tick it again.
10. Under **Default connector layout** choose a side other than the default,
    close the dialog, click **Boiler** in the palette and move over the canvas.
    Expected: the ghost's in/out triangles are in the chosen place. Click to
    place: the boiler has the same triangles. Press Ctrl/Cmd+Z: it is gone.
    Existing components did not change.
11. Click the component C1 on the canvas (that selects it and gives the canvas
    focus), then press **Shift+Right**. Expected:
    C1 moves 5 squares right in one go (the default step). Press Ctrl/Cmd+Z:
    it returns in one step.
12. Open Preferences, tick **Confirm large deletes**, set **Ask when deleting
    more than** to 2, and click **Close**. Select the boiler B1 (upper or
    lower part of its box) and press **Delete**. Expected: the browser asks
    `Delete 3 objects? You can undo this with Ctrl+Z.` (the boiler and its two
    pipes; the count in your drawing may differ if you changed it). Click
    Cancel: nothing changes. Press Delete again and accept: the objects
    disappear, and one Ctrl/Cmd+Z brings them all back. Open Preferences, untick **Confirm large
    deletes** and click **Close**.
13. Reload the page. Open Preferences: every choice you left changed is still
    set. Press **Reset to defaults**: all values return to section 17.4's
    defaults and the dialog stays open.
14. Click **Close**. Make one drawing edit: click C1 (upper or lower part of
    its box) and press **Right** once; C1 moves one square. Open the **JSON**
    tab and look at C1's position. Open Preferences, set **Decimal places** to
    2 and click **Close**. Expected: the JSON text is exactly the same. Click
    C1 again and press Ctrl/Cmd+Z: C1 moves back one square. Open Preferences:
    **Decimal places** is still 2 (the preference is not undone). Set it back
    to **Standard** and click **Close**.

### 17.7 Units: IP and SI

**Unit system** chooses what you see and type. **The drawing and the file
always stay in IP** (`supply_temp_f`, `load_btu_hr`, `dt_f`, and so on), and
the request sent to the engine is the same in both systems. Switching to SI
only shows the stored values converted, and never changes the drawing:
switching back to IP shows exactly the values you had. Typing in SI converts
the number to IP when the field is committed. SI shows and accepts:

| Quantity | IP (stored) | SI (shown and typed) | Exact conversion |
|---|---|---|---|
| Temperature | F | °C | °C = (F − 32) × 5 / 9 and F = °C × 9 / 5 + 32 |
| Temperature difference (design dT) | F | K | K = ΔF × 5 / 9 |
| Load | BTU/hr | kW | kW = BTU/hr × 0.000293071070172 (1 BTU = 1055.05585262 J) |
| Mass flow | lb/hr | kg/s | kg/s = lb/hr × 0.45359237 / 3600 |
| Volumetric flow | GPM | L/s | L/s = GPM × 3.785411784 / 60 |

Where SI appears: the Inspector input fields and their labels (`Supply
temperature (°C)`, `Load (kW)`, `Design dT (K)`), the Inspector's field
messages, result cards, pipe labels, the Inspector's Results, and the issue
messages in the Issues tab, the Inspector and the hover tooltips. Standard
decimals in SI are 1 for temperatures and dT, 2 for kW and 3 for kg/s and
L/s. An SI input field shows the stored value to 4 decimals with trailing
zeros removed, for example 180 F as `82.2222`, and keeps what you type while
the object stays selected.

**Limits are the same physical limits in both systems.** Supply temperature
must be from 32 to 250 F, which is `Must be between 0 and 121.1 °C.` in SI
(121.1 °C is accepted, 121.12 °C is not). Load and design dT must be greater
than 0 in both systems. A message about a wrong value stops Calculate until
you fix it, as before.

Try it (engine API and UI running as in 17.1, `ac5-parallel-coils.json` open
as in step 1 of 17.6). If you continue straight from 17.6, the reload in step
13 cleared the results: click **Calculate** now and wait for `Calculated`.
Then click the **Inspector** tab on the right if it is not already showing.

1. Open Preferences, choose **SI** under **Unit system**, close the dialog.
   Expected: the cards and labels show `kg/s`, `L/s` and `°C` (for coil C1
   about `0.377 kg/s`, `0.389 L/s` and `82.2 → 71.1 °C`), with no IP units.
2. Select the boiler B1. Expected: the field reads `Supply temperature (°C)`
   with `82.2222`. Replace the value with `80` and press **Enter**. Open the **JSON** tab: it shows
   `176` for B1's `supply_temp_f`. Click the **Inspector** tab again.
3. Select coil C1. Expected: `Load (kW)` shows `17.5843` and `Design dT (K)`
   shows `11.1111`. Replace the Design dT value with `10` and press **Enter**. Open the
   **JSON** tab: it shows `18` for C1's `dt_f`. Click the **Inspector** tab again.
4. Select B1, replace the supply temperature with `-5` and press **Enter**.
   Expected: the message `Must be between 0 and 121.1 °C.` appears,
   **Calculate** is greyed out, and the stored value is unchanged.
5. Open Preferences, choose **IP** and click **Close**. Expected: the invalid
   `-5` is dropped, B1 shows `176` and, after you select coil C1 (upper or
   lower part of its box), its dT shows `18` (the values you committed, in
   IP), and Calculate is enabled. Nothing was changed by the switch itself.


## 18. Phase 3.1 and 3.2 traceability: P3.1-1 to P3.1-3 and P3.2-1 to P3.2-8

Each criterion (SPEC.md, "Phase 3.1" and "Phase 3.2"; plan in `docs/PLAN.md`
Parts 4 and 5) maps to automated tests and to the tester's real-browser
steps, as in section 16. Test paths are under the repo root; the first words
of test titles are in quotes. Each per-task folder under `docs/tasks/` has
`TEST_HANDOFF.md` (the tester cases), `TEST_REPORT.md` (the results) and
`OWNER_GUIDE.md` (the manual steps); folders with a `tester/` directory also
hold the tester's scripts, measurements and screenshots. Task cards: P3.1-T1
`t_2f777a3a`, P3.2-T1 `t_e28bcdea`, T2 `t_e1f4c8cd`, T3 `t_a26b9c56` (its fix
rounds, card `t_2c16fe58`, are recorded in the `t_a26b9c56` folder, which has
no folder of its own), T4 `t_c8c6e938`, T5 `t_cf76f1a0`, T6 `t_ed080823`, T7
`t_1f51835f`, T8 `t_e9edbfee`, and this guide (T9) `t_6fd64cec`. Follow-up fixes found while walking this
guide: the click priority inside component boxes (PR #67), folder
`docs/tasks/t_ab29f549/`, and saving typed Inspector fields only on Enter or
blur (PR #68), folder `docs/tasks/t_67a784a1/`.

| SPEC | Criterion | Automated tests | Tester steps (folders) | Manual step here |
|---|---|---|---|---|
| P3.1-1 | Result text is 10 pt on screen at zoom 0.5, 1 and 2, both themes | `ui/src/canvas/resultText.test.tsx` ("times the zoom is 1 for the whole range", "10 pt is 40/3 px", "horizontal: bottom edge 9 flow px above the axis, centred", "AC5: one card per node, one label per pipe, each label placed by its arrow spot") | P3.1-T1 `docs/tasks/t_2f777a3a/` (`tester/measure-font-size.js`, `tester/font-size-results.json`, screenshots at zoom 0.5, 1 and 2 in both themes) | 17.2; 17.6 step 3 |
| P3.1-2 | The Show results toggle hides and shows all result text; arrows and issue markers stay; the drawing, results and undo history are unchanged; it survives a reload (delivered by Phase 3.2 on the preferences store) | `ui/src/prefs/resultsToggle.test.tsx` ("is an aria-pressed button, enabled with no result, and flips showResults", "agrees with the dialog checkbox after a change on either side"); `ui/src/canvas/prefsText.test.tsx` ("hides and restores all result text, leaving arrows and outlines alone", "keeps result, doc and history references and writes no drawing", "Ctrl+Z after a toggle undoes the edit, not the toggle"); `ui/src/prefs/prefs.test.ts` | P3.2-T5 `docs/tasks/t_cf76f1a0/` (`tester/light-results-hidden-toolbar.png`, reload check); P3.2-T3 `docs/tasks/t_a26b9c56/` | 17.6 steps 4 and 13 |
| P3.1-3 | Unit tests, real-browser checks, CI, this guide | `ui/src/canvas/resultText.test.tsx`; the whole suite of section 10 | P3.1-T1 `docs/tasks/t_2f777a3a/` `TEST_REPORT.md`; the walk-through of sections 17 and 18: `docs/tasks/t_6fd64cec/` | sections 17.1 to 17.6 |
| P3.2-1 | Dialog: gear, Ctrl/Cmd+, Esc, Close, outside click, focus trapped and returned, both themes | `ui/src/prefs/dialog.test.tsx` ("the gear opens a modal dialog named Preferences with focus on the first control", "Ctrl+, and Meta+, open it", "Esc, Close and a click on the backdrop each close it and focus the gear", "Tab wraps from the last control to the first and Shift+Tab back", "isEditableTarget is true inside [aria-modal] and false outside"); `ui/src/prefs/resultsToggle.test.tsx` ("theme groups in the toolbar and the dialog show the same pressed option") | P3.2-T3 `docs/tasks/t_a26b9c56/` (`tester/prefs-browser.js`, `tester/prefs-browser-results.json`, light and dark screenshots; the fix round for the backdrop click and focus return is `t_2c16fe58`, recorded in the same folder's `TEST_REPORT.md`) | 17.3; 17.6 step 2 |
| P3.2-2 | Each of items 1 to 11 takes effect at once, persists across a reload, never changes the drawing JSON or the undo history; Reset to defaults restores all; corrupt stored preferences load as defaults | `ui/src/prefs/prefs.test.ts` ("readPreferences(null) equals DEFAULT_PREFERENCES with the 44.1 values", "unparsable JSON, null, array, number, string give all defaults", "setPref writes the complete object in interface order and a fresh module reads it back", "restores every default in state and storage and sets the theme to system"); `ui/src/prefs/prefs.tester.test.ts`; `ui/src/prefs/dialog.test.tsx` ("every select and checkbox writes its preference", "restores every preference and the theme, and the dialog stays open", "preference changes leave doc, revision and history alone and never write the drawing"); plus the "no drawing effect" tests of T4 to T8 below | P3.2-T1 `docs/tasks/t_e28bcdea/`; P3.2-T3 `docs/tasks/t_a26b9c56/`; and T5 to T8 below | 17.5; 17.6 steps 13 and 14 |
| P3.2-3 | Result text and component labels render at the chosen pt size at zoom 0.5, 1 and 2 (within 0.5 px) | `ui/src/canvas/prefsText.test.tsx` ("result text sizes follow --result-font", ".node-label has the 46.2 declarations", ".node-name max-width shrinks with the scale", "every component has one .node-label with .node-type and .node-name"); `ui/src/canvas/resultText.test.tsx` | P3.2-T5 `docs/tasks/t_cf76f1a0/` (`tester/ac5-measure.js`, `tester/ac5-results.json`, screenshots at zoom 0.5 and 1 and in dark for several result and label sizes) | 17.6 steps 3 and 7 |
| P3.2-4 | The toolbar Show results and theme controls and the dialog always agree | `ui/src/prefs/resultsToggle.test.tsx` ("agrees with the dialog checkbox after a change on either side", "theme groups in the toolbar and the dialog show the same pressed option", "keyboard shortcuts keep working after clicking the toolbar button"); `ui/src/prefs/dialog.test.tsx` ("the theme group changes the theme") | P3.2-T3 `docs/tasks/t_a26b9c56/` | 17.3; 17.6 steps 4 and 8 |
| P3.2-5 | Card value checkboxes and Decimal places change the canvas output as specified; the Inspector Results keep all values | `ui/src/results/cardValues.test.tsx` ("unticking Flow removes every GPM line and label part", "unticking all three removes every card and label", "decimals 3 shows 3 decimals on every value", "shows all five rows of a coil whatever the card values are"); `ui/src/results/displayOptions.test.ts` ("covers 8 combinations", "all off gives [] and the empty label", "IP standard equals the old per-value formatters"); `ui/src/units/units.test.ts` ("decimals 0-3 override in both systems") | P3.2-T7 `docs/tasks/t_1f51835f/` (`tester/t7-browser.js`, `tester/t7-results.json`, screenshots for each value combination and each decimals setting); P3.2-T2 `docs/tasks/t_e1f4c8cd/` | 17.6 steps 5 and 6 |
| P3.2-6 | New components use the default connector layout; Shift+arrow moves by the chosen step as one undo step; large-delete confirmation works and cancelling changes nothing | `ui/src/canvas/place/defaultLayout.test.tsx` ("boiler, chiller and coil are placed with the preferred layout, one undo step each", "with the default preference a placed component has no connectors key", "the ghost markers equal markerPoints for the layout and the ghost has a .node-label", "changing the preference does not change the document"); `ui/src/canvas/nudgeStep.test.tsx` ("step 5: one move, one history entry, one Ctrl+Z restores doc", "plain arrows still move 1", "a Shift move across ±1,000,000 is refused whole with the notice"); `ui/src/canvas/deleteGuard.test.tsx` ("N = 5: five objects do not ask, six ask with the text", "cancel changes nothing (same references); accept is one undo step", "is present by default and absent with showGrid false, reacting live") | P3.2-T8 `docs/tasks/t_e9edbfee/` (`tester/browser-run.js`, ghost and placed-component screenshots, reload and paste checks); P3.2-T6 `docs/tasks/t_ed080823/` (`tester/ac5-browser.js`, `tester/ac5-browser-results.json`, screenshots) | 17.6 steps 9 to 12 |
| P3.2-7 | With SI everything shown and typed uses SI; a value typed in SI round-trips to the expected IP value in the saved file; Calculate gives the same request body and results as IP; switching back to IP shows the original values | `ui/src/units/units.test.ts` ("reference values hold", "SI -> IP -> SI for 1,000 seeded values per quantity", "inputText", "parseInput values"); `ui/src/units/units.tester.test.ts`; `ui/src/units/messages.test.ts` ("${name}: SI conversion", "${name}: unchanged (same string) in IP"); `ui/src/units/messages.tester.test.ts`; `ui/src/inspector/units.test.tsx` ("shows 180 F as 82.2222 under the °C label and stores 176 for 80", "validateField accepts 0 and 121.1 and refuses outside values in SI", "IP → SI → IP changes neither doc (same reference) nor history", "Calculate sends the same body in IP and SI"); `ui/src/inspector/units.tester.test.tsx`; `ui/src/results/messagesInUnits.test.tsx` ("returns the store result reference in IP", "Issues panel: SI text in SI, engine text verbatim in IP"); `ui/src/results/cardValues.test.tsx` ("SI shows kg/s, L/s and °C everywhere and no IP units") | P3.2-T4 `docs/tasks/t_c8c6e938/` (saved file, request body, issue messages); P3.2-T7 `docs/tasks/t_1f51835f/` (display, `tester/07-si-standard.png`, `tester/12-back-to-ip.png`); P3.2-T2 `docs/tasks/t_e1f4c8cd/` (conversion module) | 17.7 steps 1 to 5 |
| P3.2-8 | Unit tests, real-browser checks, CI, this guide | the whole suite of section 10 (1858 UI tests in 92 files and 306 engine tests at the time of writing); `.github/workflows/ci.yml`, `.github/workflows/portability.yml` | every task's `TEST_REPORT.md` above; the walk-through of sections 17 and 18: `docs/tasks/t_6fd64cec/` | sections 17.1 to 17.7 followed on a fresh clone |

### 18.1 SPEC requirements R15 to R18 and where they are described

| SPEC item | In this guide | Main automated tests |
|---|---|---|
| R15 Preferences dialog (gear, Ctrl/Cmd+, Esc / Close / outside click, immediate, Reset, browser storage, not in files, not undo, invalid to defaults, three groups) | 17.3, 17.5 | `prefs/dialog.test.tsx`, `prefs/prefs.test.ts`, `prefs/prefs.tester.test.ts` |
| R16.1 Result text size | 17.2, 17.4 | `canvas/prefsText.test.tsx`, `canvas/resultText.test.tsx` |
| R16.2 Show results | 17.3, 17.4 | `prefs/resultsToggle.test.tsx`, `canvas/prefsText.test.tsx` |
| R16.3 Values on result cards | 17.4 | `results/cardValues.test.tsx`, `results/displayOptions.test.ts` |
| R16.4 Decimal places | 17.4 | `results/displayOptions.test.ts`, `units/units.test.ts` |
| R16.5 Component label size | 17.4 | `canvas/prefsText.test.tsx` |
| R16.6 Theme | 8, 17.3 | `prefs/resultsToggle.test.tsx`, `prefs/dialog.test.tsx` |
| R16.7 Grid | 17.4 | `canvas/deleteGuard.test.tsx` (grid tests) |
| R17.8 Default connector layout | 17.4 | `canvas/place/defaultLayout.test.tsx` |
| R17.9 Shift+arrow step | 7.2, 7.3, 17.4 | `canvas/nudgeStep.test.tsx` |
| R17.10 Confirm large deletes | 7.3, 17.4 | `canvas/deleteGuard.test.tsx` |
| R18.11 Units | 17.7 | `units/units.test.ts`, `units/messages.test.ts`, `inspector/units.test.tsx`, `results/messagesInUnits.test.tsx`, `results/cardValues.test.tsx` |

(All paths in this table are under `ui/src/`.)

Notes: the criterion wording is shortened from SPEC.md. Phase 3.1 and 3.2 code
pull requests needed `ci` and `portability (windows)` green on their exact
head. The pull request that added sections 17 and 18 changes only files under
`docs/`, which both workflows ignore (`paths-ignore`), so it runs no CI by
design. Its checks are the tester's walk-through of sections 17 and 18 and
`tests/portability/check_docs_vs_workflow.sh`.

---

## 19. v2 Phase 1: the Airside view

This section covers everything v2 Phase 1 added (SPEC "v2 Phase 1: air side
(sensible only)", requirements R19 to R24; plan in `docs/PLAN.md` Part 6). In
one paragraph: besides the water drawing you can now draw the **air** side of
the same system. **Rooms** carry the load, **ducts** carry the air, and a coil
can be an **Air side** coil that is rated like a real heat exchanger: you give
it a leaving-air setpoint and its nameplate data, and the engine works out how
much water it needs. Sections 1 to 18 still apply as written, except where this
section says otherwise. Everything here is **sensible heat only** and
steady state. This section is up to date with Phase 1.1; section 21 lists what
Phase 1.1 changed and gives steps to check it.

Section 19.16 is a walk-through you can follow on a fresh clone. The rest is
the reference it uses.

### 19.1 Start the engine and the UI

Start both as in section 3. The health check now answers
`{"status":"ok","engine_version":"0.1.0","schema_version":4}`. The drawing
format is now **version 4**; drawings from earlier versions still open
(section 19.11). The example drawings used below are in
`schema/examples/v3/` in your clone; open one with **Open file…** (section
4.5).

### 19.2 The two views and the switch

The toolbar has two buttons after the title: **Water** and **Airside**. The
pressed one is the view you see. They are two views of **one** drawing:

| | Water view | Airside view |
|---|---|---|
| Shows | boilers, chillers, placed coils, junctions, pipes | rooms, placed Air side coils, duct junctions, ducts |
| Palette | Boiler, Chiller, Coil, Junction, Pipe | Room, Coil, Duct junction, Duct |
| Not shown | rooms and ducts | boilers, chillers, pipes |

- **Each view remembers its own pan, zoom and selection.** Switching views
  never changes the drawing and never adds an undo step.
- **One undo history covers both views.** Ctrl/Cmd+Z undoes your last edit
  wherever it was made. Note: if you edit in the Airside view, switch to Water
  and press Ctrl+Z, the edit that disappears is in the view you cannot see.
  Switch back to check. (This is what one history means; it is on the
  limitations list, 19.17.)
- **Preferences apply to both views** (label size, grid, decimals, units,
  Show results, nudge step and the rest of section 17). No preference is per
  view.
- **Copy and paste work in both views** (sections 7.5 and 21.6). Pasting into
  the other view places only the coils that belong there, and a notice counts
  the objects that were left out.
- **The Issues tab switches views for you.** Clicking an issue whose object
  lives only in the other view switches to that view and selects the object.
- **Calculate and Save always use the whole drawing,** whichever view you are in.

### 19.3 Rooms

A **room** exists only in the Airside view. Place one with the **Room** palette
button, as for any component (a ghost follows the pointer, one click places it;
section 4.1). It is a box labelled "Room" with its name and two connectors:
**in** (supply air arrives) and **out** (return air leaves). New rooms are
named `R1`, `R2`, and so on.

Select a room and the Inspector shows:

| Field | Meaning | New room |
|---|---|---|
| Name | Any text | `R1`… |
| Type | **Room** or **Coil** (section 21.3) | Room |
| Connectors | which sides the two connectors are on (sections 15.2 and 21.4) | in on the left, out on the right |
| Sensible load (BTU/hr, kW in SI) | **Positive:** heat the room gains, so it needs cooling. **Negative:** heat the room loses, so it needs heating. Zero is an error in Calculated mode | 12,000 |
| Room setpoint (F, °C in SI) | The room temperature you want | 75 |
| Airflow mode | **Calculated**, **User airflow** or **Transfer** (19.9) | Calculated |
| Airflow (CFM, L/s in SI) | Only in User airflow mode: the air you give the room, **measured at the room's own supply-air temperature** | empty |

A room is a well-mixed volume: its return air leaves at the room temperature.
In Calculated mode the engine finds the air flow that holds the setpoint:
m = load ÷ (cp × (setpoint − supply air temperature)), with cp of air
0.240278972 BTU/(lb·F). A room's results (after Calculate) are its **Duty**
(Cooling, Heating or None), its air mass flow, its CFM (L/s in SI) at the supply
temperature, its supply and return temperatures, its load and its Airflow mode.
In User airflow and Transfer modes the return temperature is the *resulting room
temperature* and is labelled **Room temperature**.

A room must have a duct path to a coil, or Calculate reports it (19.13).

### 19.4 Ducts and duct junctions

Ducts are drawn, selected, bent, split, moved and deleted **exactly like
pipes** (sections 4.3 and 7): the **Duct** tool in the palette works like the
Pipe tool, and clicking in the middle of a duct makes a **duct junction** and
splits the duct in two. A duct junction mixes and splits air exactly as a pipe
junction does with water.

- **Direction is not drawn in.** As with pipes, the engine finds the direction
  of the air (19.10). Ducts get ids `D1`, `D2`, and duct junctions `DJ1`,
  `DJ2`.
- **They never look like pipes.** A duct is a thick outline with a lighter
  centre, a duct junction is a square, and a duct is clearly wider than a pipe
  at every zoom. Where two ducts cross without joining, one of them is drawn
  with a break (clear background on both sides) so the two never look connected.
- **Ducts join air connectors only, pipes join water connectors only.** Each
  view shows only its own connectors, so you cannot mix them up. A **Direct
  load** coil has no air connectors and is **not shown in the Airside view at
  all**: not on the canvas and not in the **Coils (n)** tab.
- After Calculate, a duct carries a label `lb/hr · CFM · F` (L/s and °C in
  SI), and duct junctions carry mass flow and temperature. Duct arrows are not
  drawn in this release (19.17).

### 19.5 Coils in both views, and the two coil types

A coil is **one object with one id and one set of parameters**, but it has a
position in each view. You can place a coil in either view. It is placed in that
view only; in the other view it waits in the side panel's **Coils (n)** tab
until you drag it onto the canvas (V2.1.1-T8). The Airside tab lists Air side
coils only. The two positions are independent. The
Inspector shows the **same fields in both views.** Deleting a coil in either
view deletes it everywhere, together with its pipes **and** ducts; one Ctrl+Z
brings everything back.

In the Airside view an **Air side** coil shows two air connectors (in and out).
Its water connectors are not shown there.

A coil has a **Coil type**:

- **Air side** (every new coil starts as this): the rated coil. You give it a
  leaving-air temperature and nameplate (nominal) data. The air through it comes
  from the rooms. The engine finds the water flow, and the water dT becomes a
  **result**.
- **Direct load**: the simple coil. You type its load and design dT. A positive
  load adds heat to the water (the coil cools the air); a negative load takes
  heat from the water (the coil heats the air). Drawings from before v2 open
  with all coils as Direct load, and calculate with identical results.

Changing the coil type is one undo step.

- **To Air side:** the fields become the defaults of 19.6. The coil waits in the
  Airside **Coils (n)** tab until you place it.
- **To Direct load:** the load starts at -10,000 BTU/hr and the design dT at
  20 F. The coil disappears from the Airside view and **every duct end on it
  becomes an open end**. The ducts stay drawn, and Calculate reports the open
  ends until you reconnect them. Undo brings everything back.

### 19.6 Air side coil inputs: every field, its default and its meaning

An Air side coil is modelled on the dry-coil effectiveness-NTU model of the
LBNL Modelica Buildings Library (`DryCoilEffectivenessNTU`, steady state). You
describe the coil at one rated ("nominal") operating point, and the engine
derives how the coil behaves at other flows.

A new coil starts with the "New coil" values, which suit chilled water. There is
no separate heating set: for a hot-water coil, type your own values. The last
column has values you can use.

| Field (IP unit; SI in brackets) | Meaning | New coil | Example for heating |
|---|---|---|---|
| Leaving air temperature (F; °C) | The air temperature the coil must deliver (the supply-air setpoint). Rooms downstream are fed with it | 55 | 95 |
| Capacity (BTU/hr; kW) | Nominal condition: heat transferred at the rated point | 24,000 | 40,000 |
| Water flow (GPM; L/s) | Nominal condition: water flow at the rated point | 4.8 | 4 |
| Air flow (CFM; L/s) | Nominal condition: air flow at the rated point | 800 | 1,000 |
| Entering water temperature (F; °C) | Nominal condition: water temperature at the rated point | 44 | 180 |
| Entering air temperature (F; °C) | Nominal condition: air temperature at the rated point | 78 | 60 |
| Configuration | How water and air pass each other: Counter flow, Parallel flow, Cross flow both unmixed, Cross flow water mixed, Cross flow air mixed | Counter flow | Counter flow |
| **Advanced:** r_nominal | Ratio of the air-side to the water-side convective coefficient at the rated point (0 to 1) | 2/3 (0.667) | 2/3 |
| **Advanced:** n_w | Exponent of how the water-side coefficient changes with water flow (0 to 1) | 0.85 | 0.85 |
| **Advanced:** n_a | The same for the air side (0 to 1) | 0.8 | 0.8 |
| **Advanced:** Maximum water flow (GPM; L/s) | The most water the coil may use. **Empty** means 2 × the nominal Water flow, and it follows when you edit the nominal flow; a typed value stays put | empty (2 × 4.8 = 9.6 GPM) | empty (2 × 4 = 8 GPM) |

Notes in owner words:

- The five nominal values tell the engine how big the coil is. At exactly the
  nominal flows and temperatures the coil reproduces its nominal capacity.
- The engine refuses a nominal capacity the chosen configuration cannot
  physically give (the message quotes the most it could). The nominal entering
  water and entering air temperatures must differ.
- Whether the coil heats or cools follows from the calculated air temperatures.
  The Results show it as **Duty** (section 21.7).
- **Maximum water flow** must be above 0, and **at least the nominal Water
  flow** (the engine checks this: a value below it is reported on the coil as
  an `invalid_parameter` that says what to edit). There is no upper limit. **Far
  above 2 × the rated flow the engine is extrapolating beyond the rating
  data**, and the result is an optimistic capacity: type a large limit only
  when you mean it.
- In the Inspector, the empty field shows a grey placeholder such as
  "2 × nominal = 9.6 GPM" that follows the nominal Water flow field. Clearing
  the field puts the coil back on the default (empty is valid for this field
  only).
- **Mixed selections.** Several Direct load coils still edit together. A
  selection with an Air side coil in it shows "2 objects selected" and no
  fields: edit Air side coils one at a time.

### 19.7 How the calculation runs: air first, then water

Press **Calculate** (as before). The engine does the whole drawing in one call:

1. **Air first.** Every room finds its air flow, the ducts and duct junctions
   mix and split it, and each coil's air flow and **entering air temperature**
   (the mixed return air) come out. A coil fixes its leaving air temperature,
   so the air side does not depend on the water side.
2. **Then water, for the whole drawing.** Each Air side coil is a load whose
   water flow is the flow that makes its heat-exchanger model deliver exactly
   the heat its air needs, at the water temperature that reaches it. Because
   that temperature depends on the other coils and on mixing, the engine
   iterates (at most 50 passes, to a relative tolerance of 1e-10). If it does
   not settle it says so on the coil that was still changing, with
   `not_converged`, and returns no numbers.
3. **One answer.** Boilers, chillers, pipes, coils, rooms, ducts and duct
   junctions are all in the result. An Air side coil shows its water side
   (flow, in/out temperature, load, water dT) and its **air side** (air flow,
   entering and leaving air, **Effectiveness** and **UA**).

Direct load coils keep fixing their own flow as always. If an Air side coil and
a Direct load coil share one water stream, the Air side coil sets the flow and
the Direct load coil must agree with it within 0.5 %, or you get the v1
`flow_conflict`.

If there is any error, nothing is calculated: the status is invalid, only the
issues are shown and the result cards stay empty.

### 19.8 The maximum water flow limit and `coil_capacity_exceeded`

A coil cannot always reach its leaving-air setpoint. If it cannot even at its
**maximum water flow** (the field of 19.6, or 2 × nominal when empty) the engine
reports `coil_capacity_exceeded` on the coil. The message quotes the limit in
GPM, says whether it is the default or **set on the coil**, and says the air
temperature it *would* reach:

> Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) it can only
> heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise
> the supply water temperature, increase the nominal capacity or the maximum
> water flow, or lower the setpoint.

With a typed limit it reads, for example, "14.50 GPM (set on the coil)". What to
do: raise the supply water temperature, choose a bigger coil (nominal
capacity), raise the maximum water flow, or lower the setpoint. Walk-through
steps 14 to 16 show it. A related error is `coil_water_temp_unusable`: the
entering water cannot do the job at all (for example chilled water at 58 F for
a 55 F leaving air).

### 19.9 Rooms in series (transfer air) and the three airflow modes

The return air of one room may be ducted straight to the supply of another,
with no coil between them ("transfer air"). Every room in one duct stream
carries the **same air mass flow**. The **airflow mode** says what each room
does about that:

| Mode | Use it for | What the room does |
|---|---|---|
| **Calculated** (default) | a room that sets its own air from its load | needs the flow that brings its return air to its setpoint (as in 19.3) |
| **User airflow** | a room whose airflow you know | uses the airflow you type (CFM at **its own supply-air temperature**) and applies its load to that air. Its return air is the resulting room temperature |
| **Transfer** | a room that just takes the air another room sends it | has no flow of its own: it carries whatever its duct stream carries and applies its load to that air. No Airflow field. It can never cause a flow mismatch |

Rules, in plain words:

- **The first Calculated or User airflow room of a stream sets its flow.** Later
  ones in the same stream must **match it within 0.5 CFM**, measured at the
  later room's own supply-air temperature. Otherwise **both** rooms get a
  `flow_conflict` that names the other. The later room's message quotes the
  airflow that would match. Fix it by setting the later room to **Transfer**,
  or to User airflow at the quoted value, or by giving the difference another
  path (for example a bypass duct).
- **The same CFM is not the same flow.** User airflow is CFM at the room's *own*
  supply-air temperature, so 1,313 CFM typed on a room fed with 72 F air is the
  same air as 1,270.6 CFM at a coil's 55 F. Typing one CFM number on every room
  of a stream will often give the mismatch error; use the number the message
  quotes.
- **Switching a room to User airflow starts with an empty Airflow field** (it is
  never pre-filled from an old result). A User airflow room with no airflow is
  an `invalid_parameter`: "it is set to User airflow but has no airflow. Enter
  its airflow, or set it to Calculated or Transfer."
- **A stream needs at least one Calculated or User airflow room**, unless the
  junction balance sets its flow from rooms in other branches (for example a
  Transfer room on a common return is fine). A duct loop or branch whose rooms
  are **all** Transfer has nothing that sets its flow, and every such room gets
  a `flow_undetermined` error.
- **The 0.5 °F setpoint warning.** A room whose resulting temperature misses its
  setpoint by more than **0.5 °F (0.28 K)** gets the warning
  `room_setpoint_missed`. The numbers are still shown, the room is outlined in
  amber and the warning is in the Issues tab. Which rooms can get it: a User
  airflow room, a Transfer room, and a **Calculated room that only follows
  another room's flow** (its flow matches within 0.5 CFM, so it can miss a
  little, and on a very small stream it can miss by more than 0.5 °F). A
  Calculated room that sets its stream's flow never gets it.
- **A Calculated room after Transfer rooms.** The engine solves the Transfer
  rooms just before a Calculated room together with it in one energy balance,
  so the pair never diverges. The errors for this case read "no airflow can
  bring it there" and name the Transfer rooms.
- **Rooms in parallel** work as before, and a User airflow room in a branch
  fixes that branch's flow.
- **Reverse flow** (19.10): a Transfer room on a branch is fine while the real
  flow runs forward through it. If another room asks for more air than reaches
  it, the shortfall would have to be pulled backwards through a room or coil,
  and that is an error with an example in 19.13.

### 19.10 How directions are decided

You never draw a direction; the engine decides which way every pipe and duct
carries its fluid. The owner's principle (SPEC R19.4, "general network logic")
is that this is done **one way for everything**: water or air, boiler or room.
Each component only declares what it does to the stream through it: *it fixes a
flow* (a coil, a Calculated or User airflow room), *it fixes a temperature* (a
boiler, a chiller, a coil's air outlet), *it adds or removes heat and takes
whatever flows* (a Transfer room), or *it brings its outlet to a fixed state*.
The solver never has a special case for "this component" or "this medium" and
does not care where in a loop a heat source or sink sits; a new kind of
component later just declares its role.

In practice, in three steps:

1. **A first guess of every flow.** The engine first guesses how much each coil
   or room needs, *at its own supply temperature*: its own flow rule applied to
   the temperature it would be fed with first. This guess is only used to pick a
   direction for a cross pipe, branch or duct that has nothing in it. Example
   from the water side: with a boiler at 180 F, coils of 60,000 and 40,000
   BTU/hr at dT 20 F and one of 80,000 BTU/hr at dT 40 F, and a free pipe
   between the supply and return mains, loads that only *look* balanced (40,000
   at dT 20 against 80,000 at dT 40) do not cancel, and the drawing solves like
   v1. Where two guesses cancel **exactly** (for example 40,000 at dT 20 against
   another 40,000 at dT 20) on a pipe or duct with nothing to fix its flow, that
   pipe or duct gets `zero_flow`. That is an input mistake: it means the
   drawing does not say where the water or air should go.
2. **Real flows decide the direction.** Every branch with a boiler, chiller,
   coil outlet or Transfer room in it is judged on the **real flows** the
   iteration finds, never on the first guess alone.
3. **Reverse flow is always an error in Phase 1** (SPEC R19.5). The engine can
   represent a flow that runs against a component's in-to-out sense, but in a
   closed loop that is physically impossible, so it is reported with the
   component, the real flow in lb/hr and the junction that forces it. The
   standard example is a room in series that asks for more air than all the air
   coming through the rooms before it: it would pull air backwards through the
   return stream (19.13, RC-V17). **An allow/disallow setting for reverse flow
   is planned for v2 Phase 2** (relief openings can let air run backwards for
   real). It will be a user setting: disallowed, reverse flow stays an error as
   now; allowed, the engine solves it and flags it as an abnormal condition
   with a clear warning. The Phase 1 engine was built so as not to prevent it.

**One honest limit of step 2:** the direction of a branch with a boiler,
chiller, coil outlet or Transfer room is judged on the first calculation pass
that shows it backwards (V2.1-T16 was dropped by the owner after its spike, so
this stays). A branch that runs forward once the flows settle but backwards on
the very first guess therefore gets `reverse_flow`, although the drawing is
fine. It is listed with its example in 19.17 (RC-V19).

### 19.11 Typed fields, ids, files and migration

- **Every Inspector field commits on Enter or blur, and Esc reverts it.** This is
  section 4.2's rule for the new fields too (room fields, Airflow, the Air side
  fields, Advanced and Maximum water flow). Typing changes only a draft: the
  drawing and the undo history stay as they were until you press **Enter** or
  leave the field, and then the final value is **one** undo step. **Esc** puts
  the stored value back. An invalid draft is never stored, shows its message
  under the field and keeps **Calculate** greyed out. Selects (Type, Airflow
  mode, Coil type, Configuration) apply at once. Typing `1250` in Airflow
  therefore never stores 1, 12 or 125 on the way.
- **Ids.** The app always writes valid ids (a letter, then letters, digits, `_`
  or `-`, at most 64 characters: `R1`, `DJ2`, `D3`, `C1`). A hand-edited file
  whose id breaks that pattern is **refused on open** with a message such as
  "The drawing does not match the file format at /components/0/id: must match
  pattern ...", and the engine refuses it too (`schema_violation`, HTTP 422).
- **Old drawings.** A drawing saved before v2 (version 1 or 2) still opens. Its
  coils become Direct load coils, so its Airside view is empty. It calculates
  with results identical to before. The next save writes version 4. A version 4
  file cannot be opened by an older build. Section 21.8 has the details.
- **Files and saved data** work as in section 9. A drawing without any room,
  duct or Air side coil is calculated exactly as before.

### 19.12 Units

Everything is **stored in IP**; SI is display and typing only (section 17.7).
The new quantities:

| Quantity | IP (stored) | SI (shown and typed) | Exact conversion |
|---|---|---|---|
| Air volumetric flow | CFM | L/s | L/s = CFM × 0.4719474432 |
| Air mass flow | lb/hr | kg/s | as for water |
| Coil UA | BTU/hr·F | W/K | W/K = BTU/hr·F × 0.527527926 |
| Effectiveness, r_nominal, n_w, n_a | plain number | plain number | none |

Examples: 1,000 CFM is 471.947 L/s; 1,000 BTU/hr·F is 527.528 W/K. The
nominal Water flow and Maximum water flow use GPM / L/s as for any water flow.
Issue messages from the engine are shown with converted numbers in SI, with
temperature **differences** converted as differences (for example "within 0.1
F" becomes "within 0.1 K", never an absolute temperature).

### 19.13 Every new error and warning, and what to do

All messages name the object, say what is wrong and what to change. They show
in the **Issues** tab, as a red outline (errors) or amber outline (warnings) on
the object, and in the Inspector. Codes are in `docs/SCHEMA.md` 8.3. With any
error, no numbers are shown.

| What you see (code) | When | What to do |
|---|---|---|
| `setpoint_wrong_side`, on a **room** | A room with a positive load whose supply air is not colder than its setpoint (negative load: not warmer). In series: the supply air is the return air of the room before it | Change the setpoints or the sign of the load, or set this room to Transfer or User airflow. The text names the upstream room |
| `room_dt_too_small` | A Calculated room's setpoint is within 0.1 F of its supply air, so it would need an enormous flow | Move the setpoint or the supply temperature at least 0.1 F apart |
| `coil_capacity_exceeded` | The coil cannot reach its setpoint even at its maximum water flow (19.8) | Raise the supply water temperature, nominal capacity or maximum water flow, or lower the setpoint |
| `coil_water_temp_unusable` | The entering water cannot do the job: not warmer (heating) or not colder (cooling) than the setpoint | Change the water temperature, or the setpoint. It names the sources upstream |
| `coil_no_air_flow` | No duct on the coil's air connectors, or no room on its air loop | Duct its `out` port to a room and the room back to its `in` port |
| `no_source` on a room, duct or duct junction | A room or duct in a part of the Airside drawing with no Air side coil | Connect it with ducts to a coil's air connectors |
| `invalid_port` | A hand-edited file has a duct on a Direct load coil (no air connectors), or a pipe on a room. You cannot draw this in the app | Switch the coil to Air side, or end the duct elsewhere |
| `airside_coils_in_series` | Two or more Air side coils share one water stream | Put them in parallel (this is a Phase 1 limit, 19.17) |
| `flow_conflict`, on rooms | Rooms in series set air flows more than 0.5 CFM apart (19.9). One error on each room involved | Set the later room to Transfer, or User airflow at the quoted CFM, or add a bypass duct |
| `flow_undetermined`, on Transfer rooms | Nothing sets the flow of their stream (19.9) | Set this room or another one in series with it to Calculated or User airflow |
| `reverse_flow` | A stream would have to run backwards (19.10) | See the example below |
| `zero_flow` | Flows cancel exactly on a pipe or duct that nothing else fixes (19.10) | Change a load so they differ, or connect the branch differently |
| `invalid_parameter` | A field is out of its rule: User airflow with no airflow, airflow at or below 0, maximum water flow below the nominal flow, a nominal capacity the configuration cannot give, equal nominal water and air temperatures, a room load of zero in Calculated mode | The message names the field and the limit |
| `not_converged` | The water iteration did not settle in 50 passes (a mixing loop through Air side coils) | The message names the coil; simplify the loop |
| `schema_violation` | A hand-edited file with a bad id or an unknown field | Fix the file (19.11) |
| `pipe_open_end` | A duct or pipe end is on nothing, for example after switching a coil to Direct load | Reconnect the end, or delete the duct |
| `room_setpoint_missed` (**warning**) | The room misses its setpoint by more than 0.5 F (19.9). Numbers are shown | Raise the airflow (or lower it, as the message says) or change the supply air temperature |

**The reverse-flow example (RC-V17).** `schema/examples/v3/engine-invalid/rc-v17-room-pulls-air-backwards.json`
is one coil feeding rooms R1 and R2 in parallel, with a Transfer room R3 on a
common return. R1 gets 4,994 lb/hr from the coil, and R2 now needs 6,243
lb/hr. The extra 1,249 lb/hr could only come *backwards* through R3, so
Calculate reports `reverse_flow` on the two ducts either side of R3 (D6 and D7):

> Duct D6: the real flows need 1248.549 lb/hr to run backwards through Room R3
> (out port to in port). At duct junction DJ2, where this duct's stream starts,
> the other ducts take 6242.744 lb/hr out but bring only 4994.195 lb/hr in, and
> the difference can only come back through this stream. Reverse flow through a
> component is not allowed: lower the flow taken out at DJ2, or give DJ2 another
> supply.

The drawing is connected correctly; the loads ask for impossible airflow.
**What to change:** lower R2's load (with 16,000 instead of 30,000 BTU/hr, which
is `schema/examples/v3/valid/rc-v16-transfer-branch-forward.json`, R3 carries 1,665 lb/hr forward
and the drawing solves), or give DJ2 another supply. Reconnecting R3 does not
help.

### 19.14 Attribution: where the notice is

The Air side coil is a port of equations from the **Modelica Buildings Library**
(Lawrence Berkeley National Laboratory, version 14.0.0, BSD licence) and the
air constants of the Modelica Standard Library 4.1.0. fluid does not run
Modelica and contains no Modelica source file. The required licence notices are
in **`THIRD_PARTY_NOTICES.md` in the repo root** (the full licence text, the
files used and a statement of what is ported). `README.md` points to it from
its licence section, and the top of `engine/src/drycoil.rs` and
`engine/src/air.rs` name the library, the version and the licence, with a "Port
of ..." comment on every ported function. The air properties are dry air at
101,325 Pa as in `Buildings.Media.Air` (ideal-gas density, constant cp, sensible
only; humidity is ignored).

### 19.15 The owner's answers

**The four SPEC open questions** (review of 2026-12-07):

| # | Question | Answer |
|---|---|---|
| 1 | Default coil type for new coils | **Air side** since Phase 1.1 (your decision of 2026-12-11; it replaces the first answer). A new coil shows "no air flow" until its air side is drawn. Changing the type is one Inspector change |
| 2 | Maximum water flow for "cannot reach setpoint" | **A settable maximum on each Air side coil, default 2 × the nominal water flow** (19.6, 19.8). It must be above 0 and at least the nominal flow |
| 3 | Reference data | **Hand calculation from the Modelica v14.0.0 equations** (`docs/reference/airside_ref.py`), with water properties from IAPWS97, independent of the engine. If you can run Modelica later, send its output and a follow-up task adds it to the tests (expect up to about 0.4 % difference from Modelica's constant water cp) |
| 4 | Duct junctions | **The existing junction type in its own array** (`duct_nodes`), with ducts as pipes in `ducts` |

**Rooms in series and directions** (2026-12-08):

| Question | Answer |
|---|---|
| Q-V2.1-10: how close must two flows in series be? | **0.5 CFM**, measured at the downstream room's supply-air temperature, and the message quotes the airflow that would match |
| Q-V2.1-11: the setpoint warning threshold | **0.5 °F (0.28 K)** |
| Q-V2.1-12: a room that just takes the flow it is given | **Yes: the Transfer mode** |
| Q-V2.1-13: pre-fill the Airflow when switching to User airflow? | **No.** The field starts empty |
| Q-V2.1-14: proxies that cancel exactly | **One rule for every load: its own flow at its seed temperature** (19.10). Zero stays an error (`zero_flow`) |
| Q-V2.1-15 and 16: directions judged at convergence | The first design was **dropped after its spike** (it failed on the RC-V19 case). A redesign (**V2.1-T18**) also failed its spike and is **parked** (your decision of 2026-12-11); RC-V19 stays a known limit (19.17) |

Also decided: typed fields commit on Enter or blur (19.11); the engine checks
ids against the schema pattern (19.11); the blanket owner approval of
2026-12-08 covered the v2 Phase 1 engine tasks.

### 19.16 Walk-through: follow it on a fresh clone

Start the engine and the UI as in section 3 (19.1) and open the app in your
browser. Keep the **Issues** tab handy. **Open file…** always asks to replace
the current drawing: click OK. Numbers in the steps are with Unit system **IP**
and the standard Decimal places (section 17.4); if you changed a preference,
press **Reset to defaults** first. After you edit a drawing, results vanish:
press **Calculate** again when a step says so.

#### Part A: a finished drawing, in both views

1. **Open** `schema/examples/v3/valid/rc-s.json`. *Expected:* the **Water**
   button is pressed. You see chiller `CH1`, two coils `C1` ("AHU-1 CW coil")
   and `C2` ("AHU-2 CW coil") and their pipes. No room, no duct.
2. Click **Calculate**. *Expected:* the status says `Calculated`, the Issues tab
   is empty. Coil `C1` shows `3,334 lb/hr`, `6.66 GPM` and `44.0 → 54.8 F`; the
   chiller `CH1` shows `5,229 lb/hr`, which is `C1` plus `C2`.
3. Click **Airside**. *Expected:* the chiller and the pipes are gone. The
   palette now reads **Room**, **Coil**, **Duct junction**, **Duct**. You see three rooms
   (`R1` "Office", `R2` "Conference", `R3` "Lab"), duct junctions, ducts as thick
   outlined lines, and both coils with two markers each. Room `R1` shows
   `4,994 lb/hr`, `1,080 CFM` and `55.0 → 75.0 F`. Coil `C1` shows
   `7,932 lb/hr`, `1,778 CFM` and `73.9 → 55.0 F` (air in → air out). Duct `D2`
   is labelled `4,994 lb/hr · 1,080 CFM · 55.0 F`.
   Every coil and room card ends with `Duty: Cooling`.
4. Click coil `C1`. *Expected:* the Inspector's Results start with
   **Duty: Cooling** and then show three groups:
   **Air side** (Air mass flow, Air flow, Entering air, Leaving air, Load),
   **Water side** (with Water dT `10.8 F`) and **Coil** (Effectiveness `0.632`,
   UA `2,451 BTU/hr·F`). Click **Water**, then `C1` again: the same fields and
   values.
5. **SI.** Open Preferences (section 17.3), set **Unit system** to SI, close it.
   *Expected* in the Airside view: `R1` shows `0.629 kg/s`, `509.7 L/s` and
   `12.8 → 23.9 °C`. Click `C1`: UA shows `1,292.8 W/K` and Water dT `6.0 K`.
   Set Unit system back to IP.
6. **Typed fields.** In the Airside view click the middle of `R1`. In **Sensible load**, select
   all and type `30000` but do **not** press Enter. *Expected:* nothing else
   changes (the drawing's undo history is untouched). Press **Esc**: the field
   goes back to `24000`. Type `30000` again and press **Enter**. Click the
   **Inspector** tab (outside any field), then press **Ctrl+Z** (Cmd+Z on a
   Mac). *Expected:* the load is `24000` again, as one undo step.

#### Part B: rooms in series and the airflow modes

7. **Open** `schema/examples/v3/valid/rc-v1-series-pair.json`, click
   **Airside**, click **Calculate**. *Expected:* no issues. This is a coil with
   rooms `R1` and `R2` in series. `R1` shows `5,876 lb/hr`, `1,271 CFM` and
   `55.0 → 72.0 F`; `R2` shows `5,876 lb/hr` (the same air), `1,313 CFM` and
   `72.0 → 74.8 F`. If `R2` is hidden behind the side panel, zoom out with the
   mouse wheel first. Click `R2`: **Airflow mode** is User airflow, **Airflow** is
   `1313`, and its Results show **Airflow mode** User airflow and **Room
   temperature** `74.8 F`.
8. **Make the flows disagree.** With `R2` selected, set **Airflow** to `1250`
   and press Enter. Click **Calculate**. *Expected:* the status says the
   drawing is invalid, both rooms have a red outline, and the Issues tab lists
   two `flow_conflict` errors. `R2`'s message reads "Room R2: it is in series
   with Room R1 (transfer air), so both carry the same air. Room R1 sets 5875.5
   lb/hr, which is 1312.6 CFM at this room's 72.0 F supply air, but this room's
   airflow of 1250.0 CFM is 5595.3 lb/hr. Flows in series must match: set this
   room's airflow to 1312.6 CFM, set it to Transfer, or give the difference
   another path, such as a bypass duct." Note that `1313` was accepted in
   step 7 because it is within 0.5 CFM of 1312.6.
9. **Transfer.** Set **Airflow mode** of `R2` to **Transfer**. *Expected:* the
   Airflow field disappears and a hint says the room takes the airflow of its
   duct stream. Click **Calculate**. *Expected:* no issues; `R2` shows
   `72.0 → 74.8 F`, its Results show Airflow mode Transfer and Room temperature
   `74.8 F`. The Transfer room can never conflict.
10. **The setpoint warning.** Open `schema/examples/v3/valid/rc-v4-setpoint-miss.json`,
    click **Airside**, **Calculate**. *Expected:* the status is `Calculated`
    (numbers are shown), room `R2` has an **amber** outline, and the Issues tab
    lists one warning: "Room R2: with its airflow of 1313.0 CFM it reaches 76.3
    F, not its 75.0 F setpoint. To reach the setpoint, raise its airflow or
    lower the supply air temperature." Click `R2`: Room temperature `76.3 F`.
11. **A stream nothing sets.** Open
    `schema/examples/v3/engine-invalid/rc-v12-all-transfer-ring.json`, click
    **Airside**, **Calculate**. *Expected:* invalid, with two `flow_undetermined`
    errors, one on `R1` and one on `R2`; the `R1` message reads "Room R1: it is in Transfer
    mode, so it takes the air of its duct stream, but no room in Calculated or
    User airflow mode sets the flow of that stream. Set this room, or another
    room in series with it, to Calculated or User airflow." (The `R2` message is the same but starts
    "Room R2:".) Select `R1`, set
    **Airflow mode** to **Calculated**, press **Calculate**: it solves (a Calculated
    room sets the flow; `R2` stays Transfer).

#### Part C: reverse flow

12. **Open** `schema/examples/v3/engine-invalid/rc-v17-room-pulls-air-backwards.json`,
    click **Airside**, **Calculate**. *Expected:* invalid, with two `reverse_flow`
    errors, on ducts `D6` and `D7`, each naming Room R3. `D6` reads "Duct D6: the
    real flows need 1248.549 lb/hr to run backwards through Room R3 (out port to
    in port). At duct junction DJ2, where this duct's stream starts, the other
    ducts take 6242.744 lb/hr out but bring only 4994.195 lb/hr in, and the
    difference can only come back through this stream. Reverse flow through a
    component is not allowed: lower the flow taken out at DJ2, or give DJ2
    another supply."
13. Click room `R2` ("Conference", load 30,000), set **Sensible load** to `16000`,
    press Enter, and **Calculate**. *Expected:* no issues. Room `R3` (the
    Transfer room, "Corridor") shows `1,665 lb/hr` forward and `65.0 → 67.5 F`.
    The same drawing now solves because less air is asked of the junction.

#### Part D: the coil limit and the maximum water flow

14. **Open** `schema/examples/v3/engine-invalid/rc-k-capacity-exceeded.json`
    (a heating Air side coil on a 170 F boiler, leaving air 120 F) and click
    **Calculate**. *Expected:* invalid, one `coil_capacity_exceeded` on `C1`, and
    the Issues tab reads the message quoted in 19.8: "…maximum water flow of 20.00
    GPM (2 × nominal) it can only heat the air to 116.1 F, short of its 120.0 F
    leaving air temperature…".
15. In the **Water** view click coil `C1`, set **Leaving air temperature** to
    `110` and press Enter. Click **Calculate**. *Expected:* it solves: `C1` shows
    `7,218 lb/hr`, `14.80 GPM` and `170.0 → 156.7 F`. Select `C1` in the
    **Airside** view: Results show Effectiveness `0.429`.
16. Click `C1`, open **Advanced**. The **Maximum water flow** field is empty with
    the grey placeholder `2 × nominal = 20 GPM`. Type `14.5`, press Enter,
    **Calculate**. *Expected:* invalid, `coil_capacity_exceeded` again, now reading
    "…maximum water flow of 14.50 GPM (set on the coil) it can only heat the air
    to 109.7 F, short of its 110.0 F leaving air temperature…". Select the field,
    clear it, press Enter (the placeholder is back) and **Calculate**: it solves
    again as in step 15.

#### Part E: build an Airside drawing yourself

17. **Open** `schema/examples/v3/valid/water-only.json`: boiler `B1` ("Boiler 1")
    at the left, coil `C1` ("AHU-1 HW coil", Load `-60000`, Direct load)
    at the right, two pipes. Click **Airside**: the canvas is empty and the last
    tab reads **Coils (0)**, because a Direct load coil is not shown there.
    Click **Water**.
18. Click `C1`. In the Inspector set **Coil type** to **Air side**. *Expected:* the
    Direct load fields are replaced by the Air side fields with the new-coil
    values of 19.6 (**Leaving air temperature** `55`, and so on). This is a
    hot-water coil, so type these values and press **Enter** after each:
    Leaving air temperature `95`, Capacity `40000`, Water flow `4`, Air flow
    `1000`, Entering water temperature `180`, Entering air temperature `60`.
19. Click **Airside**, then the **Coils (1)** tab. Drag `C1` from the list onto
    the canvas, near the left. *Expected:* `C1` appears with an `in` marker on
    its left and an `out` marker on its right, and the tab reads **Coils (0)**.
    Click **Room** in the palette,
    then click on the grid **14 squares to the right of `C1`'s centre, same
    row**. A box "Room" named `R1` appears and is selected. Click the
    **Inspector** tab. Set **Sensible load** to `-20000` (Enter; the minus sign
    means the room loses heat) and **Room setpoint** to `70` (Enter).
    **Airflow mode** stays Calculated.
20. Click **Duct** in the palette. Draw, as in section 4.3 (counting squares from
    `C1`'s centre, right is +x, down is +y; "empty (x, y)" means click the grid
    crossing at that spot to add a bend):

    | Duct | Clicks, in order |
    |---|---|
    | 1 `D1` | `C1` **out** marker, then `R1` **in** marker |
    | 2 `D2` | `R1` **out** marker, then empty (16, 5), empty (-4, 5), empty (-4, 0), then `C1` **in** marker |

    Press **Esc** once to turn the Duct tool off. Open the **JSON** tab:
    `rooms` holds `R1`, `ducts` holds `D1` (`C1` `out` to `R1` `in`) and `D2`
    (`R1` `out` to `C1` `in`).
21. Click **Calculate**. *Expected:* `Calculated`, no issues. In the Airside view
    `R1` shows `3,329 lb/hr`, `776 CFM` and `95.0 → 70.0 F`, `C1` shows
    `3,329 lb/hr`, `741 CFM` and `70.0 → 95.0 F`; duct `D1` is labelled
    `3,329 lb/hr · 776 CFM · 95.0 F` and `D2` `3,329 lb/hr · 741 CFM · 70.0 F`.
    Click **Water**: `C1` shows `645 lb/hr`, `1.33 GPM` and `180.0 → 149.0 F`,
    and `B1` shows the same `645 lb/hr`. Click `C1`: Water dT `31.0 F`,
    Effectiveness `0.281`, UA `244 BTU/hr·F`. The air flow is the 20,000 BTU/hr
    room load divided by (cp × 25 F), and the engine found the 1.33 GPM of water
    that makes the coil deliver it.
22. **One history, two views.** In the Airside view place a second **Room**
    anywhere (`R2`). Click **Water**, click an empty spot of the canvas, press
    **Ctrl+Z**. Click **Airside**: `R2` is gone. Press **Ctrl+Shift+Z**: it is
    back. Switching views by itself never added an undo step. Finally click
    `R2` and press **Delete** to remove it again, so the drawing is the one of
    step 21 (an unconnected room would make Calculate report errors).
23. **Delete everywhere.** In the Airside view click `C1` and press **Delete**
    (accept the confirmation if one appears). *Expected:* the coil and its two
    ducts are gone; click **Water**: the coil and both pipes are gone too. Press
    **Ctrl+Z**: coil, pipes and ducts are all back.
24. (Optional) **Save to file**, then **New drawing** and **Open file…** the
    saved `fluid-drawing.json`: the drawing is identical, and Calculate gives
    the numbers of step 21.

### 19.17 Limitations (v2 Phase 1)

- **Sensible heat only.** No latent load, humidity, condensation or wet coils
  (v2 Phase 2). Air is dry air at sea-level pressure.
- **No outside air, relief air or economizers** (v2 Phase 2). Every room's air
  returns to a coil (100 % return air). Fans, duct pressure drop, duct sizing,
  dampers and controls beyond the fixed setpoints are not modelled. Rooms are
  single well-mixed volumes (no envelope, internal gains or several setpoints).
  Steady state only.
- **Air side coils cannot be in series on the water side.** Two or more in one
  water stream give `airside_coils_in_series` on each; put them in parallel. An
  Air side coil in series with a Direct load coil follows the v1 rule and usually
  gives `flow_conflict`.
- **Undo of the hidden view's edits (19.2).** One undo history covers both
  views, so Ctrl+Z can undo an edit made in the view you are not looking at.
  Check the other view after an undo.
- **Pasting into the other view places coils only** (section 21.6).
- **Maximum water flow far above nominal.** There is no upper limit. Far above 2
  × the rated flow the engine extrapolates beyond the rating data and the
  capacity it reports is optimistic (19.6). No warning is shown.
- **Slow water loops.** The water iteration stops after 50 passes. A mixing loop
  in which the water entering an Air side coil depends on that coil's own flow
  can settle slowly and end as `not_converged`, naming the coil, although it
  would solve with more passes.
- **Duct arrows are not drawn.** Ducts carry a label with the flow, but no flow
  arrow in this release.
- **Reverse flow is always an error.** An allow/disallow setting is planned for
  v2 Phase 2 (19.10).
- **RC-V19: a branch that is forward when settled but backwards on the first
  guess is refused.** (The "transient reversal". The first attempt V2.1-T16 was
  dropped, and the redesign V2.1-T18 is parked, both by your decision. Phase 1.1
  did not change this.) Example: a coil
  feeds rooms `R1` (cooling, 12,000 BTU/hr, 65 F) and a Transfer room `R3`
  (cooling, 2,000 BTU/hr, 62 F) in parallel; both feed a Calculated room `R2`
  (cooling, 16,000 BTU/hr, 75 F) on a common return that goes back to the coil
  (coil leaving air 55 F). Settled, `R1` carries 4,994 lb/hr, `R2` carries 6,243
  lb/hr, and so `R3`'s branch carries **1,249 lb/hr forward**, which is a valid,
  ordinary drawing. But the engine's very first guess is made at the 55 F coil
  setpoint, where `R2` seems to need only 3,329 lb/hr (less than `R1`), so it
  sees `R3`'s branch running backwards and reports `reverse_flow` on the ducts
  either side of `R3` (the numbers in the message are those of the first guess:
  1,664.732 lb/hr). **If you get a `reverse_flow` on a branch you believe is
  fine, this is the known cause.** The drawing itself is not wrong; the engine's
  first guess is. The same family also
  contains some forward drawings
  that a transient room check refuses (`setpoint_wrong_side`,
  `room_dt_too_small`) and some that report `not_converged` on the first
  attempt. They are recorded with a 576-drawing sweep in
  `docs/tasks/t_caef2464/sweep/` for V2.1-T18. Drawings that really run
  backwards always give `reverse_flow`; none is accepted by mistake.
- **A friendlier file-open message for a bad id** (naming the object) is not
  built; the message quotes the file path of the id (19.11).
- **Not tested by a person here:** real equipment data beyond the plan's
  reference cases, and an independent Modelica reference run (19.15, item 3).

---

## 20. v2 Phase 1 traceability: R19 to R24 and V2.1-1 to V2.1-10

Each requirement and criterion (SPEC.md, "v2 Phase 1: air side (sensible
only)"; plan in `docs/PLAN.md` Part 6, task cards V2.1-T1 to V2.1-T17) maps to
automated tests and to the tester's folders, as in sections 16 and 18. All
paths are from the repo root. Engine tests are in `engine/tests/`, HTTP tests
in `api/tests/`, UI tests in `ui/src/`. Function names are the Rust test names.
The "Manual step here" column points to the sections and walk-through steps
(19.16) above. Each per-task folder under `docs/tasks/` holds `TEST_HANDOFF.md`
(the tester cases), `TEST_REPORT.md` (the results) and `OWNER_GUIDE.md` (the
manual steps); folders with screenshots or scripts say so.

**Task cards and folders.**

| Task | What it built | Folder under `docs/tasks/` |
|---|---|---|
| V2.1-T1 | Golden results for every v1/v2 fixture | `t_4430203f/` |
| V2.1-T2 | Air medium (properties, CFM) | `t_ad3f9de4/` |
| V2.1-T3 | The dry-coil port, attribution (owner-approved notice) | `t_37539e86/` |
| V2.1-T4 | Contract v3: schemas, model, codes (and fix round 1) | `t_e22bcc23/`, `t_f7d31d89/` |
| V2.1-T5 | Medium-neutral network core (refactor) | `t_c055fafc/` |
| V2.1-T6 | Air network: rooms and coil air outlets | `t_d0553729/` |
| V2.1-T7 | Coupled air and water solve, Air side coil results | `t_f02ec718/` |
| V2.1-T8 | UI contract v3, migration, storage | `t_707c5df2/` |
| V2.1-T9 | Water and Airside views | `t_7d8c0e48/` (screenshots) |
| V2.1-T10 | Airside canvas: rooms, coil air ports, ducts | `t_142de9c2/` (`airside-demo.json`, screenshots) |
| V2.1-T11 | Inspector: rooms, coil type, Air side fields | `t_4481dc44/` (screenshots) |
| V2.1-T12 | Results: rooms, ducts, Air side coils, SI | `t_aaf43a81/` (screenshots) |
| V2.1-T14 | Engine id pattern check | `t_cd6e3e75/` |
| V2.1-T15 | Rooms in series and the room airflow modes | `t_b2c32b98/` |
| V2.1-T16 | **Dropped after its spike** (owner, 2026-12-08). Evidence of the 576-drawing sweep for its follow-up V2.1-T18 | `t_caef2464/sweep/` |
| V2.1-T17 | The general orientation proxy | `t_d8eac87e/` |
| Inspector commit on Enter or blur (48.7; Phase 3.2 follow-up) | `ui/src/inspector/commitOnEnterBlur.test.tsx` | `t_67a784a1/` |

### 20.1 Requirements R19 to R24

| SPEC | Requirement | Automated tests | Tester steps (folders) | Manual step here |
|---|---|---|---|---|
| R19.1 | One network engine for both media; the medium supplies properties only | `engine/tests/net_core.rs` (`every_valid_v1_fixture_gives_the_same_graph_and_result_through_net`, `air_network_mass_and_energy_balance_match_the_hand_calculation`, `water_is_called_only_from_medium_rs`); `engine/tests/airside_network.rs` (`there_is_no_air_specific_copy_of_the_solver`, `the_air_solve_gives_what_flow_solve_flows_and_solve_thermal_give_on_the_same_network`); `engine/tests/coupled.rs` (`the_water_solve_of_a_drawing_runs_through_the_shared_network_loop`) | V2.1-T5 `t_c055fafc/`; V2.1-T6 `t_d0553729/` | 19.7 |
| R19.2 | Air properties (`Buildings.Media.Air` as dry air), constants and range documented | `engine/tests/air.rs` (`rc_p_air_reference_values`, `constants_match_plan`, `range_edges`, `cfm_example`); `engine/tests/air_tester.rs`; `engine/tests/air_tester_r1.rs` | V2.1-T2 `t_ad3f9de4/` | 19.14, 19.12 |
| R19.3 | Roles: coil air outlet = source; Calculated and User airflow rooms fix a flow; Transfer rooms take the stream's; duct junctions mix | `engine/tests/net_core.rs` (`role_helpers_cover_every_component_kind`, `a_room_is_a_load_for_the_flow_solver`); `engine/tests/airside_network.rs`; `engine/tests/series_rooms.rs` | V2.1-T5, T6, T15 | 19.3, 19.9, 19.10 |
| R19.4 | General logic, no one-off cases: stream classes and directions by role, one orientation proxy for every load (owner principle) | `engine/tests/series_rooms.rs` (`the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium`, `the_order_of_the_records_changes_neither_the_numbers_nor_the_issues`); `engine/tests/proxy_rule.rs` (`no_proxy_formula_per_kind_is_left`, `example_r_solves_as_in_v1_with_no_re_orientation`, `r0_stays_zero_flow_on_x_only`, `r_with_x_replaced_by_a_boiler_solves_and_b2_carries_xs_flow`, `rc_v20_equal_room_loads_solves_with_one_warning`, `r_and_r_with_b2_do_not_depend_on_the_order_or_the_ends`); `engine/tests/t17_ring_tester.rs`; `engine/tests/coupled.rs` (`the_loop_code_does_not_name_the_rated_coil`, `the_rated_flow_rule_lives_once_in_the_flow_rule_and_stage_3_uses_the_seed_function`); `engine/tests/golden.rs` (unchanged goldens) | V2.1-T15 `t_b2c32b98/`; V2.1-T17 `t_d8eac87e/` (live binary `api/tests/t17_live_binary_tester.rs`) | 19.10 |
| R19.5 | Directions from the real flows; reverse flow is always an error in Phase 1 (an allow/disallow setting is planned for v2 Phase 2); RC-V19 is a known limitation (T16 dropped) | `engine/tests/series_rooms.rs` (`rc_v16_a_transfer_branch_the_junction_balance_sets_is_forward_and_ok`, `rc_v17_a_room_that_asks_for_more_air_than_reaches_it_is_one_reverse_flow_text`, `a_reverse_flow_is_reported_on_the_real_flows_in_every_record_order`, `a_water_source_stream_with_a_negative_proxy_and_a_positive_real_flow_solves`, `a_reversed_water_source_stream_gets_the_one_reverse_flow_text`); `engine/tests/direction.rs`; RC-V19 is **not** pinned by any test; its sweep evidence is `docs/tasks/t_caef2464/sweep/` | V2.1-T15 `t_b2c32b98/` (live API by hand, in its `TEST_REPORT.md`) | 19.10, 19.13 (RC-V17), walk-through 12 and 13, 19.17 (RC-V19) |
| R20.1 | Two views, switch, own pan and zoom, one undo history | `ui/src/canvas/viewSwitch.test.tsx`; `ui/src/store.views.test.tsx`; `ui/src/model/views.test.ts`; `ui/src/model/views.tester.test.ts` | V2.1-T9 `t_7d8c0e48/` (screenshots 01 to 09) | 19.2; walk-through 3, 22 |
| R20.2, R20.3, R20.4 | View contents; a coil is one object with a position in each view; delete everywhere; two air ports | `ui/src/model/views.test.ts`; `ui/src/store.views.test.tsx`; `ui/src/canvas/airsideNodes.test.tsx`; `ui/src/inspector/airside.test.tsx` | V2.1-T9 `t_7d8c0e48/`; V2.1-T10 `t_142de9c2/` | 19.2, 19.5; walk-through 3, 17 to 19, 23 |
| R20.5 | Ducts edited like pipes, own style, pipes join water ports and ducts air ports | `ui/src/canvas/ductStyle.test.tsx`; `ui/src/canvas/ductRendering.test.tsx`; `ui/src/canvas/airsideNodes.test.tsx`; `ui/src/store.views.test.tsx`; `engine/tests/airside_network.rs` (`invalid_port_for_a_duct_on_a_direct_load_coil`, `invalid_port_for_a_pipe_on_a_room`) | V2.1-T10 `t_142de9c2/` (screenshots) | 19.4; walk-through 20 |
| R20.6 | Preferences apply to both views | `ui/src/canvas/airsideNodes.test.tsx`; `ui/src/results/airsideCards.test.tsx` | V2.1-T10, T12 | 19.2; walk-through 5 |
| R21.1, R21.2 (fields) | Room component and its inputs; the three airflow modes; Airflow empty after a switch | `ui/src/inspector/room.test.tsx`; `ui/src/inspector/roomAirflow.test.tsx`; `ui/src/inspector/validation.air.test.ts`; `ui/src/inspector/t11.tester.test.tsx`; `ui/src/inspector/t11.round1.tester.test.tsx`; `engine/tests/series_rooms.rs` (`user_mode_without_an_airflow_is_an_invalid_parameter`, `a_zero_or_negative_airflow_is_an_invalid_parameter_in_any_mode`, `an_airflow_on_a_transfer_room_is_ignored`) | V2.1-T11 `t_4481dc44/` (screenshots 01 to 17) | 19.3, 19.9; walk-through 7 to 9 |
| R21.2, R21.3 | Calculation per mode: Calculated, User airflow (T_return = T_supply ± Q/(m·cp)), Transfer; the 0.5 °F setpoint warning | `engine/tests/series_rooms.rs` (RC-V1, RC-V4, RC-V5, RC-V9: `rc_v1_a_matching_series_pair_calculates_with_no_warning`, `rc_v4_a_user_airflow_room_that_misses_its_setpoint_gets_the_warning`, `rc_v4_the_half_degree_threshold`, `rc_v5_a_user_airflow_room_in_a_parallel_branch_sets_its_own_flow`, `rc_v9_a_transfer_room_after_the_governor_takes_its_flow`, `rc_v9_the_warning_controls`); `engine/tests/coupled.rs` (`the_series_fixtures_calculate_ok_with_the_67_6_room_values`, `the_result_fixtures_of_the_series_cases_match_the_engine_and_validate`) | V2.1-T15 `t_b2c32b98/`; V2.1-T7 `t_f02ec718/` (live `api/tests/v3_live_binary_tester.rs` `ac8_rooms_in_series_end_to_end`); V2.1-T11, T12 | 19.9; walk-through 7, 9, 10 |
| R21.4 | Room errors: wrong side, too close, **all-Transfer stream** (`flow_undetermined`), no path to a coil, series mismatch | `engine/tests/airside_network.rs` (`setpoint_wrong_side_for_a_cooling_room`, `setpoint_wrong_side_for_a_heating_room`, `room_dt_too_small`, `no_source_for_a_room_with_no_coil`); `engine/tests/series_rooms.rs` (`rc_v12_every_room_of_a_stream_in_transfer_mode_is_an_error_on_each_room`, `rc_v14_a_transfer_room_alone_in_a_branch_is_one_error_and_no_cascade`, `rc_v11_a_lead_in_that_cannot_reach_the_setpoint`); `engine/tests/coupled.rs` (`the_series_engine_invalid_fixtures_give_exactly_their_errors_through_calculate_json`) | V2.1-T6 `t_d0553729/`; V2.1-T15; V2.1-T11 (browser, RC-V12) | 19.13; walk-through 11 |
| R21.5 | Room results: mass flow, CFM at the supply temperature, supply and return (room) temperature, load, airflow mode | `engine/tests/airside_network.rs` (`rc_r1_cooling_room_matches_the_reference`); `engine/tests/series_rooms.rs` (`serializing_a_room_result_writes_the_mode_last`, `a_v3_result_built_from_rc_v4_and_rc_v9_validates_against_the_result_schema`); `ui/src/results/airsideFormat.test.ts`; `ui/src/results/airsideCards.test.tsx` | V2.1-T12 `t_aaf43a81/` (screenshots) | 19.3; walk-through 3, 4, 7, 9 |
| R21.6 | Rooms in series: same mass flow, 0.5 CFM match with the matching airflow quoted, per-room errors, Calculated follower warning, Transfer on a junction-balance branch | `engine/tests/series_rooms.rs` (`rc_v2_two_calculated_rooms_with_different_flows_name_the_conflict`, `rc_v3_a_user_airflow_mismatch_names_the_matching_airflow`, `rc_v3_the_half_cfm_boundary_either_side_of_the_stream_flow`, `rc_v6_a_user_airflow_governor_with_a_calculated_follower`, `rc_v8_two_calculated_rooms_that_match_at_their_real_inlets_calculate`, `rc_v10_a_transfer_room_before_a_calculated_governor_is_solved_in_closed_form`, `rc_v13_a_transfer_room_on_the_common_return_takes_the_balance_flow`, `rc_v15_a_transfer_room_before_a_user_airflow_governor_converges`, `rc_v18_a_follower_that_matches_but_misses_its_setpoint_gets_the_warning`); `engine/tests/coupled.rs` (end to end, as for R21.2) | V2.1-T15; V2.1-T7; V2.1-T11 (browser); V2.1-T12 (SI messages) | 19.9; walk-through 7 to 11 |
| R22.1 | Coil type: Direct load unchanged, Air side new | `engine/tests/contract_v3.rs` (`a_direct_load_coil_keeps_its_v2_value_rules_in_a_v3_document`, `the_water_only_v3_path_gives_the_v2_result_bit_for_bit_in_a_version_3_envelope`); `ui/src/model/ops.v3.test.ts`; `ui/src/inspector/airside.test.tsx`; `ui/src/inspector/airsideNarrowing.test.tsx` | V2.1-T4 `t_e22bcc23/`; V2.1-T8 `t_707c5df2/`; V2.1-T11 | 19.5; walk-through 17, 18 |
| R22.2, R22.3 | Air side inputs and the coil calculation (effectiveness-NTU, water flow solved for the load) | `engine/tests/drycoil.rs` (`rc_c_nominal_and_part_load`, `rc_x_nominal_and_part_load`, `rc_m_p2_u_configurations`, `bisection_reproduces_load`, `q_is_monotone_in_water_flow`); `engine/tests/drycoil_tester.rs`; `engine/tests/drycoil_tester_r1.rs`; `engine/tests/coupled.rs` (`rc_s_matches_the_reference_table`, `rc_s_setpoints_and_balances_hold`, `the_rule_finds_the_flow_that_gives_the_load`); `ui/src/inspector/airside.test.tsx` | V2.1-T3 `t_37539e86/`; V2.1-T7 `t_f02ec718/`; V2.1-T11 `t_4481dc44/` | 19.6, 19.7; walk-through 4, 18, 21 |
| R22.4 | Coil errors: wrong side, capacity exceeded, no air flow, water temperature unusable | `engine/tests/airside_network.rs` (`setpoint_wrong_side_for_a_coil`, `coil_no_air_flow_with_no_ducts_is_one_error_not_two_port_unconnected`, `coil_no_air_flow_for_a_loop_without_rooms`); `engine/tests/coupled.rs` (`rc_k_capacity_exceeded_names_the_limit_and_the_best_the_coil_can_do`, `a_chiller_too_warm_for_the_setpoint_is_coil_water_temp_unusable`, `a_boiler_too_cool_for_the_setpoint_is_coil_water_temp_unusable_for_heating`, `a_saturated_coil_gives_its_own_error_and_never_a_range_error`); `engine/tests/drycoil.rs` (`rc_k_capacity_limits`, `water_temp_unusable`) | V2.1-T7 (live: `api/tests/v3_live_binary_tester.rs` `ac7_rc_k_error_and_solve`, `ac4_other_errors`); V2.1-T11 (browser, RC-K) | 19.8, 19.13; walk-through 14 to 16 |
| R22.4 (open question 2) | Settable maximum water flow, default 2 × nominal | `engine/tests/drycoil.rs` (`max_water_default_is_twice_nominal`, `max_water_settable`); `engine/tests/contract_v3.rs` (`an_air_side_coil_with_and_without_max_water_gpm_both_pass`, `max_water_gpm_zero_negative_and_null_are_refused_by_schema_and_engine`, `max_water_gpm_below_nominal_is_an_input_error_and_equal_is_allowed`); `engine/tests/coupled.rs` (`rc_k_max_at_14_5_gpm_is_capacity_exceeded_set_on_the_coil`, `rc_k_max_at_15_gpm_solves_with_the_same_ratio`, `rc_k_max_at_20_gpm_is_bit_identical_to_the_field_being_absent`, `rc_k_max_below_nominal_is_an_input_error_and_the_nominal_flow_is_accepted`); `ui/src/inspector/maxWaterFlow.test.tsx` | V2.1-T7 (live, `ac7_rc_k_max`); V2.1-T11 `t_4481dc44/` (screenshots 09, 10) | 19.6, 19.8; walk-through 16 |
| R22.5 | Coil results: air side, water side, effectiveness and UA | `engine/tests/coupled.rs` (`an_air_side_coil_has_the_v2_fields_and_an_air_side_block_and_a_direct_coil_has_none`, `rc_s_gives_the_result_fixture_and_it_validates`); `ui/src/results/airsideFormat.test.ts`; `ui/src/results/airsideCards.test.tsx` | V2.1-T12 `t_aaf43a81/` | 19.7; walk-through 4, 21 |
| R22.6 | Attribution: notice file, code comments | `THIRD_PARTY_NOTICES.md` (reviewed by the owner before merge); module comments in `engine/src/drycoil.rs` and `engine/src/air.rs`; `README.md` licence section | V2.1-T3 `t_37539e86/` (owner approval) | 19.14 |
| R23.1, R23.2, R23.3 | Steady state; air first; water coupled, iteration, tolerance, non-convergence | `engine/tests/airside_network.rs` (`a_solved_air_network_gives_the_coupled_result_for_every_fixture`, `not_converged_names_a_room_in_air_words`); `engine/tests/coupled.rs` (`a_mixing_loop_through_air_side_coils_solves_and_balances`, `not_converged_with_air_side_coils_names_the_coil_with_the_largest_change`) | V2.1-T6 `t_d0553729/`; V2.1-T7 `t_f02ec718/` | 19.7 |
| R23.4 | Air side coils in series are an error; a Direct load coil in series keeps the v1 rule | `engine/tests/coupled.rs` (`two_air_side_coils_in_series_give_the_error_on_both_and_no_iteration_runs`, `three_air_side_coils_in_series_name_the_two_others`, `a_direct_load_and_an_air_side_coil_in_series_is_the_v1_flow_conflict`) | V2.1-T7 (live, `ac4_other_errors`) | 19.13, 19.17 |
| R24.1 | Schema v3 with JSON Schema, docs, examples | `engine/tests/contract_v3.rs` (`every_valid_and_engine_invalid_fixture_passes_the_request_schema_and_parses`, `every_result_fixture_passes_the_v3_result_schema_and_the_rust_types`, `the_seven_new_codes_are_v3_only_at_the_end_of_all`); `engine/tests/contract_v3_tester.rs`; `engine/tests/series_rooms.rs` (`schema_md_documents_the_new_codes_modes_and_messages`); `ui/src/model/schema.v2.test.ts` | V2.1-T4 `t_e22bcc23/`, `t_f7d31d89/`; V2.1-T15 | 19.11, `docs/SCHEMA.md` section 8 |
| R24.2 | Drawings saved before v2 open and calculate identically; their coils become Direct load | `engine/tests/golden.rs` (`golden_results_match`; the goldens in `engine/tests/golden/`); `engine/tests/contract_v3.rs` (`from_v2_changes_nothing_but_the_additions_of_59_5`, `the_water_only_v3_path_matches_the_golden_files_apart_from_the_version`); `ui/src/model/migrate.v3.test.ts`; `ui/src/storage/persistence.v3.test.tsx`; `ui/src/storage/fileio.v3.tester.test.ts` | V2.1-T1 `t_4430203f/`; V2.1-T4 (live diff); V2.1-T8 `t_707c5df2/` (browser) | 19.11 |
| R24.3 | IP stored; CFM and L/s, UA and W/K shown in SI | `ui/src/units/units.air.test.ts`; `ui/src/units/messages.air.test.ts`; `ui/src/units/messages.air.tester.test.ts`; `ui/src/units/messages.air.tester2.test.ts`; `ui/src/inspector/airside.test.tsx` | V2.1-T8, T11, T12 `t_aaf43a81/` (SI screenshots) | 19.12; walk-through 5 |
| Ids (owner decision 2026-12-07; PLAN section 66) | The engine checks ids against the schema pattern; the app always writes valid ids | `engine/tests/id_pattern.rs` (`id_pattern_equals_every_schema`, `fixed_table_agrees_for_helper_parser_and_schema`, `parser_agrees_with_schema_on_seeded_corpus_and_results_are_schema_valid`, `v3_bad_id_in_every_place`); `api/tests/id_pattern_http.rs` (`a_bad_component_id_is_422_with_the_schema_violation_body`); `api/tests/id_pattern_matrix.rs`; `ui/src/model/ids.v3.test.ts` | V2.1-T14 `t_cd6e3e75/` (live binary) | 19.11 |
| 48.7 (Phase 3.2) | Every typed Inspector field, the new ones included, commits on Enter or blur, Esc reverts | `ui/src/inspector/commitOnEnterBlur.test.tsx`; `ui/src/inspector/roomAirflow.test.tsx`; `ui/src/inspector/maxWaterFlow.test.tsx` | `t_67a784a1/`; V2.1-T11 | 19.11; walk-through 6, 8, 16 |

### 20.2 Acceptance criteria V2.1-1 to V2.1-10

| Criterion | Short wording | Automated tests | Tester steps (folders) | Manual step here |
|---|---|---|---|---|
| V2.1-1 | In the Airside view: place rooms, see every coil, connect with ducts and duct junctions, edit ducts like pipes; both views keep their state; delete a coil in either view removes it from both; one undo history | `ui/src/model/views.test.ts`; `ui/src/store.views.test.tsx`; `ui/src/canvas/viewSwitch.test.tsx`; `ui/src/canvas/airsideNodes.test.tsx`; `ui/src/canvas/ductRendering.test.tsx`; `ui/src/canvas/ductStyle.test.tsx` | V2.1-T9 `t_7d8c0e48/`; V2.1-T10 `t_142de9c2/` | walk-through 3, 17 to 23 |
| V2.1-2 | A pre-v2 drawing loads unchanged with identical results (engine contract test) | `engine/tests/golden.rs`; `engine/tests/contract_v3.rs` (`the_water_only_v3_path_matches_the_golden_files_apart_from_the_version`); `engine/tests/contract.rs` | V2.1-T1; V2.1-T4 (live diff); V2.1-T8 (browser) | 19.11 |
| V2.1-3 | A room fed by one coil matches a hand calculation within 0.5 % | `engine/tests/airside_network.rs` (`rc_r1_cooling_room_matches_the_reference`, `rc_r2_heating_room_matches_the_reference`; checked at 1e-6, `docs/reference/airside_ref.out.txt`) | none (engine only) | walk-through 21 (the 20,000 BTU/hr room: 3,329 lb/hr) |
| V2.1-4 | Two rooms on one coil with mixed return air match a hand mass and energy balance; same solver code as water | `engine/tests/airside_network.rs` (`rc_n_two_rooms_match_the_reference_and_the_balances_hold`, `the_air_solve_gives_what_flow_solve_flows_and_solve_thermal_give_on_the_same_network`, `there_is_no_air_specific_copy_of_the_solver`); `engine/tests/net_core.rs` | V2.1-T5; V2.1-T6 (review of the same-code test) | walk-through 2, 3 (`rc-s.json`) |
| V2.1-5 | Effectiveness-NTU results match the Modelica equations within 0.5 % (counter flow and a cross flow, at nominal and part flow); the nominal capacity is reproduced | `engine/tests/drycoil.rs` (`rc_c_nominal_and_part_load`, `rc_x_nominal_and_part_load`, `regime5_nominal_exact_eps_08`; `docs/reference/airside_ref.out.txt`, `docs/reference/airside_ref_extra.out.txt`); the unit tests in `engine/src/drycoil.rs` | V2.1-T3 `t_37539e86/` | none (engine only) |
| V2.1-6 | One boiler or chiller and two Air side coils in parallel, each serving rooms, converge and meet the setpoints and the balances | `engine/tests/coupled.rs` (`rc_s_matches_the_reference_table`, `rc_s_setpoints_and_balances_hold`) | V2.1-T7 (live, `api/tests/v3_live_binary_tester.rs` `ac7_rc_s_matches_the_reference_values`); V2.1-T12 (browser, RC-S) | walk-through 1 to 4 |
| V2.1-7 | Each new error gives a readable per-object message: wrong side, cannot reach setpoint, no air flow, room with no coil, Air side coils in series, non-convergence | `engine/tests/airside_network.rs`; `engine/tests/coupled.rs` (as in R22.4 and R23.4); `ui/src/units/messages.air.test.ts` (SI) | V2.1-T6; V2.1-T7 (live); V2.1-T12 (SI) | 19.13; walk-through 8, 11, 12, 14 |
| V2.1-8 | Inspector, result cards, Show results, decimal places and SI work for rooms, ducts and Air side coils | `ui/src/inspector/room.test.tsx`; `ui/src/inspector/airside.test.tsx`; `ui/src/results/airsideCards.test.tsx`; `ui/src/results/airsideFormat.test.ts`; `ui/src/units/messages.air.test.ts` | V2.1-T11 `t_4481dc44/`; V2.1-T12 `t_aaf43a81/` (IP and SI screenshots) | walk-through 3 to 6, 21 |
| V2.1-9 | Engine unit tests (air, rooms, coil, coupled solve), UI tests (Airside view, migration, serialization), real-browser checks, CI green, guide and attribution updated | the whole suite of section 10 (see the counts there); `.github/workflows/ci.yml`, `.github/workflows/portability.yml` | every task's `TEST_REPORT.md`; the walk-through of 19.16 on a fresh clone: this task's folder `docs/tasks/t_9f5782e7/` | 19.14, 19.16 |
| V2.1-10 | Rooms in series and User airflow match a hand calculation (matching pair; two Calculated rooms needing different flows; mismatched User airflow; parallel User airflow room); reference cases RC-V1 to RC-V18 and RC-V20 | `engine/tests/series_rooms.rs` (RC-V1 to RC-V18, as listed under R21.6; `docs/reference/series_rooms_ref.out.txt`); `engine/tests/proxy_rule.rs` (RC-V20); `engine/tests/coupled.rs` (`the_series_fixtures_calculate_ok_with_the_67_6_room_values`, end to end); `ui/src/units/messages.air.test.ts` (SI messages). RC-V19 is a known limitation | V2.1-T15; V2.1-T17; V2.1-T7 (live, `ac8_rooms_in_series_end_to_end`); V2.1-T11 (browser) | 19.9; walk-through 7 to 13 |

Notes: the criterion wording is shortened from SPEC.md. Every v2 Phase 1 code
pull request needed `ci` and `portability (windows)` green on its exact head
(`portability (macos)` is ignored by the owner's decision). The pull request
that added sections 19 and 20 changes only files under `docs/`, which both
workflows ignore (`paths-ignore`), so it runs no CI by design if the workflows
skip it; its checks are the tester's walk-through of 19.16, the check that every
file named in these tables exists, and `tests/portability/check_docs_vs_workflow.sh`.

---

## 21. v2 Phase 1.1: what changed and how to check it

This section covers what Phase 1.1 changed (SPEC "v2 Phase 1.1: review
amendments", requirements R25 to R31). The older sections of this guide are
updated to match. In short:

- A new coil is an **Air side** coil. A **Direct load** coil is no longer shown
  in the Airside view.
- You can place a coil in either view. Until you place it in the other view, it
  waits there in the **Coils (n)** tab.
- A component's **Type** can be changed in the Inspector.
- Pipes and ducts connect by **position**. Moving a component leaves its pipes
  and ducts where they are.
- Copy and paste include pipes, ducts and junctions.
- There is no Mode field any more. Loads have a sign, and the results show
  **Duty: Cooling** or **Duty: Heating**.

### 21.1 Before you start

1. Open a terminal in the project folder and start the engine. Leave it running:

   ```
   cargo run -p fluid-api
   ```

2. Open a second terminal in the project folder. On Windows type:

   ```
   cd ui
   npm.cmd ci
   npm.cmd run dev
   ```

   (On a Mac, type `npm` instead of `npm.cmd`.)
3. Open the address it prints, usually `http://localhost:5173`.
4. Open **Preferences** and click **Reset to defaults**, then **Close**.

On a Mac use Cmd where the steps say Ctrl. When the app asks whether to replace
or clear the current drawing, click **OK**.

"Squares" are grid squares. Distances are measured between the centres of
objects. The **JSON** tab shows every position, if you want to check one. If an
object is hidden behind the side panel, zoom out with the mouse wheel.

### 21.2 Coils in both views and the Coils tab

1. Click **New drawing**, then **Water**. Click **Coil**, then click the canvas.
   *Expected:* `C1` appears, and its **Coil type** is **Air side**.
2. Click **Airside**. *Expected:* the canvas is empty and the fourth tab reads
   **Coils (1)**.
3. Click that tab and drag `C1` from the list onto the left part of the canvas.
   *Expected:* the coil is placed. The tab reads **Coils (0)** and says "Every
   coil is placed in this view."
4. Click **Room**, then click 10 squares to the right of the coil, in the same
   row. Click **Duct**, the coil's `out` connector, then the room's `in`
   connector. Press **Esc**. *Expected:* a duct joins them, with no red circles.
5. Click **Water**, click `C1`, click the **Inspector** tab and set **Coil type**
   to **Direct load**. Click **Airside**. *Expected:* the coil is gone, the tab
   reads **Coils (0)**, and the duct has a red circle where the coil was.
6. Press **Ctrl+Z** once. *Expected:* the coil is back in its old place and the
   duct is connected.
7. Now the other way round. Click **Coil** and click an empty place in the
   Airside view. Click **Water**. *Expected:* the tab reads **Coils (1)** and
   lists `C2`. Drag it onto the canvas.

A waiting coil is still part of the drawing. Click its row to edit it. It is
calculated too, so Calculate reports its missing pipes or air.

### 21.3 The Type dropdown

First make the **practice drawing**. Sections 21.4 and 21.5 use it too.

1. Click **New drawing**, then **Water**. Click **Boiler** and click near the
   left of the canvas.
2. Click **Coil** and click 16 squares to the right of the boiler, in the same
   row. Click **Coil** again and click 6 squares below the first coil.
3. Click **Pipe**, the boiler's `out` connector, then the `in` connector of `C1`.
4. Still with the Pipe tool, click the middle of that pipe. Click the empty grid
   point 6 squares straight below, in the same row as `C2`. Then click the `in`
   connector of `C2`. Press **Esc**. *Expected:* a junction `J1` where you
   clicked the pipe. One pipe goes straight down from it and then right to `C2`.
   There are three pipes and no red circles.

Now change types:

5. Click the boiler. Click the **Inspector** tab. Set **Type** to **Chiller**.
   *Expected:* it becomes `CH1`, in the same place, with a supply temperature of
   44 F. Its pipe is still connected.
6. Set **Type** to **Coil**. Click the dropdown again first: after a change the
   keyboard focus leaves it. *Expected:* the chiller becomes `C3` and the pipe is
   still connected.
7. Press **Ctrl+Z** twice. *Expected:* the boiler `B1` is back, still connected.

What to know:

- Water offers Boiler, Chiller and Coil. Airside offers Room and Coil.
- The name, colour, place and connector layout are kept. The other fields start
  at the defaults of the new type.
- The object gets a new id. Pipes and ducts in this view follow to the new id;
  they are not cut loose.
- A coil has pipes and ducts. If you turn it into a room, its water pipes get
  open ends. If you turn it into a boiler or chiller, its ducts get open ends.
- Several selected objects of one type change together, as one undo step. If the
  types differ, there is no Type field.

### 21.4 Connections follow position

The rule: **a pipe or duct end is connected when it lies exactly on one
connector or junction. Otherwise it is open** and shows a red circle.

If several matching connectors lie on the same point, an end that was already
connected to one of them stays connected to it. A new end drawn there stays open.
A pipe that only passes over a connector does not connect to it.

Use the practice drawing of 21.3:

1. Drag the boiler 3 squares up. *Expected:* only the boiler moves. The pipe
   stays, with a red circle at its left end.
2. Drag the boiler back to its old place. *Expected:* the red circle disappears.
   The pipe is connected again.
3. Press **Ctrl+Z** twice. *Expected:* each press undoes one move.
4. Click `C1`. Under **Connectors** in the Inspector click **Same side**.
   *Expected:* the connectors move to one side. The pipe does not move, and its
   end is now a red circle.
5. Press **Ctrl+Z**. *Expected:* connected again.

**Rooms** now have the same **Connectors** group:

6. **Open** `schema/examples/v4/valid/rc-r2.json`, click **Airside** and click
   the room `R1`. Click **Switch in/out**, then **Vertical**, then **Same side**.
   *Expected:* the triangles move each time. After **Same side** they are on the
   top edge, and **Top** is already selected. Now click **Bottom**, **Left**,
   **Right** and, last, **Top**. *Expected:* the triangles move each time. The
   ducts stay where they are the whole time.
7. Click `C1` and change its layout. Click **Water**. *Expected:* the layout of
   `C1` in Water has not changed. A coil has one layout for each view.

### 21.5 Moving junctions, and selecting

Use the practice drawing of 21.3 again.

1. Drag the **vertical piece of pipe below the junction** 2 squares to the right.
   *Expected:* the junction moves with it. All three pipes stay connected and
   have only horizontal and vertical pieces.
2. Press **Ctrl+Z** once. *Expected:* everything is back.
3. Click the pipe next to the boiler. *Expected:* the Inspector says **Pipe**
   and `P1`.
4. Press on an empty place above and to the left of the boiler. Drag down and to
   the **right**, past the whole boiler but not past the junction. *Expected:*
   the box has a **solid** edge. Only the boiler is selected, because only the
   boiler is completely inside.
5. Click an empty place. Now press between the boiler and the junction, below the
   pipe. Drag up and to the **left**, across the pipe but not as far as the
   boiler. *Expected:* the box has a **dashed** edge. The pipe is selected,
   because the box touches it.

Ducts, rooms and duct junctions work the same way in Airside.

**To select a junction itself**, click its edge on a side where no pipe or duct
leaves. In the practice drawing that is the **top** edge of `J1`. The centre and
the other sides select a pipe. If something leaves on all four sides, draw a
solid box around the junction instead: press on an empty place above and to the
left of it, then drag down and to the right, just past it.

### 21.6 Copy and paste: please confirm the placing rule

Section 7.5 has the full list of what is copied. These steps show **where pasted
objects land**.

**A. Objects on the canvas**

1. Click **New drawing**, then **Water**. Place a **Boiler**, and a **Coil** 12
   squares to its right. Draw a pipe from the boiler's `out` to the coil's `in`
   connector. Press **Esc**.
2. Drag a box around everything, from top left to bottom right. Press **Ctrl+C**.
3. Point at an empty place lower down and press **Ctrl+V**. *Expected:* `B2`,
   `C2` and `P2` appear, centred on the pointer. The new pipe joins the new
   objects.
4. Click **Airside**, point at the canvas and press **Ctrl+V**. *Expected:* only a
   coil is pasted. A notice says "2 copied objects don't belong in the Airside
   view and were not pasted."

**B. One waiting coil: it lands on the pointer**

5. Click **New drawing**, then **Airside**. Place one **Coil**. Click **Water**
   and open the **Coils (1)** tab.
6. Click the row of `C1` and press **Ctrl+C**. Point at the canvas and press
   **Ctrl+V**. *Expected:* `C2` lands on the pointer. `C1` still waits in the
   tab.

**C. A waiting coil together with a canvas object: 6 squares to the right**

7. Press **Ctrl+Z** to remove `C2`. Place a **Boiler** on the canvas.
8. Click the row of `C1` in the tab. Hold **Ctrl** and click the boiler. Press
   **Ctrl+C**, point at an empty place and press **Ctrl+V**. *Expected:* a new
   boiler lands on the pointer. The new coil is 6 squares to its right, in the
   same row. (With several canvas objects, it is 6 squares to the right of the
   right edge of the group, level with its top.)

**D. Several waiting coils: 3 squares below each other**

Clicking rows in the tab selects one coil at a time, so this case needs a small
detour:

9. Click **New drawing**, then **Airside**. Place two coils, one well below the
   other. Click **Water**.
10. Drag both coils from the tab onto the canvas. Drag a box around both.
11. Press **Ctrl+Z** twice. *Expected:* both coils are back in the tab. They are
    still selected.
12. Press **Ctrl+C**, point at the canvas and press **Ctrl+V**. *Expected:* `C3`
    lands on the pointer and `C4` lands 3 squares below it.

**Your decision:** please confirm these three placing rules (on the pointer, 6
squares to the right, 3 squares below), or say what you want instead.

### 21.7 Signed loads and Duty

There is no Mode field. The sign of the load says which way the heat goes:

| Object | Positive load | Negative load |
|---|---|---|
| Room | The room gains heat, so it needs **cooling** | The room loses heat, so it needs **heating** |
| Direct load coil | The water gains heat: the coil **cools** the air | The water loses heat: the coil **heats** the air |

An Air side coil has no load field. Its duty follows from the calculated air
temperatures. A room load of 0 is an error in **Calculated** airflow mode.

1. **Open** `schema/examples/v4/valid/rc-s.json`. Click **Calculate**, then
   **Airside**. *Expected:* the card of every coil and room ends with
   **Duty: Cooling**.
2. Open **Preferences**. *Expected:* under **Values on result cards** there are
   four ticked boxes: **Mass flow**, **Flow**, **Temperature** and **Duty**.
3. Untick **Duty**. *Expected:* only the Duty lines disappear from the cards.
4. Tick **Duty** and untick the other three. *Expected:* each coil and room shows
   only its Duty, directly below the object.
5. Untick **Duty** too, and close Preferences. Click `C1` and open the
   **Inspector** tab. *Expected:* there are no cards on the canvas, but the
   Results still start with **Duty: Cooling**. The four boxes change only the
   canvas.
6. Open **Preferences**, click **Reset to defaults** and close it.
7. **A chiller has no Duty.** Switch to **Water** and click `CH1`. *Expected:* the
   Results show Mass flow, Flow, the temperatures and Load, and no Duty line. Its
   card has no Duty either. Boilers are the same.
8. **A wrong sign.** Click **Airside** and click the middle of `R1`. Set
   **Sensible load** to `-24000`, press Enter and click **Calculate**.
   *Expected:* an error on `R1` that starts "Room R1: its load removes heat, so
   the supply air must be above its 75.0 F setpoint". Press **Ctrl+Z** to go back.

### 21.8 The file format (version 4) and older drawings

- The app now saves **version 4** files. An older build cannot open them.
- Version 1, 2 and 3 drawings still open, and calculate with the same results.
- An old coil or room set to heating gets a negative load. One set to cooling gets
  a positive load.
- Air side coils keep their place in the Airside view. Direct load coils lose it,
  because they are no longer shown there. If you change one to Air side later, it
  waits in the **Coils (n)** tab.

1. **Open** `schema/examples/v3/valid/rc-s.json` and open the **JSON** tab.
   *Expected:* it starts with `"version": 4`, and there is no `mode` in it.
2. Click **Calculate**. *Expected:* chiller `CH1` shows `5,229 lb/hr`,
   `10.44 GPM` and `54.7 → 44.0 F`, the same as for the version 4 file in 21.7.

### 21.9 Known limitations

- **Ctrl+Z does nothing right after you change Coil type.** The keyboard focus is
  still on the Coil type dropdown. Click an empty place on the canvas, then press
  Ctrl+Z. (In 21.2 you click **Airside** first, which also moves the focus.) (The Type dropdown gives up the focus by itself.)
- **A pipe can connect a component to itself.** Connections follow position, so
  this happens when both ends of a pipe lie on the two connectors of one object.
  Calculate then reports that both ends are on the same object. Move the object,
  or delete the pipe.
- **One message still mentions a mode.** The `mode_conflict` warning ends with
  "Change the coil's mode or connect it to a chiller" (or boiler). There is no
  mode to change. Check the sign of the coil's load, or connect the right source.
- **RC-V19 is unchanged.** Some valid drawings with a Transfer room are still
  refused with `reverse_flow` (section 19.17). The planned fix, V2.1-T18, is
  parked by your decision of 2026-12-11.
- **A junction with pipes or ducts on all four sides is hard to click.** A click on
  its centre or on the middle of any side selects a pipe or duct. Draw a solid
  box around the junction instead (see the end of 21.5).
- **Rows in the Coils tab are selected one at a time** (see 21.6 D).
- **Placing a waiting coil needs the mouse.** There is no keyboard way.
- **Crowded drawings.** A pipe, duct or object close below a result card can cover
  its last line. In a narrow window the four tabs can take two lines.
- **Not tested:** touch or pen input, and browsers other than Chromium.

---

## 22. v2 Phase 1.1 traceability: V2.1.1-1 to V2.1.1-12

The criteria are in SPEC.md, "v2 Phase 1.1: review amendments". The plan is
`docs/PLAN.md` Part 7. UI tests are in `ui/src/`, engine tests in
`engine/tests/`. The folders are under `docs/tasks/` and hold each task's
`TEST_HANDOFF.md`, `TEST_REPORT.md` and `OWNER_GUIDE.md`. The acceptance walk of
the whole phase is in `docs/tasks/t_3b8cd5d3/`.

| Criterion | Short wording | Automated tests | Task folders | Manual step here |
|---|---|---|---|---|
| V2.1.1-1 | A new coil is Air side and waits in the other view's tab; drag it out and connect ducts | `model/coilDefault.test.ts`, `model/placement.test.ts`, `coils/coilsTab.test.tsx`, `canvas/place/airsideCoil.test.tsx` | T1 `t_00d4bb21/`, T8 `t_ba1e2d6e/` | 21.2 steps 1 to 4, 7 |
| V2.1.1-2 | Direct load coils are not in Airside; a type switch moves the coil out and back | `model/views.test.ts`, `model/placement.test.ts`, `canvas/airsideNodes.test.tsx` | T1 `t_00d4bb21/`, T8 `t_ba1e2d6e/` | 21.2 steps 5, 6 |
| V2.1.1-3 | AC5's water side plus two rooms, built in the UI, gives the numbers of the engine case | `coils/unplacedCalc.test.tsx`; engine `contract_v4.rs`; `schema/examples/v4/valid/ac5-two-rooms.json` and its pinned result in `schema/examples/v4/results/` | T4 `t_cf738808/`, T8 `t_ba1e2d6e/`, T14 `t_3b8cd5d3/` (build steps and walk) | open `ac5-two-rooms.json` and Calculate |
| V2.1.1-4 | Rooms have the Connectors group; a coil's two layouts are independent | `inspector/roomConnectors.test.tsx`, `storage/coilLayouts.test.tsx`, `model/layout.test.ts` | T5 `t_a6393960/`, T9 `t_8511ff06/` | 21.4 steps 6, 7 |
| V2.1.1-5 | Type dropdown in each view; one component base | `inspector/typeField.tester.test.tsx`, `model/changeType.shared.test.ts`, `model/changeType.tester.test.ts`, `model/kinds.source.test.ts` | T5 `t_a6393960/`, T10 `t_2667bcd8/` | 21.3 |
| V2.1.1-6 | Moving a segment on a junction moves the junction | `model/segmentJunction.test.ts`, `store.segments.test.tsx` | T11 `t_4eef50bd/` | 21.5 steps 1, 2 |
| V2.1.1-7 | Click selects a pipe or duct; window and crossing boxes | `canvas/select/pipeClick.test.tsx`, `canvas/select/boxKinds.test.tsx` | T12 `t_be97c7ad/` | 21.5 steps 3 to 5 |
| V2.1.1-8 | Copy, cut and paste with connections; pasting into the other view | `model/clipboard.test.ts`, `model/clipboard.pipes.test.ts`, `model/clipboard.views.test.ts`, `coils/coilsTabClipboard.test.tsx` | T13 `t_75d36ae4/` | 21.6 |
| V2.1.1-9 | Older drawings open and calculate unchanged | `model/migrate.v4.test.ts`, `storage/persistence.v4.test.tsx`, `model/connect.compat.test.ts`; engine `golden.rs`, `contract_v4.rs` | T4 `t_cf738808/`, T6 `t_b84d82f6/` | 21.8 |
| V2.1.1-10 | Tests, browser walk, CI green, guide updated | the whole suite of section 10; `.github/workflows/ci.yml`, `.github/workflows/portability.yml` | every folder above; the walk in `t_3b8cd5d3/` | all of section 21 |
| V2.1.1-11 | Moving a component leaves open ends; landing on an end connects | `model/connect.test.ts`, `store.connect.test.tsx`, `canvas/componentMove.test.tsx` | T9 `t_8511ff06/` | 21.4 steps 1 to 5 |
| V2.1.1-12 | No Mode field; signed loads; Duty shown | `inspector/signedLoads.test.tsx`, `results/duty.test.ts`, `results/dutyDisplay.test.tsx`; engine `signed_loads.rs`, `airside_duty.rs` | T2 `t_64b7da31/`, T3 `t_38e8270f/`, T6 `t_b84d82f6/`, T7 `t_08891cd5/`, T15 `t_9256c371/` | 21.7 |

**Where Duty is checked:**

| Requirement | Automated tests | Manual step here |
|---|---|---|
| R14: a card keeps its text size on screen, and Duty stays directly below the last value | `canvas/nodes/dutyCard.test.tsx`; in a real browser at zoom 0.5, 1 and 2: `docs/tasks/t_3b8cd5d3/browser/zoom-check.mjs` | 21.7 steps 1, 4 (zoom with the mouse wheel) |
| R16.3: Duty is the fourth checkbox, ticked by default, for canvas cards only | `prefs/dialog.test.tsx`, `prefs/prefs.test.ts`, `canvas/nodes/dutyCheckbox.tester.test.tsx` | 21.7 steps 2 to 6; section 17.4 |
| R31.4: which duty is shown, and for which objects | `results/duty.test.ts`, `results/dutyDisplay.test.tsx` | 21.7 steps 1, 5, 7 |
