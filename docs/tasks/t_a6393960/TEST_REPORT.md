# Test report: V2.1.1-T5 (card t_a6393960), head 24e69ad + tester tests

| Case | Result |
|---|---|
| TC1 kinds.source.test.ts (27) | PASS; mutation (`c.type === 'coil'` in ComponentNode.tsx, `'room'` in Inspector.tsx) each fails the matching test; reverted |
| TC2 kinds.test.ts (10) | PASS (in full suite) |
| TC3 roomConnectors.test.tsx (26) | PASS |
| TC4 coilLayouts.test.tsx (10) | PASS |
| TC5 no existing test edited | PASS: `git diff --stat main -- '*.test.ts*'` lists only 4 new files |
| TC6 browser check | not run (no browser in sandbox) |
| Tester T5.1 room Vertical + undo restores doc exactly | PASS |
| Tester T5.2 two rooms, one click, one undo | PASS |

Commands (in `ui/`, TMPDIR under ~/scratch): `npx tsc -b`, `npx eslint .` (both clean; they were OOM-killed once with default memory, clean with `NODE_OPTIONS=--max-old-space-size=3000`), `npx vitest run`: 2555 passed on the developer's head; with my file 2557.

## Criteria
1. Covered (roomConnectors.test.tsx, t5.tester). 2. Covered (coilLayouts.test.tsx). 3. Covered (TC1). 4. Covered (TC5).

## Handoff notes
- The card says "all eight layouts"; the handoff and tests cover six `sides` values x switched = 12 combinations, which is the full set in the code. Not an issue.
- No uncovered criteria.
