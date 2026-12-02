# T9 UI canvas: tester handoff (card t_92ba15ab)

Branch: `wt/t_92ba15ab`. Only `ui/src/canvas/**`, `ui/src/App.test.tsx` (placeholder assertions) and these docs changed.

## Setup (exactly as typed)

```
cd ui
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Expected: lint and typecheck print no errors; `npm test` reports **12 test files, 178 tests passed** (156 before T9 + 14 canvas + 4 tester + 4 round-1 fix tests); build succeeds.

## Browser steps (AC1-AC4) against `npm run dev`

```
cd ui
npm run dev
```

Open the URL Vite prints (normally http://localhost:5173/). The engine API is not needed. The JSON and Inspector tabs are still placeholders (T10), so read positions from the store: in devtools console the store is not exposed, so use the node's on-screen position instead (grid lines are 20 px apart at zoom 1; do not zoom or pan for the grid checks, or note that the flow-space grid scales with zoom). Wrapper transforms are visible in devtools Elements: `.react-flow__node` has `style="transform: translate(Xpx, Ypx)"` (flow coordinates at zoom 1 with no pan; for junctions the visible centre is that point, the wrapper shows the position minus 10).

### AC1: add, move, delete, connect
1. Click **Boiler**, **Chiller**, **Coil**, **Junction** in the left palette, one each. Expected: four nodes appear near the viewport centre, each offset one grid cell diagonally from the previous so none hides another. Boiler/Chiller/Coil are 80x40 boxes labelled with their type and id (B1, C1... ids), each with a small `in` dot on the left edge and an `out` dot on the right edge. The junction is a small circle.
2. Drag each node to a different spot. Expected: it follows the pointer, snapping to the grid.
3. Drag from the boiler's right (`out`) dot to the coil's left (`in`) dot. Expected: a square-cornered (step) pipe with an arrowhead at the coil end appears.
4. Click a node, press Delete (try Backspace too). Expected: the node disappears.

### AC2: grid snapping
Four different things are measured here; do not mix them up (zoom 1, no pan):
- **Wrapper position**: `.react-flow__node` `style="transform: translate(Xpx, Ypx)"` = the node's top-left. For a junction this is stored position minus 10.
- **Stored position**: the node's `position` in the store/document. Components: equals the wrapper position. Junctions: equals the visible circle centre (wrapper + 10). Read it via React DevTools or by wrapper + 10 for junctions (the JSON tab is T10).
- **Handle centre**: centre of the `.react-flow__handle` element (`getBoundingClientRect`, centre = left + width/2, top + height/2, converted to flow coordinates). Component `in` = (X, Y+20), `out` = (X+80, Y+20). Junction `in` and `out` must both equal the junction centre.
- **SVG path endpoints**: the first (`M x y`) and last coordinates of each pipe's `path.react-flow__edge-path` `d` attribute.

Steps:
1. Drag a component (B1, C1) several times to arbitrary places and release. Expected: wrapper X and Y multiples of 20.
2. Drag a junction (J1) several times, also holding the mouse mid-drag and reading the wrapper. Expected: stored position (wrapper + 10) is a multiple of 20 on both axes at every release; the visible circle centre equals it.
3. Measure both handle centres of every node. Expected: each is a multiple of 20 on both axes; the two junction handle centres are identical.
4. For each pipe, read the `d` attribute. Expected: it starts exactly at the source handle centre and ends exactly at the target handle centre (multiples of 20), and the arrowhead is at the target end.

### AC3: invalid connections refused
Place a boiler, a chiller, two coils and a junction. For each, drag and release, and expected result is that no pipe appears:
1. out to out (boiler `out` to chiller `out`), in to in (coil `in` to coil `in`): refused.
2. Boiler `out` to the boiler's own `in`: refused (self).
3. Connect boiler `out` to coil1 `in` (accepted). Then boiler `out` to coil2 `in`: refused (port already used). Chiller `out` to coil1 `in`: refused (target port already used).
4. Junction to itself: refused. Connecting out to a junction and junction to in is accepted; a second identical junction-to-same-node pipe is refused (duplicate).

### AC4: deleting a node removes its pipes
1. With boiler to coil connected, select the boiler and press Delete. Expected: boiler and its pipe both vanish; the coil remains.
2. Repeat for a node in the middle of two pipes (e.g. boiler -> junction -> coil): delete the junction; both pipes vanish.
3. Click the empty canvas: nothing is selected.

Record what you did and saw for each AC.

## Automated cases (`ui/src/canvas/canvas.test.tsx`)

| Case | Expected |
|---|---|
| boiler / chiller / coil render labelled handles | exactly 2 handles: `in` (target, left), `out` (source, right) |
| junction handles | exactly one source and one target handle |
| junction origin | stored position stays the grid point; wrapper is shifted by half its size (`translate(90px,90px)` for position 100,100) |
| palette Boiler/Chiller/Coil/Junction click | one node of that type added, x and y multiples of 20, rendered |
| second palette click | new node not at the same position, still snapped |
| `freePosition` | snaps (13,27) to (20,20); nudges to (40,40) if (20,20) is taken |
| `PipeEdge` | renders a path with `marker-end` equal to the supplied marker |
| `PipeEdge` handle centres | with mocked internal nodes the path `d` starts at `M176 120` and ends at `304 220` (handle centres), not the supplied outer edges (180 / 300) |
| junction drag snapping | drag-style change (370,490) is rounded to (380,500); release at (-10,10) stores multiples of 20 and no `-0`; component changes are untouched |
| junction handles | `in` and `out` both `left/top 50%`, `right: auto`, `translate(-50%, -50%)` |
| `PIPE_EDGE_DEFAULTS` | type `pipe`, `markerEnd` type ArrowClosed |
| store wiring | delete removes node, its pipe, and its DOM node |

Full suite: `cd ui && npm test` -> 178 passed (12 files).

## Edge cases / notes
- Placeholder assertions in `src/App.test.tsx` for the canvas/palette were updated (they asserted "Canvas placeholder (T9)" / "Palette placeholder (T9)"). The side-panel and scaffold tests were not touched and still pass.
- Dev deviation to check: when two palette clicks would land on the same cell, the new node is nudged by (20, 20).
- The developer could not open a real browser (the sandbox browser refuses localhost URLs), so AC1-AC4 in a real browser are untested by the developer; this is the tester's check.
