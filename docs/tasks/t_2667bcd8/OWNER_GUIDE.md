# T10 owner guide — changing component Type

Kanban card: t_2667bcd8

## What changed and why

A placed component now has a **Type** dropdown in the Inspector. It lists only
the types for the current view. It is separate from **Coil type** (Air side /
Direct load). A change gives the component a new correctly prefixed id and the
new type's normal starting values. Name, colour, position and connector layout
stay. Pipes and ducts do not move or disappear: their ends reconnect by position,
or become open. A coil created this way waits in the other view's **Coils (n)**
tab. You can change several components of one type together, with one Undo.

## Run on your Mac

Prerequisites: Rust, Node 24 LTS, Git and Xcode Command Line Tools, as in README.
Use this worktree and branch; do not switch the main checkout.

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2667bcd8
git branch --show-current
# Expected: feat/v2-1-1-t10
cd ui
npm ci
```

Start the API **before Calculate**. To avoid another development instance, use
these dedicated ports (check they are free first with `lsof -nP -iTCP:18081 -sTCP:LISTEN`
and `lsof -nP -iTCP:15173 -sTCP:LISTEN`; neither should list a listener):

Terminal 1:

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2667bcd8
FLUID_ADDR=127.0.0.1:18081 cargo run -p fluid-api
```

Terminal 2:

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2667bcd8/ui
FLUID_API_URL=http://127.0.0.1:18081 npm run dev -- --host 127.0.0.1 --port 15173 --strictPort
```

Open http://127.0.0.1:15173. Check
http://127.0.0.1:15173/api/v1/health returns status `ok`, schema version `4`.

## Walkthrough

Use **Open file…**, choose `docs/tasks/t_2667bcd8/type-demo.json`, and confirm
replacing the drawing. Reopen it before each numbered check for repeatable ids.
It intentionally has open ends; Calculate should show connectivity errors, not
successful system results. This card changes editing, not the engine.

1. **Water: boiler to coil.** Select the boiler named “Kept name” (B1).
   Type offers Boiler / Chiller / Coil, never Room. Choose Coil.
   Expected: C2, still named “Kept name”, with the same colour, position and
   switched left-right connectors. Coil type is Air side, leaving air is 55 F,
   nominal capacity 24000 BTU/hr. P1 stays attached on the left, now to C2 out.
   Switch to Airside: C2 is in **Coils (1)**, not on the canvas.
2. **Water: coil to chiller.** On the original fixture, select C1 in Water and
   choose Chiller. Expected: CH1, supply temperature 44 F, P2 still attached.
   Switch to Airside: C1 is gone, but D1 remains with an open end at its old
   location. No duct section should vanish.
3. **Airside: room to coil.** On the original fixture, select Study (R1) in
   Airside. Type offers Room / Coil, never Boiler or Chiller. Choose Coil.
   Expected: C2 named Study, same colour and location; D2 stays connected. In
   Water, C2 waits in **Coils (1)**, with no pipes attached to it.
4. **Airside: coil to room.** On the original fixture, select C1 in Airside and
   choose Room. Expected: R2, load +12000 BTU/hr, setpoint 75 F, same switched
   top-bottom air connectors; D1 remains connected. In Water C1 has gone, but
   P2 remains with an open end at C1's former location.
5. **Three at once.** On the original fixture in Water, click B1, then Cmd-click
   B2 and B3. Choose Chiller. Expected: CH1, CH2, CH3, all at 44 F, with their
   old positions and names/colour retained. Click/focus the canvas before
   Cmd-Z: one Undo restores all three boilers and their old values (130, 140,
   150 F); Cmd-Shift-Z restores the three chillers in one step.
6. **Mixed selection.** On the original fixture in Water, select B1 and
   Cmd-click C1. Expected: count/colour/Delete, **no Type** dropdown.
7. **Undo exactly.** For any single change above, stay in the editing view,
   move keyboard focus to the canvas, then Cmd-Z / Cmd-Shift-Z. Expected: old
   id and old fields/connections return, then the new state returns. The
   automated tests compare the entire document, not just the visible fields.
8. **Dropdown focus.** Focus Type without changing it and press Delete or
   Cmd-Z. Expected: no editor deletion or undo. Native selects consume keyboard
   focus; Tab to the canvas (or click empty canvas space) before shortcuts.
   Clicking empty space may clear selection; that does not affect Undo.

## Read the diff in this order

1. `ui/src/inspector/TypeField.tsx` — the clearly labelled, view-specific dropdown.
2. `ui/src/inspector/Inspector.tsx` — single and homogeneous-coil integration;
   mixed and unplaced selections remain protected.
3. `ui/src/inspector/SameTypeView.tsx` — shared Type for normal multi-edit.
4. `ui/src/model/ops.ts` — replacement ids/defaults and reuse of the placement lens;
   clears old references before the lens so delete-cascade cannot remove routes.
5. `ui/src/store.ts` — one history entry, replacement selection, existing whole-
   document geometric pass. No second connection or placement algorithm.
6. `ui/src/model/changeType.test.ts` and `ui/src/inspector/typeField.test.tsx` —
   snapshot undo, both views, defaults, connection and multi-select checks.
7. `ui/src/inspector/t11.tester.test.tsx` — only the new view-specific Type row
   is excluded from its old all-fields-identical assertion (R26.4, L87).
8. `ui/src/coils/unplaced.tester.test.tsx` — PM-requested title correction only:
   the test uses the store, not an Inspector interaction. Assertions unchanged.

## Evidence and known limits

- Full UI suite: **3078 passed, 165 files**. Rust workspace suite also passes.
- Typecheck, ESLint, production build, Rust fmt and Clippy pass. Vite retains
  its existing >500 kB bundle warning.
- Real headless Chromium checked every directed type change in both views,
  one-step exact Undo/Redo, three-at-once, mixed selection, focus suppression
  and the isolated API health endpoint. `BROWSER_RESULTS.json` records 12 checks;
  `browser-*.png` shows the results. The demo file was also opened via the real
  file picker and validated as v4.
- Browser setup/snapshots used the real editor store; actual type changes used
  native Inspector selects and Undo/Redo used keyboard events. This is not a
  claim that every drawing gesture was replayed.
- Native macOS Safari, Windows desktop and macOS shortcut behavior were not
  personally exercised here (Linux Chromium used Control shortcuts). The tester
  must verify required exact-head CI and macOS manual checks.
- Type is for placed components only; Air side coil parameter multi-edit stays
  restricted as before. This does not add heating/cooling modes or engine changes.
