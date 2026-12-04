# TEST_REPORT: P3-T8 Inspector: Connectors group (card t_3bcc97d6, PR #47)

Developer head 884efd1 plus tester files only. Verdict: see the end (CI result).

## Commands
In `ui/`: `npm run lint`, `npx tsc -b`, `npm test`, `npm run build` — all clean; **1467 passed (1467)** (includes the 19 new tests in `src/inspector/connectors.test.tsx`).

Real Chromium (headless, Playwright, chromium-1255), Vite dev server on :15199, fluid-api (`cargo run -p fluid-api`) on :8080 for Calculate:
`python3 docs/tasks/t_3bcc97d6/tester/browser_check.py` → **273/273 checks passed** (`tester/run.log`, `tester/results.json`).
Screenshots of the group (light and dark, every state) and pages are in `tester/shots/` (87 files).

## Browser cases (each run for boiler, chiller and coil)
| Case | Result |
|---|---|
| Default: switch off, Opposite sides + Horizontal checked only, 2 arrangement and 2 side pictures; markers in=left, out=right on canvas | PASS |
| Switch on/off, both themes: checkbox state, markers swap on canvas, picture triangles change (`points` differ), screenshots | PASS |
| Each picture: Vertical, Same side, Right, Bottom, Left, Top, Opposite sides, Horizontal; after each click exactly one Arrangement and one Sides radio checked, 2 (opposite) or 4 (same) side pictures, both canvas markers on the expected edge | PASS (light and dark) |
| Switched + Same side Left / Top / Opposite: markers on correct edges, in/out swapped | PASS |
| Switching keeps pipes attached: routes unchanged, pipe ends swap ports (P1 `X1 in`→`X1 out`, P2 `X1 out`→`X1 in`), no notice, pipe Inspector Ends reads `J1 ↔ X1 out`, one Ctrl+Z restores doc exactly | PASS |
| Side change, both ends piped: notice "Connector layout changed: 2 pipe sections removed.", only each moved end's last section removed, untouched pipe P0 identical, 2 open-end errors in Issues, one Ctrl+Z restores doc and errors | PASS |
| Side change, only the in end piped: notice "... 1 pipe section removed." (singular), 1 open-end error, one undo | PASS |
| No-op click on checked picture/arrangement: doc unchanged; later 3 undos (switch, arrangement, side) step back exactly one change each, no extra step from the no-ops | PASS |
| Reload, Save to file, Open file, Ctrl+C/Ctrl+V keep the layout | PASS |
| Pipe or junction selected: no Connectors group | PASS |
| No page errors during the picture/switch runs | PASS |
| Calculate AC5 (`ac5-bent`) default → 6 result cards; `connectors/valid/ac5-layouts.json` (non-default layouts) → identical results | PASS |
| AC5 with all 4 components switched through the Inspector: Calculated, component results identical to default | PASS (see note) |
| Control: side change on a coil in AC5 cuts pipes; Calculate refuses ("4 errors — see the Issues tab") | PASS |

Note (not a defect): after switching every component, the two junction cards trade temperatures (J1 164.7 F, J2 180.0 F). The pipes stay at the same spots, so J1 now meets the boiler's `in`; the loop is mirrored. The test asserts this exchange explicitly.

## Acceptance coverage
- Switch in/out checkbox: browser + unit. Two arrangement pictures with exactly one selected: browser + unit.
- Sides pictures follow the arrangement (2 vs 4): browser + unit.
- Pictures show in/out triangles and update with the switch: browser (points differ, screenshots) + unit.
- Removal notice with count and one undo step per change: browser + unit.
- Multi-selection (mixed rendering): unit tests only; the group is not shown for multi-selection in the app (P3-T9), as the handoff says. Not browser-verifiable here.
- No uncovered criteria.

## Handoff notes
- The handoff was accurate. Case 4 says a "multi-section pipe on a connector": every side change here moves both connectors of a single component, so the "only the moved ends" check was done by piping only the in end (1 removed) versus both ends (2 removed).
- Pictures are small (48x28 px); the triangles are only a few pixels but visible in both themes.
- macOS portability ignored per owner decision.
