# TEST_HANDOFF: P3-T4 layout change and multi-component parameters

Branch `wt/t_dbff8323` (PR branch name is in the PR). Model-only change: no UI to click yet.

## Setup
```
cd ui
npm ci
```

## Full suite (expected: 63 files, 1357 tests pass; includes this task's 3 new files)
```
cd ui && npm run lint && npm run typecheck && npm test && npm run build
```
CI must be green on `ci` and `portability (windows)` at the final head (macOS ignored).

## Cases (PLAN section 27.1, 28; acceptance criteria 1-8 of P3-T4)
Write your own hand-computed tests (`*.tester.test.ts` beside the module). Spots (offset from box centre): left-right in(-2,0) out(2,0); top-bottom in(0,-1) out(0,1); top in(-1,-1) out(1,-1); bottom (-1,1),(1,1); left (-2,-1),(-2,1); right (2,-1),(2,1). `switched` swaps the roles.

1. Switch (AC1): `setConnectorLayout(doc,['C1'],{switched:true})` on C1 with a pipe at `out` -> pipe end becomes `{id:'C1',port:'in'}`, route and all other objects unchanged (same references), `removed 0`. Twice -> deep-equal original. Self-pipe swaps both ends.
2. Sides (AC2): for any change of `sides`, both ports move. A pipe of 1 segment at the port is deleted (`removed 1`); 2 or 3 segments lose the first (or last) point and that end key is deleted (`removed 1`). Other components' pipes untouched.
3. Edge cases (AC3): self-pipe 1 seg -> deleted, `removed 1`; 3 segs -> both ends open, route loses first and last point, `removed 2`. Two pipes on one port both cut. Pipe between two changed components: 2 segs deleted (`removed 2`), 3 segs both ends cut (`removed 2`); with only one end's component changed -> one end cut (`removed 1`). Junctions kept. (A valid 2-segment self-pipe cannot exist: anchors of one component share an x or y and normalization removes fold-backs.)
4. Arrangement (AC4): left-right->same = left; top-bottom->same = top; left/right->opposite = left-right; top/bottom->opposite = top-bottom; already in that arrangement -> same doc reference, `removed 0`.
5. Canonical (AC5): default layout removes `connectors`; `switched` only when true; key order `id,type,name,color,connectors,position,parameters`.
6. `layoutNotice`: 0 -> null; 1 -> `Connector layout changed: 1 pipe section removed.`; 2 -> `... 2 pipe sections removed.`
7. `updateParametersMany(doc, ids, patch)`: sets one value on all matching components; others untouched (same reference); unmatched type keys skipped; nothing to change -> same doc reference; invalid values (load 0/NaN/Infinity, dt 0, supply 251/31) -> same doc reference.
8. Persistence (AC8): 12 layouts (6 sides x switched) via `setConnectorLayout`: Save to file -> Open file, autosave -> reload and copy -> paste all keep `JSON.stringify` equality / layout. Note: `all-layouts.json` does not exist on main; the test builds the doc in code.

## Failure paths
- Unknown ids, junctions, pipe ids in `ids`: ignored.
- Refusal (e.g. component at x=5,000,000) -> `refused true`, same doc reference, `removed 0`.
