# TEST_HANDOFF: P3-T9 Inspector multi-edit of one component type (card t_99fc6d51)

Branch `feat/p3-t9-multi-edit` (worktree branch `wt/t_99fc6d51`), based on main d613530. Criterion **P3-7**.

## Setup
```
cd ui
npm ci
npm run lint && npx tsc -b && npm test && npm run build
npm run dev        # http://localhost:5173/
```
Full suite: `cd ui && npm test` → **72 files, 1501 tests pass**. New file: `src/inspector/multiEdit.test.tsx` (19 tests). One existing test edit, forced by this change: `inspector.tester.test.tsx` line 26 now expects "2 coils selected" (two coils are now a same-type selection, not "2 objects selected").

## Real-browser cases (Chromium)
Prep: place 3 coils, 1 boiler and 1 junction, and draw a pipe. Set coil loads to 1000, 2000, 3000 and all three dT to 20 (one at a time). Box- or shift-select the 3 coils.

1. **Shared and mixed display.** Title "3 coils selected". Design dT shows `20`. Load (BTU/hr) is empty with placeholder "mixed". Mode shows the shared mode. A coil set to cooling makes Mode show a disabled "mixed". No Name field, no ID. Colour, Connectors group and Delete are visible. (P3-7 bullet 1, 7)
2. **One edit changes all, one undo restores all.** Click in Design dT, type `5` after 20 (`205`). Select each coil singly: all show dT 205, loads still 1000/2000/3000. Reselect the 3, press Undo once (Ctrl/Cmd+Z): all three dT back to 20; the field shows 20. Check the JSON view after the undo: all three `dt_f: 20`. Typing in one field is one undo step; after clicking out (blur) and editing another field it is a separate step. (bullet 2, 5)
3. **Mixed field edit.** Type `750` in the empty Load field: all three loads become 750; the field is no longer "mixed". Undo: loads 1000/2000/3000 and the field is empty "mixed" again. Mode select: choose cooling → all three cooling, one undo step.
4. **Invalid values.** Clear Design dT (now equal, empty is invalid): message "Enter a number.", Calculate disabled, nothing committed (JSON unchanged). Type `0`: "Must be greater than 0.", still disabled. Type `25`: message gone, Calculate enabled, all three 25. Also try `abc`. With the mixed Load field: just click in it, or press Space: no message, Calculate stays enabled, nothing committed. Leave an invalid draft pending, then change the selection: Calculate is enabled again. (bullet 3, 4)
5. **Boilers/chillers.** Two boilers with supply 120 and 140: Supply temperature (F) is empty "mixed"; `150` sets both; `300` is refused ("Must be between 32 and 250 F."). Same for two chillers.
6. **Connectors group applies to all.** With the 3 coils selected click "Switch in/out": all three coils get their markers switched; one undo restores all. Click "Same side" then "Top": all three change. If layouts differ, the checkbox is indeterminate and nothing in Sides is checked until the arrangement is shared.
7. **Mixed types.** Select a boiler and a coil: title "2 objects selected", Colour and Delete only; no fields, no Connectors group.
8. **Junction or pipe included.** Select 2 coils plus the junction, then 2 coils plus a pipe (whole pipe or a segment): same count view, Colour (if any component/pipe is in it) and Delete only.
9. **Delete and Colour** in the same-type view act on all selected components (colour is one undo step).

## Edge cases
- Select 1 coil: the Phase 2 single view with Name and ID is unchanged.
- Undo/redo/load re-syncs the drafts (case 2, 3).
- Title pluralises: coils, boilers, chillers.
