# Test report: V2.1.1-T9 (t_8511ff06), PR #101, fix round 1

Head tested: developer's 04bd58b plus this report and the edited `ui/src/model/connect.tester.test.ts` (item 12).

## Commands (in `ui/`, TMPDIR under ~/scratch/t_c803dd27)
- `npx vitest run`: 135 files, 2597 tests, all pass.
- `npx tsc -b`, `npx eslint .`: clean.
- `git diff --stat origin/main...HEAD -- engine schema`: empty.
- Mutant, applyDoc pass removed (`next = connectByGeometry(next)` commented out in `store.ts`): `store.connect.test.tsx` fails (1 test).
- Mutant, load pass removed (`connectByGeometry(checked.doc)` replaced with `checked.doc` in `checkDrawing.ts`): both `checkDrawing.connect.test.ts` tests fail, and my edited AC5 test fails too. Both files restored afterwards.

## Cases
| # | Case | Result |
|---|------|--------|
| 1 | AC1 move onto a pipe end, posted through a mocked fetch (`componentMove.test.tsx`) | pass |
| 2 | AC2 layout change and Airside coil (`componentMove.test.tsx`, layout/connectors/segments tests) | pass |
| 3 | AC3 pass-over and mid-pipe junction (`connect.test.ts`, my `connect.tester.test.ts`) | pass |
| 4 | AC4 two connectors on a point, stale ref cleared | pass |
| 5 | AC5 pass off versus on, exactly two differences (`connect.compat.test.ts`) | pass |
| 6 | AC5 item 12, my rewrite: raw file a/b versus loaded doc over every loadable v2/v3 fixture, engine-invalid included; exactly `duct-end-at-chiller.json:D1.a` and `pipe-end-at-room.json:P1.b` differ | pass; fails when the load pass is removed |
| 7 | AC6 idempotent and fast (property test, my test) | pass |
| 8 | Both 70.3.2 passes pinned (mutants above) | pass |

## Uncovered criteria
None. AC1-AC6 each have at least one test; AC5 is now checked against raw file references, not only idempotence.

## Handoff notes
- The handoff was accurate and followable. Item 12 was done as the first option: raw references versus loaded ones, with the same two named exceptions.

## Fix round 2 (tester, head 6d294fe + this commit)

New file `ui/src/model/t9r2.tester.test.ts` (7 cases, all pass). Run from `ui/` with TMPDIR in scratch.

| # | Case | Result |
|---|------|--------|
| 1 | Architect repro: select B1+P1, delta (0,3): route `[(12,13),(28,13)]`, a={B1,out}, b open; moveObjects and moveSelected equal | pass |
| 2 | Control: only B1 selected leaves the pipe and opens a; B1+P1+C1 keeps both references | pass |
| 3 | Selected pipe alone, both ends on unselected components: translates, both ends open | pass |
| 4 | Rule B: reviewer repro (B1 out, B2 in both at (12,10)) keeps P1.a and P2.b on parseDrawing (JSON round-trip), after settle, and after moveObjects of an unrelated node | pass |
| 5 | Rule B: unreferenced end on the stacked point stays open (connectByGeometry and parseDrawing) | pass |
| 6 | D1: reference to a connector not on the point is opened (stacked) or re-derived (single) | pass |
| 7 | A component dragged so its connector lands on a connected end leaves the end on its old reference | pass |

Mutant: replacing `if (stored === undefined) return undefined` with `return undefined` in `connect.ts` makes case 4 fail (1 failed, 6 passed); file restored with git checkout.

Commands: `npx vitest run` -> 136 files, 2612 tests pass (2605 + my 7). `npx tsc -b` and `npx eslint .` clean. `git diff --stat origin/main...HEAD -- engine schema` empty.

Acceptance: whole-route move (70.3.3), rule B (load, commit, no-reference, D1), mutant pin, D1 owner-confirmed in Known limits, rule B line in guide and PR body, L87 table, guide steps 2-3, handoff fix: each covered by a test or doc check above. Not covered as of round 2: the start end re-derived at finish (round 4), and no browser walk, only store-level tests. Handoff note: the TEST_HANDOFF header still names branch wt/t_8511ff06; the PR branch is feat/v2-1-1-t9 (same commits).

## Fix round 3 (tester, head 74c9627 plus this commit)
Verdict: PASS locally. From `ui/` with TMPDIR in scratch: `npx vitest run` gives 137 files / 2627 tests, all pass; `npx tsc --noEmit` and `npx eslint .` clean; `git diff --stat origin/main...HEAD -- engine schema` empty. Diff since 7123129 is limited to connect.ts, pipeTool.ts, tests and docs.

| # | Case | Result |
|---|------|--------|
| 1 | `src/t9r3.pipeStacked.test.ts` (finish/start both orders, taken port, connector plus junction, Airside duct, controls) | pass |
| 2 | Mutant: `git apply -R` of the pipeTool.ts diff since 7123129, then `npx vitest run src/t9r3` | 10 fail, 4 pass, as claimed |
| 3 | `model/routing.selected.test.ts` whole pipe plus one of its segments | pass |
| 4 | Mutant: `sel.has(pipe.id)` branch disabled in routing.ts, `npx vitest run src/model/routing.selected` | 3 fail, including the new test, as claimed |
| 5 | Rule text word for word in both OWNER_GUIDE files and the PR #101 body (`grep -F`) | 1 match each |
| 6 | Item 3, `t9r2.tester.test.ts` fixed by the tester | pass |

Item 3: the J9 check now moves J9 inside `e` (doc changes, J9 at (61,61)) and asserts both P1.a and P2.b. The "dragged onto a connected end" test now moves B2 by (-16,-20), asserts `portAnchor(B2,'in')` equals (12,10), then asserts P1.a stays `{B1,out}`.

Acceptance AC1 to AC6 remain covered by earlier cases. Coverage as of round 3: the start re-derived at finish was NOT covered (fixed in round 4, see the developer's fix round 4 section in TEST_HANDOFF.md); no browser (manual canvas) walk was run, only store-level tests. Handoff note: the worktree branch is wt/t_8511ff06 while the PR head is feat/v2-1-1-t9, so push with an explicit refspec.

## Fix round 4 (tester, head d160983 plus this commit)
Verdict: PASS locally. From `ui/` with TMPDIR in scratch: `npx vitest run` gives 138 files / 2641 tests, all pass; `npx tsc --noEmit` and `npx eslint .` clean; `git diff --stat origin/main...HEAD -- engine schema` empty.

| # | Case | Result |
|---|------|--------|
| 1 | `t9r4.interleaved.test.ts` (port start both orders, junction, pipe-interior, control, empty/body; click and Esc) | pass (14) |
| 2 | Mutant: `startNow(doc, draft)` replaced by `draft.start` in pipeTool.ts | 10 fail, 4 pass (8 item-1..3 cases plus the 2 empty-grid cases; controls pass) |
| 3 | `t9r3.pipeStacked.test.ts` one connector + one junction, finish and start | pass |
| 4 | Mutant: delete `for (const j of nodes)` line in `connect.ts` `targetCountAt` | 2 fail (the new tests) |
| 5 | `routing.selected.test.ts` component-to-junction bent pipe | pass |
| 6 | Mutant: `sel.has(pipe.id) \|\|` removed in routing.ts | 3 fail, including the new test |
| 7 | PLAN.md three replacements: diff since a4913a9 matches the architect's sentences | pass |
| 8 | Diff since a4913a9 limited to pipeTool.ts, tests, PLAN texts, OWNER_GUIDE, docs/tasks | pass |
| 9 | AC5 walk (`model/connect.compat.test.ts`) in the full suite: two L91 differences | pass |

All mutants restored with git checkout. Not covered: a start that becomes a single occupied port at finish; a dedicated NOTICE_SELF test with a changed start (shares `startNow`); no browser walk. Handoff note: push with an explicit refspec (`HEAD:feat/v2-1-1-t9`). The developer's commits skipped CI, so this commit starts it.
