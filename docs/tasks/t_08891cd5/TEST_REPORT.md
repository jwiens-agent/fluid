# Test report: V2.1.1-T7 Results show the derived duty

Card t_08891cd5 · PR #107

## Round 2: tested head 042e820

### Verdict: PASS locally (CI result is in the card's completion note)

The round 1 finding (no duty on the canvas cards) is fixed. All live canvas cases and automated tests pass.

### Live cases (headless Chromium, dev server and live API)

| # | Case | Result |
|---|---|---|
| 7 | rc-s Airside: C1, C2, R1, R2, R3 "Duty: Cooling" as last line; none on duct junctions | pass |
| 8 | rc-s Water: C1, C2 Cooling; none on CH1, junctions | pass |
| 9 | ac5-parallel-coils Water: C1-C3 Heating; none on B1 | pass |
| 10 | rc-r2 Airside: C1, R1 Heating | pass |
| 11 | zoom 0.51, 1, 1.95: 13.33 px on screen, centred, gap 0.05 px below the card, no overlap with it | pass |
| 12 | Show results off (no duty), then on | pass |
| 13 | Mass flow unticked: duty moves up one line; all unticked: no card, no duty | pass |
| 14 | R1 load edited after Calculate: all cards and duties gone | pass |
| extra | rc-s with R2 User 600 CFM load 0: R2 None, others Cooling | pass |
| extra | Dark theme: same colours as the card, legible; no page errors | pass |

Cases 1-6 (Inspector) passed live in round 1 and were not repeated by hand; they are covered by the automated tests, which all pass.

### Observation (not a failure)

In rc-s at zoom 1 a duct runs across the Conference room's (R2) "Duty: Cooling". The handoff and card comment already say that taller cards can be covered by objects below them. The duty does not overlap its own card's lines. Moving cards is out of scope (SPEC Phase 3.1).

### Automated tests added

`ui/src/canvas/nodes/dutyCard.tester.test.tsx`, 7 cases, all pass: case 10, zero-load room with live results, duty not part of any card line (both views), case 14, case 13.

### Criteria coverage

| AC | Covered by | Result |
|---|---|---|
| 1 | `dutyCard.test.tsx`, `dutyCard.tester.test.tsx`, `duty*.test.ts(x)`, live 7-10 | pass |
| 2 | `dutyCard.test.tsx`, `duty.test.ts`, `dutyDisplay.test.tsx` (made-up result) | pass |
| 3 | existing tests unedited; card-line test; no engine, api or schema changes | pass |

No criterion lacks a test case.

### Commands and results

| Command | Result |
|---|---|
| `cd ui && npx vitest run duty` (with tester tests) | 5 files, 50 passed |
| `cd ui && npm test` | 159 files, 3008 passed |
| `npm run lint`, `typecheck`, `build` | clean |
| `cargo test --workspace` | 673 passed, 0 failed |
| `git diff c92d139 --stat -- engine api schema` | empty |

### Handoff notes

No errors found. The open question (a "Duty" card-value checkbox, SPEC R16.3) stays for the architect.

## Round 1 (history): tested head 80ad3a06, FAIL

The Inspector part passed (live cases 1-6, 8 tester tests in `ui/src/results/duty.tester.test.tsx`), but the canvas result cards showed no duty, which the PLAN V2.1.1-T7 Build item requires. Fixed in 042e820.
