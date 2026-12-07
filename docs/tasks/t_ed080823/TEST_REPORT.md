# P3.2-T6 Test report (tester)

PR: https://github.com/jwiens-agent/fluid/pull/61 · branch `feat/p3-2-t6-editing-prefs` · developer commit 84021da.

## Commands run

```
cd ui && npm run lint && npm run typecheck && npm test && npm run build
# real Chromium (Playwright), dev server on 127.0.0.1:5261:
cd ui && npx vite --port 5261 --host 127.0.0.1
cd /tmp/pw && NODE_PATH=/tmp/pw/node_modules node docs/tasks/t_ed080823/tester/ac5-browser.js
```

- lint clean, typecheck clean, build OK.
- **Full suite: 1762 passed (1762)**, including the 32 new tests (nudgeStep 18, deleteGuard 14).
- Diff checked against the file limit: only `keyboard.ts`, `deleteGuard.ts`, `Canvas.tsx` (Background line), `Inspector.tsx`, `SameTypeView.tsx`, the two new tests and the two docs. No T5 files touched.
- Code read: matches PLAN 47.2 / 47.3 / 46.5 (one `moveSelection` with step; `deleteCount` = size diff; `window.confirm` only when `confirmDeletes && count > N`; `<Background>` only when `showGrid`).

## Real Chromium AC5: 81/81 passed

Evidence: `tester/ac5-browser.js` (script), `tester/ac5-browser.log`, `tester/ac5-browser-results.json`, screenshots in `tester/`. Drawing: `schema/examples/v2/valid/ac5-bent.json`. State is read from the JSON tab.

| Case | Result |
|---|---|
| Shift+arrow steps 2, 5, 10 on component C2: Right moves x by step, Down moves y by step; plain Right moves 1; one Ctrl+Z per press restores (3 undos return the original doc) | PASS (all 3 steps) |
| Same on junction J2 | PASS (all 3 steps) |
| Segment selection: P2 vertical segment Shift+Right and P2 horizontal segment Shift+Down, steps 2, 5, 10, moved by exactly step; one Ctrl+Z restores the whole document | PASS |
| Delete confirm on, N=2, keyboard Delete and Backspace on B1: dialog is a real `confirm` with "Delete 3 objects? You can undo this with Ctrl+Z."; Cancel leaves doc and selection unchanged; OK removes 3 objects; one Ctrl+Z restores | PASS |
| Inspector Delete button: Details (B1), MultiView (B1+J1), SameTypeView (C1+C2): cancel changes nothing; accept removes exactly the number in the prompt; one Ctrl+Z restores | PASS |
| One pipe (1 object, at or below N): deleted with no dialog | PASS |
| Grid: default shows background; Show grid off removes it; still off after reload (checkbox unchecked); on again; still on after reload; localStorage holds nudgeStep 10, confirmDeletes true, N 2, showGrid true | PASS |

## Criteria coverage

AC1 (Shift step, plain 1, mixed/refusal/none) covered by nudgeStep.test.tsx plus browser; AC2 (guard) by deleteGuard.test.tsx plus browser; AC3/AC5 (grid, real browser) browser; AC4 (no other behaviour change) by full suite and diff scope. Uncovered: none. The mixed-selection and R-VALID refusal cases (handoff cases 5 and 6) were verified only in the developer's unit tests, not in the browser, which AC5 does not require.

## Handoff notes

- Handoff is accurate: counts (B1 = 3 objects) and commands worked as written.
- Note: a segment only moves perpendicular to itself, so Shift+arrow along its axis is a no-op; the browser script therefore uses a vertical segment with Right and a horizontal segment with Down.
- Note: undoing past the first edit also undoes the file load; the script stays inside its own undo steps.
- The junction sits under pipe hit areas, so a click in its centre selects a pipe; the script clicks a free corner. This is existing behaviour, not part of T6.

## CI

See the final section appended after the checks finish.
