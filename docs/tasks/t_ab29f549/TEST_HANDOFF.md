# Test handoff: component click priority (t_ab29f549)

Branch: `wt/t_ab29f549` (PR branch `fix/component-click-priority`). Ignore `portability (macos)`; the final head needs green `ci` and `portability (windows)`.

## Setup
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: `Test Files 91 passed (91)`, `Tests 1823 passed (1823)` (1812 existing + 11 new in `src/canvas/componentHitPriority.test.tsx`).

Real-browser setup (two terminals, repo root and `ui/`):
```
cargo run -p fluid-api          # engine API on http://127.0.0.1:8080
cd ui && npm run dev            # UI on http://localhost:5173
```
Open the UI, load `schema/examples/v2/valid/ac5-parallel-coils.json` (File > Open).

## Fix
`ui/src/canvas/gestures.ts`: with the select tool, a press that lands on a pipe segment but inside a component box (`.component-node` rect) is treated as a press on that component. Pipes still render on top.

## Cases (real Chromium, both themes)
1. Click the centre of B1, C1, C2, C3. Expected: that component is selected, Inspector header reads Boiler / Coil (not Pipe). Before the fix C1 selected P5. (AC: press in box selects component.)
2. With C1 selected: Shift+Right moves C1 right. Delete with confirmation on shows the guard; confirm deletes C1. Undo restores.
3. Ctrl/Cmd-click the centre of C2 while B1 is selected: both selected, no pipe selected.
4. Press-drag from C1's centre: C1 moves (pipes follow); a selection {C1, C2} moves together on drag from C1's centre. Esc mid-drag cancels.
5. Click P5's vertical run outside any box (x = 18 grid): pipe P5 segment selected, Inspector says Pipe.
6. Pipe tool: press a free port draws a pipe (connectors unchanged). Open-end grips and junctions behave as before.
7. Box selection from empty canvas still selects.
8. Hover: no hover feedback exists; nothing to check.

## Edge cases
- Press on a pipe label/arrow over a box: already resolved to the node (pointer-events none).
- Press just outside the box edge on a pipe: still selects the pipe.
- Evidence (screenshots) go under `docs/tasks/t_ab29f549/tester/`.
