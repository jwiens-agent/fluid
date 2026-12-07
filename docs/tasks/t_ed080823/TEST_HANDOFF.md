# P3.2-T6 Test handoff

Branch `feat/p3-2-t6-editing-prefs` (local worktree branch `wt/t_ed080823`), from main 55d9f1c.
Criteria: PLAN Part 5, task P3.2-T6, AC1–AC5. Ignore `portability (macos)`; the final head needs green `ci` and `portability (windows)`.

## Setup

```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

Expected: lint and typecheck clean, 1762 tests pass (1730 existing + 32 new: 18 in `nudgeStep.test.tsx`, 14 in `deleteGuard.test.tsx`), build OK.

Real browser: terminal 1 `cargo run -p fluid-api`; terminal 2 `cd ui && npm run dev`; open http://localhost:5173, **Open file…** `schema/examples/v2/valid/ac5-bent.json`.
Its counts: deleting Boiler B1 removes 3 objects (B1, P1, P8); Coil C1 removes 3; junction J1 removes 5.

## Cases

| # | Test | Input | Expected | AC |
|---|---|---|---|---|
| 1 | Shift step, component | step 5; select Coil1; Shift+Right; Ctrl+Z | +5 x, one history entry; one Ctrl+Z restores | 1, 5 |
| 2 | Steps 2, 5, 10, all four directions | Shift+arrows | move = step × direction | 1, 5 |
| 3 | Junction and segment | select J1, then a pipe segment; Shift+arrow; Ctrl+Z after each | moves by step; one undo each | 5 |
| 4 | Plain arrow | any step; Right | moves 1 | 1 |
| 5 | Mixed selection | component + segment, Shift+Right at step 5 | equals `moveSelected(..., {x:5,y:0})` | 1 |
| 6 | Refusal | junction at x 999998, Shift+Right at step 5 | doc unchanged, "move refused" notice | 1 |
| 7 | Nothing selected | Shift+arrow | nothing happens | 1 |
| 8 | Delete guard off (default) | select B1, Delete | no dialog, deleted | 2 |
| 9 | Guard on, N=2, keyboard | select B1; Delete, then Backspace | dialog "Delete 3 objects? You can undo this with Ctrl+Z."; Cancel: nothing changes; OK: deleted, one Ctrl+Z undoes | 2, 5 |
| 10 | Guard on, N=2, Inspector | select B1 (Details), B1+J1 (MultiView), C1+C2 (SameTypeView); click Delete | same as 9 for each | 2, 5 |
| 11 | Boundary | N=5: delete J1 (5 objects) | no dialog; 6 or more asks | 2 |
| 12 | Grid | untick Show grid; reload; tick; reload | grid lines gone / back, persisting | 3, 5 |

## Edge cases

- Cut (Ctrl+X) is never guarded.
- Cancel must leave selection intact.
- Placement at a grid point gives the same drawing with the grid hidden.

## Full suite

`cd ui && npm test` → 1762 passed. Only `Canvas.tsx`, `keyboard.ts`, `Inspector.tsx`, `SameTypeView.tsx`, `deleteGuard.ts` and the two new test files are touched; no existing test is edited.

Evidence goes under `docs/tasks/t_ed080823/tester/`. Before PASS, check `headRefOid` equals your local HEAD and quote the CI job conclusions.
