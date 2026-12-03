# TEST_REPORT: P2-T14 Pipe rendering: crossings, open ends, flow direction

Tested head: developer `8efbf4c` plus tester files only (`ui/src/canvas/pipeRendering.tester.test.tsx`, this report). PR #34.

## Result: PASS (see CI section for the final gate)

## Commands run (in `ui/`)
```
npm run lint        # clean
npm run typecheck   # clean
npm test            # 54 files / 1152 tests pass (1129 main + 18 developer + 5 tester)
npm run build       # clean
```

## Automated cases (tester, `pipeRendering.tester.test.tsx`, 5 tests, all pass)
| Case | Criterion | Result |
|---|---|---|
| ac5-bent: exactly one 12 px break per crossing, always in a vertical segment | P2-7 | pass |
| ac5-bent: every segment keeps one whole hit path (T13 intact) | P2-7 / T13 | pass |
| ac5-backwards (junctions): breaks equal the crossing count | P2-7 | pass |
| ac5-bent has no open ends; clearing one pipe end gives exactly one cap | P2-8 | pass |
| Mixed a_to_b / b_to_a result: each arrow follows its own direction; none without a result, none after `setResult(null)` | P2-9 | pass |

Developer's 18 tests in `pipeRendering.test.tsx` also pass, including the 500-pipe crossing test (30 s timeout).

## Real-browser checks (Playwright + headless Chromium in /tmp/pw14, light and dark)
Engine: real `fluid-api` (Linux aarch64 binary from the P2-T3 tester worktree t_f1e619e1, which has the direction solve), proxied by `vite` from this worktree on port 15190. Rust is not installed here, so I did not build from this commit. The PR does not change the engine.
Every case below passed in both light and dark (script reported ALL PASS).
| Check | Result |
|---|---|
| Two pipes drawn so they cross with no click: 0 junctions, 2 pipes; each crossed vertical has one 12 px break (`L380 266 M380 254`, `L300 294 M300 306`); horizontals are unbroken | pass |
| End a pipe on a pipe (junction): 1 junction, 3 pipes, no pipe has a break | pass |
| Pipe left open (Esc): one red cap at end b, uses `--error` (light rgb(198,40,40), dark rgb(255,107,107)), tooltip "Open end: connect it or delete the pipe" | pass |
| Issues tab, before Calculate: "Drawing" group with "ERROR P1 ... (end b)"; clicking selects P1 | pass |
| Open end connected: cap and Drawing group both disappear | pass (connection done by editing the doc in the store, see notes) |
| ac5-backwards before Calculate: 0 arrows, 0 labels | pass |
| ac5-backwards after Calculate with the real engine: 8 pipes, 8 arrows, all `b_to_a`; each arrow's tip points opposite the pipe's drawn longest segment, matching the engine result | pass |
| Labels do not cover any junction centre (T12 design note) | pass |
| Any edit (move a component) clears the arrows | pass |
| T13: click a vertical segment of a crossed pipe selects it; dragging it 40 px changes the document | pass |
| Screenshots of crossing, junction, open end, before/after Calculate in both themes were viewed | OK |

## Full suite
54 files / 1159 tests pass (round 1).

## Acceptance coverage
P2-7 (break on the vertical, none at a junction), P2-8 (canvas caps and Issues panel until connected) and P2-9 (no arrows before Calculate, engine direction after) are each covered by automated tests and by the browser checks. No uncovered criteria.

## Unclear or wrong in the handoff
- "Drawing group in the Issues panel at once" only holds with the Issues tab open: `IssuesPanel` is mounted only on that tab. The Inspector tab is the default, so the group is not visible until the user opens Issues. Not a defect, but the handoff should say so.
- The handoff does not say how to connect an open end in the real UI. There is no way to extend or re-attach an existing pipe. I connected it by editing the doc in the store. (Correction after review: per PLAN 16.7, starting or ending a new pipe on the open end creates a junction there and attaches the open end to it. That is connecting it.)
- ac5-backwards returns `b_to_a` for all 8 pipes, so a real-engine run cannot show mixed directions. The mixed case is covered only by the jsdom test.
- Cosmetic, not in the criteria: on ac5-backwards after Calculate, result labels of neighbouring pipes overlap each other and the coil node text, because the example is small and dense. Junction dots are visible.
- A stale `vite` from another job held port 15180 and served old code. I used `--strictPort` on a new port.

## CI
On head d59aae7 (developer 8efbf4c plus tester files): `ci` pass (1m6s), `portability (windows)` pass (2m20s), `portability (macos)` pass (ignored by owner decision). The report-only commit that records this reruns CI; it changes no code.
