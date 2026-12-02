# P2-T8 TEST_REPORT

Developer head 5b7255b plus tester files only. Tester tests: `ui/src/model/pipeTool.tester.test.ts` (10 tests, independent of the developer's).

| Case | Result |
|---|---|
| L-corner preview (horizontal first, in line, at last point) | PASS |
| End on connector (one pipe, a/b set, no junction, reloads via parseDrawing) | PASS |
| End on junction (no new junction) | PASS |
| End on pipe (exactly one junction J3; P1 split into P1/P2 keeping routes; drawn P3 ends at J3) | PASS |
| Crossing without a click does not connect (no junction, P1 unchanged) | PASS |
| Esc with a segment leaves an open end | PASS |
| Esc with no segment draws nothing; Esc with no draft selects tool | PASS |
| Occupied connector refused (start and finish) | PASS |
| Doubling back refused, draft unchanged | PASS |
| ID sequencing (J1..J4, P1..P4) | PASS |

Commands (in ui/): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. All clean. Full suite: 32 files, 723 tests passed (678 existing + 35 developer + 10 tester).

Acceptance criteria: AC1-AC5 as listed in TEST_HANDOFF are all covered (AC1 by connector test and developer's 19-click build test; AC2 junction/pipe/crossing; AC3 Esc; AC4 refusals; AC5 preview). No uncovered criteria.

Handoff notes: the card's branch name feat/p2-t8-pipe-tool did not exist; work is on wt/t_ab0209b8 (noted by developer). Counts updated in TEST_HANDOFF, OWNER_GUIDE and PR body to 32 files / 723 tests.
