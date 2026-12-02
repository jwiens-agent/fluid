# P2-T8 pipe tool: test handoff

Branch `wt/t_ab0209b8`. Files: `ui/src/model/pipeTool.ts`, `ui/src/model/pipeTool.test.ts` (plus these docs). Nothing else is touched.

Note: the card text names `feat/p2-t8-pipe-tool`, but that branch does not exist. The work is on the card's own branch `wt/t_ab0209b8`, which contains main d95dc12 (it is based on current main da9ba35).

## Setup

```
cd ui
npm ci
```

## Full suite

```
cd ui
npm run lint
npm run typecheck
npm test
npm run build
```

Expected: lint and typecheck clean, `Test Files 32 passed (32)`, `Tests 734 passed (734)` (678 existing + 46 developer in `pipeTool.test.ts` + 10 tester in `pipeTool.tester.test.ts`), build succeeds. Both pipe files:
`npx vitest run src/model/pipeTool` gives `56 passed` (developer file alone 46).

CI: confirm `ci` and `portability (windows)` are green on the exact head. `portability (macos)` is ignored (owner decision).

## API (for writing independent tests)

`import { classify, click, escape, previewRoute } from './pipeTool'`

- `classify(doc, g)` returns `{kind:'port'|'junction'|'pipe'|'empty', point, ...}` or `{kind:'refused', notice}`.
- `previewRoute(draft, pointer)` returns the points to add after the draft's last point (`[]` at the last point, `[pointer]` in line, `[corner, pointer]` for an L).
- `click(doc, draft|null, g)` and `escape(doc, draft|null)` return `{ draft, doc?, notice?, tool? }`. `doc` appears only when a pipe is committed. A refusal returns the same `draft` object and no `doc`.
- A draft is `{ start: Target, points: GridPoint[] }`; `points[0]` is the start point.

## Test cases (all in `pipeTool.test.ts`; coordinates in grid units)

Layout used: boiler B1 at (7,11): `in` (5,11), `out` (9,11); coils C1/C2/C3 at (22,11)/(22,15)/(22,19): `in` (20,y), `out` (24,y).

| # | What | Input | Expected | AC |
|---|---|---|---|---|
| 1 | L-corner preview | draft [(0,0)], pointer (3,2) | `[(3,0),(3,2)]` (horizontal first) | 5 |
| 2 | L after horizontal segment | draft [(0,0),(4,0)], pointer (7,3) | `[(4,3),(7,3)]` (vertical first) | 5 |
| 3 | L after vertical segment | draft [(0,0),(0,4)], pointer (3,7) | `[(3,4),(3,7)]` | 5 |
| 4 | In line / at last point | pointer (5,0) / (0,0) | `[(5,0)]` / `[]` | 5 |
| 5 | End on a connector | clicks (9,11),(12,11),(12,8),(20,8),(20,11) | one pipe P1, `a` B1 out, `b` C1 in, route as clicked, keys in order id,a,b,route, no junction, doc passes `parseDrawing` unchanged | 1, 5 |
| 6 | End on a junction | withLine doc, B1 out → bend → J1 | no new junction, new pipe `b` = J1 | 2 |
| 7 | End on a pipe interior | click C1 in (20,11), (18,11), then (18,3) on pipe P1 (J1 (12,3)→J2 (20,3), colour #00ff00, name "top") | exactly one new junction J3 at (18,3); P1 ends at J3 and keeps name and colour; P2 (J3→J2) has colour, no name; drawn pipe is P3 | 2 |
| 8 | End on a bend | click on a bend of P1 | junction at the bend, P1 route up to it, P2 the rest, no duplicate point | 2 |
| 9 | End on an open end | land on P1's open end | new junction, P1's open end attached, no split | 2 |
| 10 | Crossing without a click | draw across P1 and Esc | no junction, P1 unchanged | 2 |
| 11 | Id order | start on P1 interior, end on P5 interior | junctions J3, J4; split pipes P6, P7; drawn P8 | 2 |
| 12 | Start and end on the same pipe | both on P1 | second landing splits the half that holds it; 4 pipes, 2 new junctions | 2 |
| 13 | Esc with a segment | draft with 2+ points, `escape` | pipe committed with `b` open, `draft: null` | 3 |
| 14 | Esc with no segment | draft with one point | `{ draft: null }`, no `doc`; starting on a pipe splits nothing | 3 |
| 15 | Esc with no draft | `escape(doc, null)` | `{ draft: null, tool: 'select' }` | 3 |
| 16 | Occupied connector | click B1 out when it has a pipe | notice "Connector B1 out already has a pipe", no change (first click and finishing click) | 4 |
| 17 | Component body | click (22,11), (24,12), (7,10) | notice "Click a connector, a junction, a pipe or empty grid" | 4 |
| 18 | Last point | click the same point twice | notice, draft unchanged | 4 |
| 19 | Doubling back | draft going right, click to the left on the same row; draft going down, click above | notice "A pipe cannot double back along itself", draft unchanged | 4 |
| 20 | Start object | C1 in … C1 out; junction loop back to its start junction | notice "A pipe cannot connect an object to itself" | 4 |
| 21 | AC5 build | 20 scripted clicks (see the test) | 4 junctions with 3 pipes each, every port exactly one pipe, no open ends, 10 pipes, passes `parseDrawing` | 1 |
| 22 | Randomized | 600 seeded random clicks/Esc | every committed doc reloads unchanged through `parseDrawing` (G1 to G3) | 5 |

## Edge cases worth trying yourself

- Start on a pipe interior, then Esc with a segment: the pipe is split and the new pipe has `a` = the new junction, `b` open.
- A port wins over a pipe passing through it.
- Collinear bends clicked in a row are normalized away.
- Input documents are never mutated.

## R-VALID round (range gate)

Rule: `click` refuses any point that is not a finite integer within ±1,000,000, and `click`/`escape` refuse any finish whose document would not pass `parseDrawing` after a JSON round trip. On refusal: no `doc`, draft unchanged, notice `This pipe would go outside the drawing area`. Tests are the `R-VALID: range gate` block at the end of `pipeTool.test.ts` (11 tests), each with a control and a refusal:

| Case | Refusal | Control |
|---|---|---|
| Esc, positive boundary | (999999,0) then (1000001,0): refused at click, draft kept | end at (1000000,0): commits, reloads |
| Esc, negative boundary | same at -1000001 | -1000000 commits |
| Fractional click | x: 0.5 / y: 0.5 / NaN refused | whole-number click works |
| Split | P1 at x=1000000, clicks (1000000,4),(1000001,4): refused, no junction/split | (999999,4) then (1000000,8): two splits, reloads |
| Port anchor | boiler at (999999,0), out anchor (1000001,0): refused | boiler at (999998,0): commits, reloads |
| Final gate (direct) | hand-built out-of-range draft on Esc and on a finishing click: no doc, draft unchanged | covered by the controls above |

Expected: `npx vitest run src/model/pipeTool` gives 56 passed.
