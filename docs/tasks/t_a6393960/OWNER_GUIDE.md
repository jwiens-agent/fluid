# Owner guide: V2.1.1-T5 One component base; rooms get Connectors

Kanban card: t_a6393960

## What changed and why
Until now each part of the UI asked "is this a boiler, a coil, a room?" in many places. Now there is one registry, `ui/src/model/kinds.ts`, with one entry per type (label, id prefix, which views it appears in, which connectors it has per view, default values, and its Inspector fields). The node, the connector markers, the Connectors group, selection, placement, the palette, the Inspector and the multi-edit view read that table. A new type later means one new entry. A source-text test fails if a type name comes back as a literal in that shared code.

Because rooms now use the same base, a room has the same **Connectors** group as a boiler: Switch in/out, the arrangement, the sides, with the same pictures, defaults and undo. A coil keeps a separate layout for each view (Water layout and Airside layout), and they do not affect each other.

I also fixed one real bug on the way: in the Airside view the Connectors group read a coil's water layout instead of its airside one, and did not find rooms at all (rooms live in a separate list).

The rule for what a layout change does to pipes is unchanged here (it still cuts the end section of a pipe or duct on a connector that moved). V2.1.1-T9 changes that for every type at once.

## Run it on the Mac
```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_a6393960/ui
npm ci
npm run dev
```
Open the printed address.

## Manual checks
1. Airside view, place a **Room**, select it. Expect a "Connectors" group under the colour row with a Switch in/out checkbox and two arrangement pictures. Same look as for a boiler in the Water view.
2. Click **Vertical**. The room's two triangles move to the top and bottom edges. Press Cmd+Z: they go back in one step.
3. Draw a duct from an Air side coil to the room, then click **Same side**, then **Top**. Expect the duct end that sat on a moved connector to be cut, with the notice "Connector layout changed: 1 pipe section removed." (existing rule). Cmd+Z restores it.
4. Tick **Switch in/out** on the room: the duct's end swaps to the other port and the route stays.
5. Select an Air side coil. In Water view pick Vertical; in Airside view pick Top. Switch views: each view keeps its own layout. Save to file, reload the page and open the file: both layouts are still there.
6. Select two rooms (shift-click): the Connectors group shows; one click changes both; one undo undoes both.

## Files worth reading, in order
1. `ui/src/model/kinds.ts`: the registry. Start here.
2. `ui/src/model/kinds.source.test.ts`: the "one copy" check.
3. `ui/src/inspector/kindFields.tsx`: each type's own Inspector fields, moved unchanged out of `Inspector.tsx` and `SameTypeView.tsx`.
4. `ui/src/inspector/Inspector.tsx`, `SameTypeView.tsx`: now shared, no type tests (name, colour, Connectors, then the kind's fields).
5. `ui/src/inspector/ConnectorsGroup.tsx`: now reads the shown view's components (the fix above).
6. `ui/src/canvas/nodes/ComponentNode.tsx`, `canvas/Palette.tsx`, `canvas/place/*`, `model/ops.ts`: read the registry.
7. New tests: `inspector/roomConnectors.test.tsx`, `storage/coilLayouts.test.tsx`, `model/kinds.test.ts`.

## Known limits
- `NumberField.tsx`, `MultiNumberField.tsx` and `kindFields.tsx` are new files outside the plan's file list for T5. They hold code moved out of `Inspector.tsx` and `SameTypeView.tsx` so the registry can point at it without an import cycle.
- `Fields` and `MultiFields` in the registry are getters (the store, `ops.ts` and the registry import each other; a getter is read at render time, which keeps that safe).
- The node's type text still reads "boiler", "chiller", "coil" and "Room" (as today), kept in the registry as `typeText` so no existing test changes.
- Browser look was not checked by me (jsdom tests only). `ui/src/model/ids.ts` and `selection.ts` needed no change.
- No existing test was edited.
