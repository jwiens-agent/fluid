# Test handoff: V2.1.1-T5 One component base; rooms get Connectors (card t_a6393960)

Branch `feat/v2-1-1-t5` (from main c81f584). UI only: no change under `engine/` or `schema/`.

## Setup (exactly as typed)
```
git fetch origin && git checkout feat/v2-1-1-t5
cd ui && npm ci
```

## Full suite
```
cd ui
npx tsc -b
npx eslint .
npx vitest run
```
Expected: tsc and eslint print nothing; vitest `Test Files 127 passed (127)`, `Tests 2555 passed (2555)`.
Baseline on main was 123 files / 2482 tests: this card adds 4 files / 73 tests and edits no existing test (L87: none needed).

## Test cases

### TC1 Kind registry source test (AC3, 70.2)
`npx vitest run src/model/kinds.source.test.ts` : all pass (about 29 tests).
Mutation check (do not commit): add `if (c.type === 'coil') {}` to `ui/src/canvas/nodes/ComponentNode.tsx`; the test for that file fails. Same for `'room'` in `ui/src/inspector/Inspector.tsx`. Revert with `git checkout -- <file>`.

### TC2 Registry contract
`npx vitest run src/model/kinds.test.ts` : 10 tests pass. Four entries (boiler, chiller, coil, room), prefixes B/CH/C/R, defaults per L86, views, a coil has air ports in Airside only when Air side.

### TC3 Room Connectors group (AC1)
`npx vitest run src/inspector/roomConnectors.test.tsx` : 26 tests pass.
- The room Inspector has the group "Connectors" with "Switch in/out", "Opposite sides"/"Same side", and the sides. Its markup is identical to a boiler's group (same pictures and defaults).
- All six `sides` values, each switched or not (12 combinations), on a room with a duct: the drawing stays valid (`parseDrawing`, JSON round trip equal), every click is one history entry, undo restores the start document exactly.
- A switch alone swaps the duct's end port (in to out) and keeps the route. A sides change cuts the duct end section and shows "Connector layout changed: 1 pipe section removed." (rule unchanged; T9 changes it).
- Room markers on the canvas equal `markerPoints` for each of the six sides.

### TC4 Coil layouts per view (AC2)
`npx vitest run src/storage/coilLayouts.test.tsx` : 10 tests pass. A Water layout change leaves `airside.connectors` alone and the other way round; the Inspector shows the layout of the shown view; both survive Save to file / Open file and autosave / reload with `JSON.stringify` equality.

### TC5 Existing tests unedited (AC4)
`git diff --stat main -- '*.test.ts' '*.test.tsx'` shows only the new files (no modified existing test). All of them pass in the full suite.

### TC6 Manual in the browser (optional)
`cd ui && npm run dev`, open the URL. Switch to the Airside view, place a Room, select it: the Inspector shows a Connectors group below the colour row and above the room fields. Click "Vertical": the room's two markers move to top and bottom. Ctrl/Cmd+Z restores them in one step. Select a boiler in the Water view: the group looks the same.

## Edge cases and failure paths
- Select two rooms: the group appears in the multi-edit view; one click changes both in one undo step (covered).
- A Direct load coil is not shown in the Airside view (T1): selecting it in the Water view shows the Water layout only.
- An Air side coil in the Airside view: the group reads and writes `airside.connectors`, not `connectors`. (Before this card the group read the water layout there; this is fixed and tested.)
- `addObject` with a non-kind object (e.g. 'pipe') still returns null (existing test `ops.v3.test.ts`).
- Multi-selection of two Air side coils still shows the count view with no Connectors group (existing test, unedited).

## CI
Needs green `ci` and `portability (windows)` on the final head.
