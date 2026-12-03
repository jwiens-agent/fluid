# TEST_HANDOFF: P2-T14 Pipe rendering: crossings, open ends, flow direction

Branch `feat/p2-t14-pipe-rendering` (worktree branch `wt/t_152f5856`), card t_152f5856. Files changed: `ui/src/canvas/PipeLayer.tsx`, `ui/src/results/IssuesPanel.tsx`, `ui/src/results/issues.ts`, tests `ui/src/canvas/pipeRendering.test.tsx` (new, 18 tests) and one assertion changed in `ui/src/canvas/canvas.test.tsx`. No CSS, store or model edits (cap, arrow and label styling is inline in PipeLayer).

## Setup
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Full suite: **54 files, 1152 tests pass** (18 developer tests in `pipeRendering.test.tsx` and 5 tester tests in `pipeRendering.tester.test.tsx`; main had 52 files, 1129 tests).

## Automated cases (`ui/src/canvas/pipeRendering.test.tsx`)
| Area | Case | Expected | Criterion |
|---|---|---|---|
| Gap | H pipe (5,5)-(15,5), V pipe (10,0)-(10,10) | V path `M200 0 L200 94 M200 106 L200 200`; H path unbroken | P2-7 |
| Gap | upward V segment, two crossings | two breaks, correct order | P2-7 |
| Gap | on canvas | hit path still `M200 0 L200 200` (T13 intact) | P2-7 |
| Gap | junction on the crossing point | no break on any of the 4 pipes | P2-7 |
| Gap | T-touch | no gap | P2-7 |
| Open end | `openEnds` on partial/closed pipes | only unconnected ends listed | P2-8 |
| Open end | cap with tooltip, before Calculate | red circle at the end point, title "Open end: connect it or delete the pipe"; gone after connecting | P2-8 |
| Arrows | before Calculate / after / after setResult(null) / after an edit | 0 arrows / one per pipe / 0 / 0 | P2-9 |
| Arrows | drawn forwards vs backwards, a_to_b then b_to_a | arrow tip follows the engine direction | P2-9 |
| Arrows | ac5-backwards, fixed result (all `b_to_a`) | 8 arrows, all b_to_a, tips toward route start | P2-9 |
| Labels | horizontal / vertical longest segment | label offset beside arrow (above / right), not on the midpoint | T12 design note |
| Issues | open end before Calculate | "Drawing" group; click selects the pipe | P2-8 |
| Issues | engine `pipe_open_end` for the same pipe | not listed twice; kept if the doc has no open end there | P2-8 |
| Issues | "No issues." | only when no drawing and no engine rows | P2-8 |
| Perf | 250 H x 250 V pipes (62,500 crossings) | `crossings()` < 50 ms; timeout 30 s | section 19 |

## Real-browser checks (tester, Playwright + headless Chromium in /tmp)
Start the UI with `cd ui && npm run dev`. Build `fluid-api` with Rust if the sandbox has it (no installers); otherwise use a recorded engine response and say so.
1. P2-7: draw two pipes so one passes across the other with no click: a 12 px break appears on the vertical pipe. End a pipe on another pipe (junction): no break.
2. P2-8: draw a pipe and press Esc mid-draw: red open circles at the open ends, and a "Drawing" group in the Issues panel at once, before Calculate. Connect the end: both disappear.
3. P2-9: no arrows before Calculate. Load `schema/examples/v2/valid/ac5-backwards.json`, press Calculate: every pipe has an arrow along the engine's direction, with its label beside it. Edit anything: arrows vanish.
4. Repeat 1-3 in light and dark themes; screenshot the gap and cap in both.
5. Select a pipe and drag a segment: still works (P2-T13).

## Round 1 (architect decision) additions
Full suite now: **54 files, 1159 tests pass** (25 developer tests + 5 tester tests + main's 1129). Re-verify in the browser on the new head, light and dark, with the engine from README Quickstart:
6. Select the crossed vertical pipe, click a segment (active halo), and give it an engine issue: in each case every visible path (halos and issue outline) is broken at the crossing; the transparent `.pipe-hit` path stays continuous. Check before and after Calculate.
7. Reroute `ac5-backwards` P5 to `[(13,20),(18,20),(18,10),(21,10),(21,11),(24,11)]` (P3 crosses its longest vertical at (18,15)), Calculate: the arrow and label are at least 6 px clear of the crossing along the segment and the break at y 294..306 is open.
8. A horizontal pipe whose midpoint is a crossing: arrow and label moved away from it.
9. Hover just beside the open-end cap: `elementFromPoint` gives a `.pipe-hit` whose `g[data-pipe-id]` has a direct-child `<title>` with "Open end: connect it or delete the pipe", once, also after a Calculate that reports `pipe_open_end`.
10. Two coincident horizontal runs over one vertical: one break, no solid stroke through it.

## Edge cases
- A pipe with both ends open lists two Drawing rows ("end a", "end b").
- Gap is centred on the crossing even when the pipe is drawn upward.
- Engine `pipe_open_end` for a pipe not open in the document is still listed.

## CI
Final head needs green `ci` and `portability (windows)`. `portability (macos)` is ignored by owner decision.
