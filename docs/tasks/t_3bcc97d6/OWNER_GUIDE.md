# OWNER GUIDE: P3-T8 Inspector: Connectors group

Kanban card: t_3bcc97d6

## What changed and why
When you select a boiler, chiller or coil, the Inspector now has a **Connectors** group. It lets you flip which connector is in and which is out, choose whether the two connectors are on opposite sides or the same side, and pick which side(s). Small pictures show each choice with the in/out triangles, and update when you flip the switch. Switching roles keeps pipes attached. Moving connectors cuts the pipe section at the moved connector and shows a notice with how many sections were removed. Each click is one undo step. The operation itself (`setConnectorLayout`) already existed; this card is the UI on top.

## How to run on the Mac
```
cd ui && npm ci && npm run dev
```
Open the printed URL, drop a boiler and a coil, join them with a pipe, select one.

## Manual checks
1. Select a boiler: group shows "Switch in/out", two arrangement pictures (Opposite sides checked), Horizontal and Vertical (Horizontal checked).
2. Click Same side: four pictures (Top, Right, Bottom, Left) appear, Left checked; the connectors move to the left edge; a pipe attached loses its end section and the notice says 1 pipe section removed. Ctrl+Z restores it.
3. Tick Switch in/out: triangles swap; pipe stays attached; no notice. Select the pipe: Ends shows the other port.
4. Toggle dark theme: pictures stay readable.
5. Select a pipe or junction: no Connectors group.

## Files to read, in order
1. `ui/src/inspector/ConnectorPicture.tsx`: the 48x28 SVG; reuses the canvas marker geometry.
2. `ui/src/inspector/ConnectorsGroup.tsx`: the group; works out shared vs mixed values from `ids` (reusable by P3-T9).
3. `ui/src/inspector/Inspector.tsx`: two lines that show the group in the single-component view.
4. `ui/src/inspector/inspector.css`: styling.
5. `ui/src/inspector/connectors.test.tsx`: 19 tests.

## Known limits
- Multi-selection of several same-type components does not show the group yet (P3-T9). The group already handles mixed values and is unit tested for that.
- Browser/theme screenshots and AC5 comparison are for the tester; I only ran the jsdom suite (1467 tests), lint, typecheck and build.
