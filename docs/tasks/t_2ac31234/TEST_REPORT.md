# T8 test report (tester, card t_2ac31234, PR #6)

Commands (in `ui/`): `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Results
- Developer suite (9 files / 124 tests): all pass.
- Tester-added `ui/src/store.tester.test.ts` (25 tests, public entry points only; 5 added in round 1 for the architect fixes: exact ids, 64-char fallback via store, junction duplicate by node id, selection cleared on cascade via deleteObject and onNodesChange): all pass.
- Full suite: **10 files, 156 tests passed**; lint, typecheck and build clean.

## Cases (all pass)
| AC | Case |
|---|---|
| 1, 2 | loadDocument -> serialize round-trips and passes ajv for each of the 6 valid fixtures |
| 2, 4, 5 | drawing built via actions (B1, C1, J1, P1, P2) is schema-valid |
| 3 | snap on add, move end, serialize and deserialize (109,-11 -> 100,-20; 31,29.9 -> 40,20; no -0) |
| 4 | nextId prefixes, 1 + highest, C vs CH independent, no reuse after delete |
| 5 | connection truth table (valid combos, reversed, in-in, out-out, self, unknown, null, used port, duplicate junction pipe) |
| 6 | delete removes pipes (action and React Flow remove change); 7 actions clear result; select, drag-in-progress, field validity, calc state do not |

## Uncovered criteria
None. CI result is recorded in the card verdict.

## Handoff notes
Handoff was accurate and followable. Branch is `wt/t_2ac31234`, not `feat/t8-store` as in the card body (noted by developer). Counts updated in handoff, owner guide and PR body for the 20 added tests.

## Round 1 re-test (head 4ea7e30 + tester tests)
- Commands: `cd ui && npm run lint && npm run typecheck && npm test && npm run build` — all clean, 10 files / 156 tests passed.
- Architect fixes verified: (1) B9007199254740992 -> B9007199254740993, 22-digit suffix, 64-char all-nines -> `B1` schema-valid; (2) reloaded null-handle J1->J2 rejects named-handle duplicate, J1->J3 accepted; (3) selected pipe cleared on end-node delete via both deleteObject and onNodesChange, unrelated pipe selection kept. No uncovered criteria; handoff was accurate.
