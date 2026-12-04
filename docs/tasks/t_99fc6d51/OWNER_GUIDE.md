# Owner guide: P3-T9 multi-edit of one component type

## What changed and why
When you select two or more components of the same type (all coils, all boilers or all chillers), the Inspector now lets you edit them together (SPEC R13). Each field shows the common value, or stays empty with the hint "mixed" if the values differ. Typing a valid value sets it on all of them as one undo step; fields you don't touch keep each component's own value. Invalid values are refused with a message and keep Calculate disabled, exactly as for one component. Any other multi-selection (mixed types, or including a junction or pipe) keeps the Phase 2 view: count, colour and Delete. Name and ID are not shown in the multi view.

## Run it
```
cd ui && npm ci && npm run dev
```
Open http://localhost:5173/.

## Manual checks
1. Place 3 coils, give them different loads and the same dT. Select all three (box select). Expect "3 coils selected", dT shows the number, Load is empty with "mixed".
2. Type a value in dT: all three change. Press Undo once: all three go back.
3. Type `0` in Design dT: red message, Calculate disabled. Type `25`: fine again.
4. Click "Switch in/out" in Connectors: all three coils switch; Undo reverts all.
5. Select a boiler and a coil: only "2 objects selected", colour and Delete.
6. Select 2 coils and a junction or pipe: same count view.

## Files to read, in order
1. `ui/src/inspector/SameTypeView.tsx` (new): the same-type check, `MultiNumberField`, mode select, the view.
2. `ui/src/inspector/Inspector.tsx`: picks `SameTypeView` for same-type selections; the colour row moved out.
3. `ui/src/inspector/ColorRow.tsx` (new): the colour row, moved unchanged so both views share it.
4. `ui/src/inspector/multiEdit.test.tsx` (new): 19 tests for the rules above.
5. `ui/src/inspector/inspector.tester.test.tsx`: one expectation changed ("2 coils selected").

## Known limits
- The tester's real-browser pass is still to come; only jsdom unit tests were run (full suite 1501 pass, lint, typecheck, build clean).
- The view re-syncs after undo/redo/load; a commit by itself keeps what you typed (for example `205`).
- `validation.ts` and `inspector.css` needed no change.
