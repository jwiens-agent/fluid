# TEST_REPORT: P2-T7 UI model: routing

Head tested: 78f78a2 (developer) plus tester files. Tester file: `ui/src/model/routing.property.test.ts` (56 tests).

## Commands
```
cd ui
npx vitest run src/model/routing.property.test.ts   # 56 passed
npm run lint && npm run typecheck                   # clean
npm test                                            # 785 passed (678 base + 35 developer + 72 tester)
npm run build                                       # ok
```

## Cases (all PASS)
For each of the 8 `schema/examples/v2/valid` fixtures (7 tests each = 56):
- fixture satisfies invariant (orthogonal, non-zero, alternating, attached, no -0, parseDrawing ok and unchanged)
- 200 seeded random moves (small and large deltas, 1-3 objects), nudges and segment drags: invariants after each step, moved objects move exactly by delta, others stay, a/b never change, pipe ids unchanged, input not mutated
- 120 mixed +-1 nudges of all components and junctions drifting negative: final positions equal the sum
- junction-only nudges, each junction, 8 steps in all directions
- junctions mixed with components, 60 random selections
- move then move back restores positions
- every segment of every pipe dragged by -3,-1,1,3: valid, a/b unchanged, other pipes untouched

## Acceptance criteria
1. G1-G3 after any move/drag, 500-step seeded test: covered (developer case 23, my property tests).
2. End follow: covered (developer cases 2-10; my invariants on all fixtures).
3. Segment drag logic: covered (developer cases 14-22; my all-segment drag test).
4. Nudge x100 incl. negative, junctions and components: covered (developer case 11-13; my nudge tests).
Uncovered: none.

## Handoff notes
- Handoff followed without problems. Counts were updated by me to 760 in TEST_HANDOFF.md, OWNER_GUIDE.md and the PR body.
- Card says branch feat/p2-t7-routing; PR uses wt/t_8dcfa156 (as the developer noted). SegmentRef is defined in routing.ts.

## CI
See the kanban verdict for the check results on the final head.

## Round 1 re-verification (R-VALID) — tester

Head under test: developer 59324f8 plus tester files only. New file: `ui/src/model/routing.rvalid.tester.test.ts` (7 tests, independent of the developer's boundary tests).

| Case | Result |
|---|---|
| Fixtures are valid | pass |
| 1. junction at 1,000,000 nudged +1 refused (same reference); -1 accepted at exact position | pass |
| 2. boiler centre in range, out-port anchor would reach 1,000,001: refused; one step smaller accepted | pass |
| 3. open segment drag at y=1,000,000: +1 refused, -1 accepted, route at y=999,999 | pass |
| 4. coincident-end detour at the edge: nudge +1 refused; same layout at x=0 accepted | pass |
| Refusal leaves input unmutated; mixed selection refused whole | pass |
| Junction nudges in all four directions away from the edge still work | pass |

Commands (in `ui/`): `npm run lint`, `npm run typecheck`, `npm test` (33 files, 792 tests passed, 0 failed), `npm run build` (ok).
Criteria: all four reviewer reproductions are refused with the input returned unchanged; nudge, move and junction nudges still work for representable edits; no uncovered criteria. Handoff was clear. The first draft of my own tests misused the `moveObjects` delta argument (a point, not two numbers); that was my error, not the application's.
