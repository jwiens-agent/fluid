# P2-T13 test report: pipe segment selection and dragging

PR #31, developer commit 12d6a05. Tester adds only test files, this report and the browser harness copy.

## Commands and results

In `ui/`: `npm run lint` clean; `npm run typecheck` clean; `npm test` 40 files, 982 tests pass (developer 978/39 plus 4 tester tests); `npm run build` succeeds. Targeted: `npx vitest run src/canvas/select` 33 passed.

Real browser: `npx vite --port 15131` from the worktree, then `node docs/tasks/t_bfcb0c7a/browser-harness/run.js` (Playwright core, headless Chromium, installed in /tmp). Result: 35 checks, 0 fail. The harness reads the store through the dev server (`import('/src/store.ts')`) to check document, selection, history and notice; all pointer input is real mouse input except case 13 (see below).

## Automated tester tests (`ui/src/canvas/select/segmentGestures.tester.test.tsx`, 4 tests, all pass)

| Case | Result |
|---|---|
| Every segment of P1 has a hit path; clicking each selects P1, highlights it, Inspector shows pipe P1, no undo entry | pass |
| Clicking a segment of P2 moves the Inspector to P2 | pass |
| Drag of P1 sideways across P2 to P4 and the coil column (real hit paths): a/b, nodes, components, pipe count unchanged; only P1 route changes; one undo entry | pass |
| R-VALID through the Canvas DOM: refused, doc identical, no history, gesture null, notice text rendered | pass |

The developer's 29 tests also pass.

## Real-browser cases (P2-8a, ac5-bent, P1)

| # | Case | Result |
|---|---|---|
| 1 | Click each of 4 segments: P1 selected, halo, Inspector id P1, Undo stack empty | pass |
| 2 | Vertical x=10 right 2: route (9,11)(12,11)(12,8)(13,8)(13,10); live preview path moved while stored doc unchanged; one undo step; still selected | pass |
| 3 | Horizontal middle up 2 with 1.5 cells sideways: route (…)(10,6)(13,6)(…); sideways ignored | pass |
| 4 | First segment (at B1) down 2: B1 end kept, jog added | pass |
| 5 | Last segment (at J1) right 2: J1 end kept, jog added | pass |
| 6 | Open end (`a` removed) moves with segment, no jog, `a` stays absent | pass |
| 7 | Vertical right 3: zero-length run removed, route (9,11)(13,11)(13,10) | pass |
| 8 | Six drags across other pipes and the coil column (e.g. 12 cells right onto x=22): every pipe's a/b, nodes, components, pipe count unchanged | pass |
| 9 | One Undo restores the document exactly (deep equal); Redo reapplies | pass |
| 10 | Press, 2 to 3 px wobble, release: no change, no undo entry, stays selected | pass |
| 11 | Ctrl+click P2 adds it (no drag despite moving), Shift+click removes it, no history | pass |
| 12 | Delete removes whole pipe, one undo step | pass (see note 2) |
| 13 | R-VALID: pipe at y=999999, drag 3 cells down: doc identical, no undo entry, notice "That move would leave the drawing area."; 1 cell down gives y=1000000 | pass (see note 1) |

Every orthogonality check (each step shares exactly one coordinate) passed for cases 2 to 5 and 7. Screenshots were taken in /tmp/pw13 (not committed).

## Acceptance criteria coverage

All eight P2-8a points (select and highlight with Inspector, sideways drag with neighbours following, attached ends with jog, open ends, zero-length removal, no connection, one undo step, R-VALID refusal) are covered by at least one automated test and one browser check. Uncovered: none.

## Notes on the handoff

1. Case 13 cannot be driven with the real mouse: at y=999999 the segment sits at about 2e7 px, and Chromium's `elementFromPoint` returns the pane there, so no press reaches the hit path. I panned the real viewport there and dispatched PointerEvents on the real hit path instead. The handler, store and notice are real. This is a browser limit, not a defect in the change. The handoff step "load a doc and drag" assumed a normal mouse would work; it will not at that distance.
2. Handoff case 12 says Delete: the Delete key did nothing in this branch (keyboard shortcuts belong to P2-T10, not merged here), so the harness used the store's `deleteSelection`, which is what the key will call. Not a defect.
3. The handoff's "Undo stays disabled" and "Press Undo" assume a toolbar; there is no Undo button on this branch, so undo and redo were called through the store.
4. The handoff said the harness setup uses File > Open; I loaded the document through localStorage instead.
5. `stubs.test.tsx` was edited outside the plan's Files list; it was flagged and is a one-row removal. Accepted.
6. Counts: I updated TEST_HANDOFF.md, OWNER_GUIDE.md and the PR body to 40 files / 982 tests.

## CI

See the verdict on the card for the `ci` and `portability (windows)` results on the final head.

## Round 1 re-verification (head d74e0a1: merge of main ac09fc9 plus the Esc/undo cancel fix)

Commands, in `ui/`: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`: all clean; 52 files / 1129 tests pass (includes the developer's 6 "cancelling a drag (Esc, undo)" tests and my 4 earlier tester tests). `git merge-tree` of the branch with origin/main (ac09fc9, still the tip) is clean.

Real browser (headless Chromium, Playwright core in /tmp/pw13, `npx vite --port 15131`; real mouse and keyboard input):
- `node docs/tasks/t_bfcb0c7a/browser-harness/run.js`: all earlier P2-8a checks (cases 1 to 13), 35 checks, 0 fail, with P2-T10's real selection and keyboard handling on the branch.
- `node docs/tasks/t_bfcb0c7a/browser-harness/run-round1.js` (new): 12 checks, 0 fail.

| # | Case | Result |
|---|---|---|
| R1 | Press segment, move 2 cells, Esc (preview gone, gesture null), release: route unchanged, no history, no notice | pass |
| R2 | After Esc move further and release: preview does not return, nothing committed; a fresh drag afterwards commits exactly once | pass |
| R3 | Commit a drag, press another segment, move, Ctrl+Z, release: doc equals the undone doc, no history entry, no other segment moved | pass |
| R3b | Ctrl+Z after press, before any move, then move and release: nothing committed | pass |
| R4 | Control without Esc: exactly one undo step; Ctrl+Z restores the original | pass |

Uncovered criteria: none. Handoff notes: the TEST_HANDOFF round-1 table was clear and accurate; the command counts match.

## Round 1 re-verification on head 868cbed (timeout change)

- Diff 0eca9ec..868cbed: only `ui/src/model/pipeTool.test.ts`, `})` -> `}, 30_000)` on the G1 to G3 randomized test. Assertions and iterations untouched.
- Merges cleanly into current origin/main (git merge-tree).
- `tsc` clean, `eslint src` clean, `npm run build` ok, `vitest run`: 52 files / 1129 passed.
- Browser: `run.js` 35 checks, 0 fail; `run-round1.js` 12 checks, 0 fail (Esc and Ctrl+Z mid-drag commit nothing).
- CI on 868cbed: `ci` pass, `portability (windows)` pass, `portability (macos)` pass (ignored by owner decision).
- Note: lint run from `ui/` root picks up the untracked `ui/.vite/` dep cache created by vite and reports 2 errors there; not a source issue.
