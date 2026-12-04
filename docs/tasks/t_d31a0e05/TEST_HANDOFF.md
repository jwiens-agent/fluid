# Test handoff: P3-T1 Contract: `connectors` field and port geometry

Card t_d31a0e05, branch `feat/p3-t1-connectors-contract` (worktree branch `wt/t_d31a0e05`). **OWNER APPROVAL BEFORE MERGE.**
Spec: `docs/PLAN.md` sections 24.1, 24.2, 24.4 and task P3-T1. Nothing in the UI uses the field yet: this is contract and geometry only.

## Setup

```
cd ui
npm ci
```

## Full suite (expected results)

```
cd ui
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean, `Test Files 56 passed (56)`, `Tests 1213 passed (1213)`, build succeeds. (Main had 54 files and 1159 tests; the two new files add 54 tests: 25 in `connectors.test.ts` and 29 in `connectors.contract.test.ts`.)

Engine unaffected: `cd engine && cargo test` — all suites ok, no failures, no test edited.

CI: confirm green `ci` and `portability (windows)` on the PR head. Ignore `portability (macos)`.

## Test cases

| # | What | How | Expected | Criterion |
|---|---|---|---|---|
| 1 | 24.2 table, all 12 spots | `npx vitest run src/model/connectors.test.ts`; also check the table by hand against PLAN 24.2 | 12 table cases pass (6 sides x switched false/true). Centre (10,7): `top` in = (9,6) top, out = (11,6) top; `right` switched in = (12,8) right, out = (12,6) right; `left-right` switched in = (12,7) right, out = (8,7) left | AC3 |
| 2 | Default component | same file, "a component without connectors" | `in` = (x-2, y) left, `out` = (x+2, y) right | AC3 |
| 3 | 12 spots distinct, integer, on box edge | same file | pass. NOTE: the left-right pair is 4 apart, the other five pairs 2 apart. PLAN 24.2 says "always 2 cells apart", which is wrong for left-right; the table governs (Q for the architect) | AC3 |
| 4 | `CONNECTOR_SIDES` = schema enum | `npx vitest run src/model/connectors.contract.test.ts` | pass | AC2 |
| 5 | ajv accepts / rejects | same file | accepts both `connectors/valid` and the `geometry-invalid` file; rejects all 6 in `connectors/invalid` (also via `parseDrawing`). Phase 2 `valid` and `engine-invalid` still accepted, `invalid` still rejected | AC1 |
| 6 | `parseDrawing` | same file | both valid files parse, `toEqual` and `JSON.stringify`-equal to the file; `default-anchor-with-layout.json` refused with `Pipe P.. 's route does not start/end at its connector ... (expected (x, y), ...)` | AC4 |
| 7 | Phase 2 fixtures have no `connectors` | same file | each `v2/valid` fixture parses with no `connectors` key anywhere (byte-identical default) | AC4 |
| 8 | Existing users follow the layout | same file, "existing users follow the layout" | `classify` finds `top`/`right` ports and refuses the old anchors and the box centre; pipe tool sequence B1 out to C1 `top` in ends at (21,10); `moveObjects` of a `right` coil keeps the pipe end on (27,21); `crossings` unchanged | AC5 |
| 9 | `makeComponent` and callers | same file | key order `id,type,name,color,connectors,position,parameters`, inside `sides,switched`; `rename`, `updateParameters`, `setColor`, copy, paste keep the layout (deep equal, not the same object) | AC6 |
| 10 | Docs | read `docs/SCHEMA.md` 1.3, 1.4, 1.7 (G3), new 6.5 | table, canonical form and fixture list present; `schema.v2.test.ts` doc-coverage tests pass | |

## Edge cases to check by hand

- Edit a copy of `connectors/valid/ac5-layouts.json`: set a coil's `connectors` to `{"sides":"left-right","switched":false}`; ajv accepts (spelled-out default is valid). Set `"connectors": null`: rejected.
- Add `connectors` to a junction or a pipe: rejected (`additionalProperties`).
- `git diff main --stat` must show only the P3-T1 files plus `docs/tasks/t_d31a0e05/`; `routing.ts`, `selection.ts`, and everything in `engine/` untouched. `ui/src/model/geometry.ts` changes only `portAnchor`, its doc comment and one import; `ops.ts` only `makeComponent`, its `Connectors` import and the header comment.
- Not covered here: the engine reading `connectors` (P3-T2). The engine columns of docs 6.5 are the intended behaviour after P3-T2; today the engine (`deny_unknown_fields`) rejects any file with the field. The fixtures' engine results were therefore not run.
- Smoke check: `npm run dev`, open a Phase 2 drawing, Calculate: behaves as main.
