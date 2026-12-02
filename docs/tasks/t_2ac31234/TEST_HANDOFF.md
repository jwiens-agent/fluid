# T8 test handoff (card t_2ac31234, branch wt/t_2ac31234)

## Setup
```
cd ui
npm ci
```

## Full suite (run lint, typecheck, test, build before any push)
```
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck silent; **10 test files, 156 tests passed** (37 existing + 119 new, incl. 25 tester-added in `store.tester.test.ts`:
connections 22, ids 7, serialize 18, store 47); build succeeds.

Only `ui/src/model/{serialize,ids,defaults,connections}.ts`, `ui/src/store.ts` and their tests changed. `engine/**` untouched.

## Acceptance criteria -> tests
Run one file: `npx vitest run src/model/serialize.test.ts` (etc.).

| AC | What | Where | Expected |
|---|---|---|---|
| 1 | `serialize(deserialize(f))` equals `f`, order-insensitive, for each of the 6 `schema/examples/valid/*.json` | `serialize.test.ts` "round-trips %s" | 6 pass |
| 2 | serialize output passes ajv (strict, draft 2020-12) for fixtures and for drawings built with store actions | `serialize.test.ts` "passes the request schema" (6); `store.test.ts` "store-built drawings" | pass |
| 3 | Positions snap to multiples of 20 on deserialize and serialize (input 109,-11 -> 100,-20; 31,29.9 -> 40,20; +7/-6 jitter re-snapped on serialize; no -0) | `serialize.test.ts` "snaps positions", "snap never yields -0"; `store.test.ts` "snaps added positions" | pass |
| 4 | Ids: B/CH/C/J/P prefixes, 1 + highest in use, never a live id, C vs CH independent, loaded ids respected | `ids.test.ts` (5), `store.test.ts` "ids and defaults", "loaded ids are respected" | pass |
| 5 | Connection truth table: out->in, out->junction, junction->in, junction->junction valid; wrong handle, no handle, self, unknown/missing node, second pipe on a used port, duplicate junction pipe invalid | `connections.test.ts` (22) | pass |
| 6 | Deleting a component (or junction) removes its pipes; every doc-changing action clears `result` (11 actions); selection, drag-in-progress, dimensions, field validity, calc state do not | `store.test.ts` "delete and result invalidation" | pass |

Defaults (boiler 180, chiller 44, coil 10000/20/heating): `store.test.ts` "applies default parameters".

## Edge cases to try by hand (optional)
- In `store.test.ts`, change a default in `defaults.ts` (e.g. boiler 181): the defaults test must fail. Revert.
- Remove the `+ 0` in `snap()`: "snap never yields -0" must fail. Revert.
- Junction handles are not checked (a junction has no ports); any or no handle id is accepted. Component handles must be exactly `out` (source) / `in` (target).

## Failure paths
- Invalid `onConnect` is a silent no-op and does not clear `result`.
- `rename(id, '')` removes `name` from the output (schema: optional, up to 64 chars; length is not enforced here, Inspector concern).
