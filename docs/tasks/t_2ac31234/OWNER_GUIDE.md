# T8 owner guide: UI document store and serialization

## What changed and why
The UI now has its data layer, with no screens yet. `serialize`/`deserialize` convert between what React Flow draws (nodes, edges) and the `SystemDescription` JSON the engine reads. The same function will feed the JSON view, autosave and Calculate, so they cannot disagree. Also added: id generation (`B1`, `CH1`, `C1`, `J1`, `P1`), default parameters, the connection rules, and the zustand store with the section 6 API. No calculation lives here.

## Run it
```
cd ui
npm ci
npm test
```
Expect 10 files, 151 tests passing (114 are new, 20 of them tester-added). There is nothing visible in `npm run dev` yet; T9 builds the canvas on this store.

## Manual checks
1. `npx vitest run src/model/serialize.test.ts`: 18 pass. Round trip of all six example drawings is the key one.
2. `npx vitest run src/store.test.ts`: 47 pass. Covers ids, defaults, delete-removes-pipes, and that result is cleared by every edit but not by selecting.
3. `npx vitest run src/model/connections.test.ts`: 22 pass, the truth table of allowed pipes.

## Files to read, in order
1. `ui/src/model/serialize.ts`: node/edge types, `serialize`, `deserialize`, grid snapping.
2. `ui/src/model/ids.ts`: next-id rule.
3. `ui/src/model/defaults.ts`: default parameters, grid size 20.
4. `ui/src/model/connections.ts`: `isValidConnection(candidate, nodes, edges)`, pure.
5. `ui/src/store.ts`: the store; note which React Flow changes count as document changes (end of a drag, not the drag itself).
6. The four `*.test.ts` files.

## Decisions and limits
- Nodes use `type` `boiler|chiller|coil|junction` and handle ids `in`/`out`; junctions use no handle id. T9 should follow that. Pipe endpoint ports are derived from node type, not from handle ids.
- `deleteObject` and React Flow remove changes both delete attached pipes.
- Name length (64) and parameter ranges are not enforced in the store; the Inspector (T10) validates.
- Not tested: real React Flow in a browser (T9).

## Round 1 fixes (architect decision on PR #6)

- Ids: suffix increment is now exact (BigInt). If max + 1 would pass the 64-character schema limit, the smallest unused number is used instead.
- Connections: a pipe between the same two junctions (same direction) is a duplicate regardless of handle ids.
- Store: deleting a node, by either path, clears the selection if it was the node or one of its removed pipes.
