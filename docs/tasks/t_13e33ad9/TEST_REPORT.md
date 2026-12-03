# P2-T12 TEST_REPORT (tester)

Developer head: `6921c1d`. PR #30. Tester adds `ui/src/canvas/pipe/pipe.tester.test.tsx` (9 tests), this report, the browser harness copies in `browser-harness/`, and updates the test counts in TEST_HANDOFF.md, OWNER_GUIDE.md and the PR body (45 files, 1045 tests = 1024 main + 12 developer + 9 tester). No application code changed.

## Commands run (in `ui/`)
- `npx vitest run src/canvas/pipe` : 21 pass (12 developer + 9 tester)
- `npm run lint` clean, `npm run typecheck` clean, `npm test`: **45 files, 1045 tests pass**, `npm run build` ok.
- Real browser: Playwright + headless Chromium from /tmp, against a throwaway merge of this branch with PR #28 (T11, Pipe button) and PR #29 (T10, Esc key), served by vite. Run: `node browser-harness/t12.js` and `node browser-harness/t12b.js` (URL set in lib.js). Not committed: the merge.

## Cases
| Case | Result |
|---|---|
| Developer cases 1-12 (handoff table) | PASS (all 12 in pipe.test.tsx) |
| P2-6 AC5 by clicks only (unit): 10 pipes, 4 junctions each with 3 pipes, no open ends, each connector used once, valid doc | PASS |
| P2-6 supply/return connectivity matches AC5, supply never joins return | PASS |
| P2-6 undo of last pipe = 8 pipes, 3 junctions (landing on a pipe plus its split is one history step) | PASS |
| P2-7 crossing without click: 0 junctions, first pipe JSON unchanged | PASS |
| P2-7 end on pipe: exactly 1 junction, 3 pipes touch it, original split | PASS |
| P2-8 Esc leaves open end; second Esc selects; later clicks do nothing | PASS |
| P2-8 Esc with only a start point adds no pipe | PASS |
| Occupied connector (out and in): notice, draft kept, draft still completes | PASS |
| Connector to its own other connector: refused, draft kept | PASS |
| Browser P2-6: AC5 drawn with clicks (bends on empty grid, ends on connectors, 4 junctions by landing on pipes); localStorage JSON: 10 pipes, 4 junctions x3, no open ends, all 8 connectors once, B1.out reaches every coil in and every coil out reaches B1.in | PASS (7 checks) |
| Browser P2-7 crossing: 0 junctions, 2 pipes, first pipe unchanged; end on pipe: 1 junction, 4 pipes | PASS |
| Browser P2-8: draft, Esc leaves pipe with open `b`, tool still Pipe; second Esc turns Pipe off; click afterwards starts no draft | PASS |
| Browser occupied connector: notice "Connector B1 out already has a pipe", draft kept, no pipe added | PASS |
| Browser L preview: `M200 300 L380 300 L380 200`, `...L500 300 L500 380`, `...L220 300 L220 520` for three pointer positions (horizontal first, follows pointer); target ring on hover with no draft | PASS |

## Full suite
45 files, 1045 tests pass.

## Acceptance criteria coverage
All criteria in the card (P2-6, P2-7, P2-8, refused clicks keep draft with notice, L preview, no edits to store.ts / PipeLayer.tsx / model) are covered. Not covered: Calculate on the AC5 drawing against the real engine (optional; the sandbox has no Rust, no cargo).

## Handoff notes
- Handoff said AC5 gives "4 junctions, 3 pipes each"; true for this click-drawn layout (10 pipes). The fixture `ac5-parallel-coils.json` has 2 junctions and 8 pipes; both are the same topology, so "match the fixture" is not the check.
- Esc in a real browser needs T10 (PR #29); on this branch alone it does nothing (as the handoff says). The Pipe button needs T11 (PR #28). Both were merged only in my throwaway checkout.
- Persistence autosave is debounced (~800 ms), so a browser test reading localStorage must wait.
- A pipe from a coil connector to its own other connector is refused with "A pipe cannot connect an object to itself" (not "double back" as in a different route).
- Developer edited `ui/src/canvas/stubs.test.tsx` (outside `pipe/**`); flagged by the developer, fine. It conflicts textually with T11's edit of the same file (PR #28); merge order will need a manual resolution.

## CI
See final result in the card summary.
