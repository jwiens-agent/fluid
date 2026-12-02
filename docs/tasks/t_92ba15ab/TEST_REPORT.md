# T9 UI canvas: test report (card t_92ba15ab, PR #9)

Tested dev head 4eda00b plus tester test file `ui/src/canvas/canvas.tester.test.tsx`.

## Commands and results (in `ui/`)
- `npm ci`: ok
- `npm run lint`: clean
- `npm run typecheck`: clean
- `npm test`: **12 files, 174 tests passed** (170 dev incl. 14 new canvas tests, + 4 tester tests). The handoff's "11 files / 170" is the dev head count; with the tester file it is 12 / 174.
- `npm run build`: ok

## Automated cases
Handoff cases (dev file `canvas.test.tsx`, all 14 pass): handles for boiler/chiller/coil, junction handles, junction origin, palette adds (4 kinds) snapped, second click not stacked, `freePosition`, `PipeEdge` marker, `PIPE_EDGE_DEFAULTS`, store delete wiring.

Tester file `canvas.tester.test.tsx` (4 pass):
| Case | Result |
|---|---|
| AC3: out-out, in-in, self refused; used source port, used target port, duplicate refused; valid pipe accepted | pass |
| AC3: junction to itself refused | pass |
| AC4: deleting a middle junction removes both pipes, ends remain | pass |
| AC4: mounted canvas drops the deleted node from the DOM and its pipe from the store | pass |

## Real browser check (AC1-AC4) against `npm run dev` (Vite at 127.0.0.1:5173)
The built-in browser tool refuses private addresses, so I drove real headless Chromium (Playwright, installed in /tmp, not in the repo) with real mouse events against the dev server. No page errors were collected. Observed:

- **AC1 add**: clicking Boiler/Chiller/Coil/Coil/Junction adds B1, CH1, C1, C2, J1 at the viewport centre (wrapper `translate(300px, 380px)`, junction `(330,390)`). Adding five in a row without moving them nudged each by (20,20): `(300,380)`, `(320,400)`, `(340,420)`, `(360,440)`, junction `(330,390)`. **Pass.**
- **AC1 move**: dragging each node with the mouse moves it. Odd drags (+13,+9 then -3,+17) from (20,240) landed at (40,260). **Pass.**
- **AC1 connect**: dragging boiler `out` to coil `in` creates P1, a step path (`M125 280 L350,280 ... L575 260`) with `marker-end=url('#1__type=arrowclosed')`. **Pass.**
- **AC1 delete**: click boiler, Delete removed it; Backspace removed the chiller. **Pass.**
- **AC2 snapping**: after every drag all wrapper transforms were multiples of 20 (junction wrapper +10 is a multiple of 20). Pipe start (125,280) / end (575,260) match handle centres. **Pass.**
- **AC3 refused (real drags)**: out-to-out, in-in, self, source port already used, target port already used, reverse-direction duplicate: all refused (edge count unchanged). A valid control (chiller out to coil2 in) was accepted. Junction out to its own in: refused. **Pass.**
- **AC4**: deleting the boiler removed its pipe (P1) and left the other pipe. Deleting the chiller removed P2. Boiler -> junction -> coil built with real drags (edges "Edge from B1 to J1", "Edge from J1 to C1"); deleting the junction removed both pipes and left boiler and coil. Clicking empty canvas left 0 nodes selected. **Pass.**

Screenshots were saved in the sandbox only (/tmp/pw/*.png); not committed.

### Observation (not a criterion failure): junction is hard to drag
A junction's `in` and `out` handles (8 px) sit over the centre of a 20 px circle. A mouse drag that starts on the centre or right of the centre (offsets 0, +6, +8, +9 px horizontally) starts a connection instead of moving the node: the junction did not move. Starting the drag at -7 px horizontally or +-7 px vertically moves it, and snapping works (it moved 50px per 50px drag). The developer flagged this risk. Suggest the developer shrink or offset the junction handles; not blocking AC1-AC4, since the junction can still be moved and connected.

## Acceptance criteria coverage
AC1 (add, move, delete, connect), AC2 (snap), AC3, AC4: covered by the browser run above; AC3/AC4 and add/handles/snap also by automated tests. Uncovered criteria: none. No automated test performs a pointer drag (jsdom); drag, snap and keyboard Delete were covered only in the real browser run.

## Handoff notes
- Handoff steps were followable. Its statement that the `in`/`out` handle centres sit at (X, Y+20)/(X+80, Y+20) was consistent with observed pipe ends.
- The handoff says new nodes appear "one grid cell diagonally from the previous": the nudge is (20,20) only when the cell is taken, matching the "Dev deviation" note.
- Branch is `wt/t_92ba15ab`, not `feat/t9-canvas` as the card body names (as the developer disclosed).
- Counts: only my file changes them (170 to 174, 11 to 12 files); the dev docs describe the dev head.

## CI
See the verdict on the card (checked after push with `gh pr checks`).

---

# Round 1 re-check (head 8535267, dev fixes 1-5)

## Commands
```
cd ui && npm run lint && npx tsc -b && npm test && npm run build
```
Result: lint and typecheck clean, `12 files, 178 tests passed`, build ok. No new Vitest files were added this round: the developer's 4 new cases (junction drag snap through `snapJunctionChanges`, handle CSS centring, PipeEdge `M` start at handle centre) cover change items 1-4 at unit level, so counts in the docs (12 / 178) stay correct.

## Real Chromium re-check (Playwright headless Chromium, real mouse events, Vite dev server)
Script: `docs/tasks/t_92ba15ab/evidence/chromium_recheck.js`; screenshot `evidence/chromium_recheck.png`. Zoom 1, no pan; coordinates converted to flow space.

| Check | Result |
|---|---|
| Drag B1, CH1, C1 six times each (odd offsets): wrapper X/Y multiples of 20 after every release | pass (e.g. B1 -> (20,120), (60,80); C1 -> (440,160), (400,220)) |
| Drag J1 six times, sampled mid-drag and at release: stored position (wrapper+10) multiple of 20 at both | pass (mid-drag (300,340), (300,320), (320,300), (280,340)...; release (260,320)) |
| J1 visible circle centre equals stored position (wrapper+10) | pass |
| J1 `in` and `out` handle centres identical and equal to the circle centre | pass (both (260,320)) |
| Component handle centres: in = (X,Y+20), out = (X+80,Y+20), on the 20 grid | pass (B1 in (0,100) out (80,100)) |
| Pipe `d` start/end equal source/target handle centres | pass: P1 `M80 100 ... 260 320` (B1 out -> J1), P2 `M260 320 ... 400 200` (J1 out -> C1 in) |
| `marker-end` arrowclosed present on every pipe; arrow at target end | pass |
| Invalid duplicate target (CH1 out -> C1 in, port used) refused | pass, 2 edges only |

Off-grid findings: 0.

## Observations (not failures)
- The pipe now ends at the handle centre, so the arrowhead tip sits under the 8 px target `in` dot and is only partly visible at a component target. That is a consequence of requirement 3 as written.
- Junction still must be grabbed away from its centre/right (handles overlay the circle); drags starting at the right edge, 2 px inside, worked. Unchanged from the earlier observation.
- Dev claimed it could not browser-verify; the tester did here.

## Coverage
Required changes 1-5 each covered: 1 (browser + junction drag unit test), 2 (browser + handle CSS unit test), 3 (browser + PipeEdge unit test), 4 (the Vitest cases exist), 5 (docs counts 12 / 178 match the suite, AC2 steps separate the four measurements). Uncovered: none.
