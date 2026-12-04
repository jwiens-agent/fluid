# TEST_REPORT: P3-T6 Store switch-over (PR #46, developer head 9f185e5)

## Commands (in ui/)
- `npm run lint`: clean. `npm run typecheck`: clean. `npm run build`: built.
- `npm test` on the developer head: 65 files, 1404 passed. After adding my test file, the final run is below.
- `npx vitest run src/store.segments.tester.test.tsx`: 3 passed.
- Browser: `npm run dev -- --port 5199`, then `node docs/tasks/t_c89ac259/tester/browser-check.mjs` (playwright-core from /tmp/pw, headless Chromium): 23/23 checks pass.

## Cases
| Case | Result |
|---|---|
| U1-U12 (developer's `store.segments.test.tsx`, 36 tests) | PASS |
| T1 Right on P2:1 + P5:1: +1 each, one history entry, segments kept, undo restores (hand-computed routes) | PASS |
| T2 vertical segment + ArrowDown: no history, no notice | PASS |
| T3 delete with a segment selected removes the whole pipe, undo restores | PASS |
| B1 click one segment: one segment halo, pipe halo, Inspector shows the pipe | PASS |
| B2 Ctrl+click P2:3 and P5:1: three halos, Inspector "2 objects selected" | PASS |
| B3 Ctrl+press a selected segment and drag +2 cells: P2:1, P2:3 and P5:1 all move +2, all stay selected, one undo restores everything | PASS |
| B4 Esc mid-drag then release: doc unchanged, no notice, no undo step | PASS |
| B5 two vertical segments of different pipes, ArrowRight twice: +1 each press, two undo steps | PASS |
| B6 horizontal segment: ArrowRight changes nothing and shows no notice; ArrowUp moves it | PASS |
| B7 Delete on a segment removes its pipe; undo restores it | PASS |
| B8 plain click then drag of one segment moves it +1, one undo | PASS |
| B9 Esc clears the selection | PASS |

## Criteria coverage
1 (store tests), 2 (nudge on real Canvas, U11 and B5), 3 (Inspector, U12 and B2), 4 (Phase 2 behaviour, B8, ported tests), 5 (browser, B1-B9): all covered. None uncovered.

## Notes on the handoff
- The new test file is `.tsx`, not `.ts` as the card says. The developer explained why (typecheck rejects JSX imported from `.ts`) and it is acceptable.
- Documented interim gap, observed and not counted as a failure: a plain press (no Ctrl) on an already selected segment narrows the selection to it. A plain-press drag of the three selected segments moved only P5:1. P3-T7 owns this. To drag the whole selection, the press has to be a Ctrl+press, which the segmentGestures header describes.
- My first browser run had two mistakes in my own script: the Inspector text is case-sensitive ("2 Objects Selected" in innerText), and P3:1 overlaps P4:1 so the click hit P4. I fixed the script, and the app was not at fault.
- A drag of P2:3 (the last segment, at port C1 in) adds a jog segment at the port (`22,11 20,11`). This is expected route repair.

## CI
See the PR checks; the verdict is recorded on the card.

---

# Round 1 re-test (PR #46, developer head ef77ddf)

## Commands (in ui/)
- `npm run lint`, `npm run typecheck`, `npm run build`: clean. `npm test`: 67 files, 1413 passed.
- `npx vitest run src/store.loadDocument.tester.test.tsx`: 3 passed (new tester file).
- Browser: `npm run dev -- --port 5199` (port was taken, Vite used 5200), then `BASE=http://localhost:5200/ node docs/tasks/t_c89ac259/tester/browser-check.mjs` in headless Chromium: 30/30 pass.

## Cases
| Case | Result |
|---|---|
| B4b Ctrl-press drag of a segment, Esc with Ctrl still held, release: doc unchanged, no notice, no undo step | PASS |
| B4b mutation check: with keyboard.ts from 26ed546 put back temporarily, B4b FAILS (29/30). The test detects the old bug. Reverted afterwards. | PASS |
| B4c select P2:1, reopen same ac5-bent.json via the file input: P2:1 stays selected, doc unchanged | PASS |
| L1 loadDocument of an identical doc keeps P2:1 and P5:1 | PASS |
| L2 loadDocument without P5 drops only the P5 ref | PASS |
| L3 loadDocument with a changed P2 route drops the ref; resetDocument still clears | PASS |
| B1-B9 (earlier P3-1/P3-2 browser checks) re-run on the new head | PASS (all) |
| U1-U12 and T1-T3, plus developer's new Esc-with-ctrl/meta tests | PASS (in full suite) |

Uncovered criteria: none. Handoff: B4b and B4c steps are accurate and could be followed.
