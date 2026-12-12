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

## CI (head eee00e6)
- `ci`: pass (2m58s). `portability (macos)`: pass (ignored per card).
- `portability (windows)`: FAIL. `src/model/kinds.source.test.ts > model/ops.ts has no kind literal`: `expected [ "'room'" ] to deeply equal []` (kinds.source.test.ts:42). Windows 2556 passed / 1 failed.
- Cause: ops.ts line 173 is a comment containing `'room'`. The test's line-comment strip uses `.split('\n')` and `.*$`; on Windows the checkout has CRLF, so each line ends in `\r`, `.` does not match `\r`, `$` never matches, and the comment is not stripped. Fix in the test: split on `/\r?\n/` (or strip `\r` after reading). Application code is fine.
- Verdict: rejected until `portability (windows)` is green.

## Re-test (head 4ec3e23, CRLF fix)
- Local: vitest 2557/2557 pass (`cd ui && npx vitest run`), tsc and eslint clean.
- Developer's push skipped CI, so this report commit runs CI for the CRLF fix. Result is recorded in the task verdict.
