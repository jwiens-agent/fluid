# Test report: component click priority (t_ab29f549)

Code under test: `025eb92` (PR #67, branch `fix/component-click-priority`). No application code changed by the tester.

## Automated (ui/)
Commands: `npm ci; npm run lint; npm run typecheck; npm test; npm run build`
- lint, typecheck, build: clean. Full suite: **91 files, 1823 tests passed** (1812 existing + 11 new in `componentHitPriority.test.tsx`).
- With `gestures.ts` temporarily swapped back to origin/main (then restored), the new file gives 7 failed / 4 passed: B1, C1, C2, C3 centre clicks, Ctrl-click, single drag and selection drag fail. This matches the developer's claim. The pipe-outside-box and port-press cases pass both ways, as intended (regression guards).
- `git diff origin/main` touches only `gestures.ts` (+22/-1), the new test file and docs. No existing test edited.

## Real Chromium (Playwright; UI via `npm run dev` on 127.0.0.1:5173), `ac5-parallel-coils.json`, Light and Dark
Scripts and screenshots: `docs/tasks/t_ab29f549/tester/` (`browser_checks.py`, `browser_delete_guard.py`, `browser_port_pipe.py`, `lib.py`, `*.png`).
All cases below PASS in both themes:

| Case | Result |
|---|---|
| Centre click B1 / C1 / C2 / C3: Inspector header | Boiler / Coil / Coil / Coil (before the fix: Pipe) |
| Shift+Right on C1 after the centre click | moves x 512 -> 612; Ctrl+Z restores |
| Ctrl-click C2 centre with B1 selected | "2 Objects Selected" (B1 and C2) |
| Drag from C3 centre | C3 moves (512,408 -> 592,448), header Coil |
| Drag from C2 centre with {B1, C2} selected | both move together |
| Esc mid-drag from C1 centre | C1 does not move |
| Delete on C1, confirmation on (threshold 2) | prompt "Delete 3 objects? You can undo this with Ctrl+Z."; accepted, C1 removed. Default prefs: removed without prompt |
| Click the vertical pipe segment outside any box (x=292) | header Pipe |
| Box selection over the drawing | "14 Objects Selected" |
| Pipe tool, press on a new Chiller's out port | pipe starts and rubber-bands (`*-port-pipe.png`) |

## Coverage of acceptance criteria
All covered: click, Ctrl-click, drag, selection drag, Inspector, Shift+Right, Delete guard, ports/pipe tool, pipes outside boxes, box selection, Esc cancel, both themes. Not exercised by hand: open-end grips and junctions (the fix only rewrites `segment` hits when the select tool is active, so those paths are untouched). Hover (item 3): there is no hover feedback, so nothing to check.

## Handoff notes
- Opening a file raises a native "Replace the current drawing?" dialog; the scripts accept it. Not mentioned in the handoff.
- The handoff cites P5 "x = 18 grid" for the outside-box click; I used the vertical B1 -> J2 pipe at screen x=292.
- The fix runs `getBoundingClientRect` over all `.component-node` on each select-tool press on a segment: O(components), fine at this size.
- The sandbox browser tool blocks localhost, so the real-Chromium run used Playwright in the terminal.

## CI
Recorded in the card summary (checks on the final head sha).
