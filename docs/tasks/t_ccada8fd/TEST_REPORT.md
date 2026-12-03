# TEST_REPORT: P2-T16 Files and v1 drawing migration (card t_ccada8fd, PR #33)

Developer head 5286055. Tester adds only test files and docs.

## Commands
```
cd ui && npm run lint && npm run typecheck && npm test && npm run build
npx vite --port 15176 &            # dev server of this branch
cd /tmp/pw16 && node run.js        # Playwright + headless Chromium (script copied to docs/tasks/t_ccada8fd/browser-check.cjs)
```
Result: lint clean, typecheck clean, build OK. **Full suite: 41 files, 985 tests pass** (950 main + 19 developer + 16 tester).

## Real browser (Playwright, headless Chromium): 35/35 checks pass
| Case | Result |
|---|---|
| 1 P2-8c: Open ac5-bent.json asks "Replace the current drawing with ac5-bent.json?" | PASS |
| 1 Save to file downloads `fluid-drawing.json`; content = `JSON.stringify(doc,null,2)+"\n"`; all 92 x/y integers | PASS |
| 1 New drawing, then Open the saved file: confirm names the file; store doc and `fluid.drawing.v2` (after autosave) byte-identical to the original | PASS |
| 1 Opening is one undo step (one `undo()` returns the pre-open state) | PASS |
| 2 Cancel in confirm: drawing unchanged, no undo entry | PASS |
| 3 Invalid files (not JSON, `{"version":2,"components":"x"}`, all 10 files in `schema/examples/v2/invalid/`): no confirm shown, alert names the file with a readable reason, drawing and history untouched; Dismiss clears | PASS (12 files) |
| 4 P2-10: v1 only in `fluid.drawing.v1`: no prompt, no notice, converted to v2 grid ints equal to the v2 fixture | PASS |
| 4 v1 key byte-identical after load and after an edit; edit writes `fluid.drawing.v2` | PASS |
| 4 Calculate request body from the v1-loaded drawing equals the body from the v2 fixture | PASS (see note 1) |
| 5 Open v1 `.json` file: confirm, migrated to v2 | PASS |
| 6 v2 wins over v1; broken v2 + valid v1: empty drawing, notice, both keys untouched | PASS |
| Edge: v1 key not JSON gives empty + notice, key untouched; same file opened twice; open-end.json loads | PASS |

## Automated tests added: `ui/src/storage/files.tester.test.tsx` (16 tests)
- every `schema/examples/v2/invalid/*.json` refused via `openDrawingFile`: no confirm, message names file, doc and history unchanged (one test per file in the folder)
- every v1 example in `schema/examples/valid/` that has a v2 twin migrates to exactly that v2 document, one undo step
- v1 key loaded converted; after an edit and autosave v2 is written and v1 stays byte-identical

## Acceptance criteria coverage
All criteria in the card (P2-8c file part, refused file with no prompt, P2-10 key and file migration, v1 key never written or deleted) are covered by at least one browser check and one automated test. Uncovered: none.

## Notes on the handoff
1. The engine (`cargo`) is not available in the sandbox, so "Calculate gives the v1 AC5 numbers" could not be checked against real engine output. Substituted: the POST body sent to the engine equals the one sent for the v2 fixture.
2. Keyboard Ctrl+Z is not wired on this branch (P2-T10 owns it), so the undo step was checked through the store `undo()`, which the handoff's "one undo step" claim concerns.
3. Handoff step 1 "Open file of ac5-bent.json then Save" works as written. Counts in handoff/OWNER_GUIDE/PR body were updated to 41 files / 985 tests.

## CI
See final section appended after the run.
