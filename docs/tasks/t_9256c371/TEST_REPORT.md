# T15 test report

Card `t_9256c371` · PR #112 · tested head `0f585eb` (developer) on `feat/v2-1-1-t15`, 2026-12-24.

**Result: all 14 handoff cases pass and all four acceptance criteria are covered.** No application code changed.

## Cases

"U" is `ui/src/canvas/nodes/dutyCheckbox.tester.test.tsx` (18 new tests: the whole app, real dialog clicks).
"B" is `browser/duty-check.tester.mjs` (new: real Open file… and Calculate buttons, real API).

| # | Case | Result | Covered by |
|---|---|---|---|
| 1 | Clean browser: four boxes, all ticked | pass | U, B |
| 2 | Untick Duty: lines go at once, numbers stay | pass | U, B |
| 3 | Unticked and ticked survive a reload | pass | U, B (unticked), developer's browser script (both) |
| 4 | Reset to defaults ticks Duty | pass | U, B |
| 5 | Missing or invalid `showDuty` loads on, other values kept | pass | U |
| 6 | No drawing, undo or result change | pass | U |
| 7 | Duty alone: C1, C2, R1–R3 only | pass | U, B |
| 8 | Water view: C1, C2, not CH1 or pipes | pass | U, B |
| 9 | All four off: no cards, both views | pass | U, B (Airside) |
| 10 | Dimmed Direct load coil: no duty in Airside | pass | U |
| 11 | Editing a room load clears results and duties | pass | U |
| 12 | Show results off and on | pass | U, B |
| 13 | Inspector keeps duty and values | pass | U |
| 14 | Geometry at zoom 1 with three, two, one, zero lines | pass | B: C1, C2, R1–R3 (Airside), C1, C2 (Water) |
| extra | Same geometry at zoom 0.50 and 2.00 | pass | B |

## Acceptance criteria

| Criterion | Cases | Covered |
|---|---|---|
| 1 checkbox default, persistence, reset, no drawing effect | 1–6 | yes |
| 2 where Duty appears and does not | 2, 7–11 | yes |
| 3 Show results and the Inspector | 12, 13 | yes |
| 4 position, centring, first line, size | 14; text sizes 8, 11, 16 pt in the developer's script | yes |

Uncovered criteria: none.

L87: the edits to existing tests match the ones the plan names. No other existing test file was edited.

## Commands and results

From `ui/`, with `TMPDIR` under `~/scratch/t_9256c371/`:

```bash
npm ci
npm test --silent                 # developer head: 3248 passed, 173 files
                                  # with the new tests: 3266 passed, 174 files
npm run typecheck                 # exit 0
npm run lint                      # exit 0
npm run build                     # exit 0 (the usual chunk-size warning)
npm test --silent -- src/canvas/nodes/dutyCheckbox.tester   # 18 passed
```

Browser: `fluid-api` on 127.0.0.1:18931, Vite on 127.0.0.1:15931, headless shell from
`/opt/playwright` (newest found). Both servers are stopped.

```bash
node duty-check.mjs         http://127.0.0.1:15931/ <repo> <out>   # developer's: 12/12 ok, exit 0
node duty-check.tester.mjs  http://127.0.0.1:15931/ <repo> <out>   # tester's: 8/8 ok, exit 0
```

`duty-check.tester.mjs` needs `playwright-core` beside it and `CHROME` set, as in the handoff.

CI runs on the push that carries this report; its result is in the card's handoff.

## Handoff notes

- The handoff says the developer's browser script covers all cases but 10 and 11. It does not check case 8's
  Duty-only Water view (it measures Water C1 only). U and B now cover it.
- Otherwise the handoff was clear, and its expected counts matched.
- Not tested: Safari, Firefox.
- As the developer noted, `docs/OWNER_GUIDE.md` still lists three checkboxes (T14 updates it).
