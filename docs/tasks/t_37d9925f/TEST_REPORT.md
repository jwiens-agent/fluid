# TEST_REPORT: P2-T1 Contract v2 (card t_37d9925f, PR #20)

Tested head: dev commit `19d79c0` plus the tester commit (this report, `ui/src/model/schema.v2.tester.test.ts`, `docs/tasks/t_37d9925f/tester/v1-smoke.mjs`, and count updates in TEST_HANDOFF.md and OWNER_GUIDE.md). Engine untouched (`git diff --stat main...HEAD -- engine` is empty). Import-only edits in `client.ts`, `serialize.ts`, `persistence.ts`, `store.ts` confirmed one-line (diff inspected); the other `ui/src` edits are the test-line changes the developer listed.

## Commands run (in `ui/`, after `npm ci`)

```
npm run lint            # clean
npm run typecheck       # clean
npm test                # Test Files 23 passed (23), Tests 443 passed (443)
npm run build           # built in 646ms
npx vitest run src/model/schema.v2.tester.test.ts   # 55 passed
npx vite preview --port 4290 --host 127.0.0.1 &     # then the browser script
cd /tmp/pw && CHROMIUM=/opt/playwright/chromium-1255/chrome-linux-arm64/chrome BASE=http://127.0.0.1:4290 node <repo>/docs/tasks/t_37d9925f/tester/v1-smoke.mjs
```

Developer's baseline at 19d79c0 reproduced: 22 files, 388 passed. With the tester file: 23 files, 443 passed.

## Cases

My tests are independent of the developer's helpers (directory-driven fixture lists, own G1-G3 checker, own enum comparison).

| # | Case | AC | Result |
|---|---|---|---|
| 1 | 8 valid + 6 engine-invalid fixtures pass the v2 request schema (ajv 2020, strict), version 2 | AC1 | PASS (14) |
| 2 | 8 invalid fixtures rejected | AC1 | PASS (8) |
| 3 | Counts 8/6/8 match PLAN 14.6 | AC1 | PASS |
| 4 | 6 v1 valid pass v1 schema, 9 v1 invalid fail it; v1 valid docs fail v2 schema and v2 docs fail v1 schema | AC1 | PASS |
| 5 | G1, G2, G3 on all 14 valid and engine-invalid fixtures (own checker) | AC2 | PASS (14) |
| 6 | My checker detects a diagonal, a collinear point and a wrong anchor | AC2 | PASS |
| 7 | `ERROR_CODES` (23) and `WARNING_CODES` (3) equal the schema enums, order-independent; 26 distinct | AC3 | PASS |
| 8 | `SCHEMA_VERSION` is 2 | AC3 | PASS |
| 9 | `ac5.result.json` passes; version 2; 8 pipes each with `direction` a_to_b/b_to_a | AC4 | PASS |
| 10 | Result without `direction`, with `direction: "forward"`, and with version 1 are rejected; `invalid.result.json` passes | AC4 | PASS |
| 11 | Every property name of both v2 schemas appears in backticks in SCHEMA.md | AC5 | PASS |
| 12 | All 26 codes appear in backticks in SCHEMA.md | AC5 | PASS |
| 13 | Every v2 fixture file name is listed in SCHEMA.md | AC5 | PASS |
| 14 | Each engine-invalid row names the expected code (open-end `pipe_open_end`, two-out-ports `direction_conflict`, junction-only-receives `node_no_outlet`, junction-dead-end `junction_dead_end`, parallel-sources-header `flow_undetermined`, no-source `no_source`) | AC5 | PASS |
| 15 | Edge cases: coords at ±1,000,000 pass and 1,000,001 fails; 1.5, "3", null coordinates fail; one-point route fails; open ends `a` or `b` omitted pass; version 1, 3 and "2" fail; colors `#FF0000` and `#f00` fail, `#ff0000` passes | AC1 | PASS |
| 16 | Full suite `lint && typecheck && npm test && npm run build` | AC6 | PASS |
| 17 | Browser smoke (headless Chromium, built app): palette lists Boiler, Chiller, Coil, Junction; B1 and C1 created; one pipe drawn; JSON view shows `"version": 1` and a `from`/`to` pipe with no `a`/`route`; Inspector shows the coil Load field; reload keeps 2 nodes and 1 edge | AC6 | PASS (11/11 checks) |

Spot checks by hand: SCHEMA.md section 6.2 rows match PLAN 14.6 (plus the documented extra `node_no_inlet` for `junction-only-receives.json`); the single-loop migration (B1 at 7,11; C1 at 22,11; P1 (9,11)-(20,11); P2 (24,11)-(5,11)) matches the 14.5 rules (anchor = x±2).

## Browser smoke detail

Console showed one error: `Failed to load resource: 500 (Internal Server Error)` after pressing Calculate. No engine was running and `vite preview` has no proxy target, so this is the same "engine unreachable" path as in v1; it is not a regression. No page errors. The calc status text was empty in this setup because the 500 has no body from the preview server; I did not compare with a v1 build, so I did not treat that as a defect (the engine path is covered by unit tests in `api/client.test.ts`).

## Full suite

lint clean, typecheck clean, vitest 23 files / 443 tests pass, build OK. Rust engine tests not run (engine untouched).

## Uncovered criteria

None. AC1 to AC6 each have at least one test case above.

## Handoff notes

- The handoff was followable as written. The `-t "valid/"` filter command in case 1 matches test names containing "valid/" which also matches "invalid/"; harmless.
- Handoff, OWNER_GUIDE and PR body counts (22 files, 388 tests) were updated by the tester to 23 files, 443 tests in the same push, as the card instructs.
- Branch name mismatch (card says `feat/p2-t1-contract-v2`, worktree branch `wt/t_37d9925f`) was disclosed by the developer; pushes go to `origin/feat/p2-t1-contract-v2`.
- CI result: see the verdict on the card (recorded after the checks finish).
