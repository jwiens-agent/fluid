# TEST_REPORT — P2-T6 (PR #23)

Verified head: 1b670bb (local == origin) plus tester files only.

## Commands
```
cd ui && npm run lint && npm run typecheck && npm test && npm run build
npx vitest run src/model/p2t6.tester
```
(Round 1 fix: 745 tests on the new head; see below.) Results: lint clean, typecheck clean, build OK. Full suite **33 files, 729 tests pass** (712 on developer head + 17 tester tests). Developer's 65 tests all pass.

## Independent tests (`ui/src/model/p2t6.tester.test.ts`, 17 cases, all PASS)
- History: empty undo/redo is null; 250 real `addObject` commits keep 200, undo x200 matches each JSON snapshot, redo x200 restores exactly; coalesced steps undo as one and redo restores, and a same-key commit after redo does not merge; commit after undo clears redo, `endCoalesce` splits, no-op commit returns same history.
- Ops: for each of the 8 v2 valid fixtures, add junction / rename / setColor (junction ignored) / clear colour / delete components chain stays `parseDrawing`-round-trip identical JSON and the input is not mutated.
- Clipboard: cut then paste uses 1+highest id, repeated paste continues sequence, pipes unchanged, clipboard not altered by paste; mixed-type paste keeps per-type sequences, relative layout, negative target; null/empty clipboard paste is null; cut removes attached pipes.
- Selection: click add/remove rules (Ctrl, Cmd, Shift wins over Ctrl, unknown id, empty canvas); box select with reversed corners, additive union, empty box additive/replace, input not mutated; `pruneSelection`.

## Acceptance criteria coverage
1 History: covered. 2 Clipboard/paste/cut: covered. 3 Box select: covered. 4 setColor: covered. 5 parseDrawing + key order: covered. No uncovered criteria.

## Handoff notes
Handoff was accurate and followable. Unspecified decisions (Shift beats Ctrl, zero-area box selects nothing, refusals as no-ops) are documented; none contradicts the plan. Note: my first draft of two tests failed only due to my own mistakes (fixtures already carry names and colours); no application defects found.

## CI
See below / kanban summary.

## Round 1 re-verification (developer head 6778bfd)

Added `ui/src/model/p2t6.rvalid.tester.test.ts` (4 independent tests, all pass):

| Case | Result |
|---|---|
| addObject junction and coil: ±1,000,000 on x and y accepted (parseDrawing ok); ±1,000,001 returns null | PASS |
| updateParameters: supply_temp_f 32/250 and dt_f 0.01 accepted; 31.99, 251, dt_f 0/-1, load 0/Infinity/NaN/string return the same doc reference | PASS |
| rename: 64 astral characters accepted, 65 refused (same doc); setColor invalid colour returns same doc; deleteObjects result valid | PASS |
| paste of a 2-component clip: targets ±999,990 accepted, ±999,995 on x and y return null; a later paste gets identical ids (none consumed) | PASS |

Commands (in `ui/`): `npm run lint`, `npm run typecheck`, `npx vitest run`, `npm run build`.
Result: lint, typecheck and build clean; full suite 34 files, 749 tests, all passing (745 developer head plus 4).
Handoff: clear and correct. Note: my first draft of the paste test used a single-component clip, so 999,995 was legitimately in range; that was my test error, not a code defect. `supply_temp_f` applies to boilers/chillers only, not coils.
Acceptance criteria: all R-VALID required changes 1-5 covered; none uncovered.
