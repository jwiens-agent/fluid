# TEST_HANDOFF: P3-T8 Inspector: Connectors group (card t_3bcc97d6)

Branch `feat/p3-t8-connectors-group` (from main b4aa08e). Covers P3-4 and P3-5; P3-6 AC5 checks are listed below.
Ignore `portability (macos)`. Final head needs green `ci` and `portability (windows)`.

## Setup
```
cd ui
npm ci
npm run lint && npx tsc -b && npm test && npm run build
npm run dev        # then open the printed URL in Chromium
```
Full suite: `npm test` in `ui/`. Expected: **1467 passed** (1448 before plus 19 in `src/inspector/connectors.test.tsx`); lint, tsc and build clean.

## Where it is
Select a boiler, chiller or coil: the Inspector shows a **Connectors** group (below Colour/parameters, above results) with:
- checkbox "Switch in/out";
- radiogroup "Arrangement": "Opposite sides", "Same side";
- radiogroup "Sides": Horizontal, Vertical (opposite) or Top, Right, Bottom, Left (same).
Not shown for pipes or junctions.

## Cases (browser, boiler, chiller and coil each; both themes)
1. **Default** (P3-4): switch unchecked; Opposite sides and Horizontal have `aria-checked="true"`, nothing else. Pictures show in/out triangles. Screenshot the group in light and dark theme.
2. **Each picture**: click Vertical → canvas connectors at top/bottom centre; Same side → Left (connectors at the left, rows -1/+1); then Top, Right, Bottom, Left each move both markers to that side; Opposite sides returns to Horizontal/Vertical keeping orientation (left/right→Horizontal, top/bottom→Vertical). Exactly one Arrangement and one Sides picture checked each time; same-side shows four pictures, opposite shows two.
3. **Switch** (P3-5): with a pipe attached to a component port, tick "Switch in/out". Markers swap roles on the canvas, the pipe stays attached at the same spot, no notice shows. Select the pipe: Ends reads the other port (e.g. `B1 out ↔ C1 in` becomes `B1 in ↔ C1 in`). Pictures' triangle directions flip with the switch. One Ctrl+Z restores.
4. **Side change** (P3-5): with a multi-section pipe on a connector, change side. Only the section at the moved connector is removed (pipe shows an open-end error there), the other end stays; the notice reads "Connector layout changed: N pipe sections removed." with the right N (1 for each removed end section). One Ctrl+Z restores everything (pipe, layout, and notice not required to vanish).
5. **No-op**: click the already-checked picture: nothing changes, no new undo step.
6. **Undo count**: each click (switch, arrangement, side) = exactly one undo step.
7. **Calculate (P3-6)**: AC5 with three or more non-default layouts gives identical results to default AC5. Also check Save/Open file, reload and copy/paste keep the layout.

## Mixed (unit tests only; used by P3-T9)
Covered in `connectors.test.tsx`: indeterminate checkbox with neutral dots; click sets all checked; no arrangement checked and Sides hidden when arrangement differs; one undo for a multi click. Multi-selection in the app still shows the Phase 2 view (the group is not wired there; that is P3-T9).

## Edge cases
- A one-segment pipe on a moved connector is deleted whole (notice counts it).
- A two-component edit is not available in the UI at this card.
