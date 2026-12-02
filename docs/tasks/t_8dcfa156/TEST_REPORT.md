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
