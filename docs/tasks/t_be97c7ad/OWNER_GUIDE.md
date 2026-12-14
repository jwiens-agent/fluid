# Owner guide: V2.1.1-T12 Click and box selection of pipes and ducts

## What changed and why

Box selection now has two kinds, as you decided (Q-V2.1.1-1, option a). Dragging left to right is a **window**: it selects a
pipe or duct only when all of it is inside. Dragging right to left is a **crossing**: it selects every pipe, duct, component,
room or junction the box touches. Pipes and ducts are always selected whole. The box is solid for a window and dashed for a
crossing, and the overlay carries `data-box-kind="window"` or `"crossing"`. Clicking a pipe or duct already selected it and
remembered the clicked segment (T11); that is kept and now covered by tests. The Inspector's colour row also works for several
selected ducts in the Airside view (it used to look only at water objects).

## How to run it

```
cd ui
npm ci
npm run dev
```

## Manual checks

1. Draw a boiler and coil with an L-shaped pipe. Drag a box left to right over only part of the pipe. Expect a solid box and no pipe selected.
2. Drag left to right over all of it. Expect the pipe selected.
3. Drag right to left across the middle of the pipe. Expect a dashed box and the whole pipe selected.
4. Hold Ctrl/Cmd and drag another box. Expect the new objects added to the selection.
5. Click a pipe, then press and drag the same segment. Expect that segment to move.
6. Ctrl/Cmd+click adds another pipe, Shift+click removes it. Delete removes the selection. A colour swatch recolours it.
7. Switch to Airside and repeat with ducts. A box in one view never selects objects of the other.

## Files worth reading, in order

1. `ui/src/model/selection.ts`: `boxKind`, and `objectsInBox` with the window and crossing rules.
2. `ui/src/canvas/select/BoxOverlay.tsx`: `data-box-kind` and the solid or dashed border.
3. `ui/src/inspector/Inspector.tsx`: colour row for several selected ducts.
4. `ui/src/canvas/select/boxKinds.test.tsx` and `pipeClick.test.tsx`: the new tests.
5. `ui/src/canvas/select/select.test.tsx`: one edited assertion (a right-to-left drag now also selects the touched pipe).
6. `docs/OWNER_GUIDE.md`: the drag table.

## Known limits

- The box kind uses only the horizontal drag direction. A purely vertical drag is a window.
- Real-browser look of the dashed box was not checked by the developer. The prior reviewer (not the tester) ran the Chromium check of the solid and dashed box styles and recorded it in [this PR comment](https://github.com/jwiens-agent/fluid/pull/104#issuecomment-7716371603); the tests also check the style attribute. The tester ran no manual browser checks.
- Moving a selected whole pipe follows T9's whole-route rule, already on main; not changed here.
