# Tester handoff: V2.1.1-T1 Coils default to Air side; Airside Coil button

Card t_00d4bb21, branch `feat/v2-1-1-t1` (worktree branch `wt/t_00d4bb21`).

## Setup
```
cd ui && npm ci
npm run lint && npm run typecheck && npm test
```
Expected: lint and typecheck clean; `Tests 2437 passed (2437)`, 121 files.

## Test cases (UI: `npm run dev`, open the printed URL)
1. **Water palette coil (AC1).** Water view, Coil button, click the canvas. Inspector: Coil type = Air side, leaving air 55 F. Switch to Airside: the coil is there with in/out air connectors. Draw a duct from a room to it; it connects.
2. **Airside palette coil (AC2).** Airside view: palette lists Room, Coil, Duct junction, Duct. Click Coil, click near a grid point: coil appears under the pointer snapped to the grid, Air side. Switch to Water: same grid point. Undo once: gone.
3. **Direct load hidden (AC3).** Select a coil, set Coil type Direct load. In the Airside view it has no node, no dimmed box, and a duct end dragged over its old place does not snap. Its ducts show open ends. Set Air side again: it returns at its previous Airside position, ducts reconnect. Water view still shows it.
4. **Old files (AC4).** Open a v1 or v2 example (`schema/examples/valid`, `v2/valid`): coils are Direct load. Open any `schema/examples/v3/valid` file and save: content unchanged.
5. **Undo (AC5).** Each placement and each type switch is one Undo.

Covered by tests: `ui/src/model/coilDefault.test.ts` (AC1, AC4), `ui/src/canvas/place/airsideCoil.test.tsx` (AC2, AC3, AC5).

## Edge cases
- A v3 duct that ends on a Direct load coil keeps its reference until the first edit.
- Copy/paste a coil: pasted coil keeps its type.
- Defaults are in `defaultParameters('coil')` only (Q-V2.1.1-2 is still open).

## L87 test edits (each replaced by a requirement)
- R25.1 (new coil is Air side replaces R22.1 Direct load default): `model/ops.test.ts`, `model/ops.v3.test.ts`, `model/p2t6.rvalid.tester.test.ts`, `inspector/Inspector.test.tsx`, `inspector/colours.test.tsx`, `inspector/inspector.tester.test.tsx`, `inspector/multiEdit.test.tsx`, `inspector/tester.integration.test.tsx`, `json/JsonView.test.tsx` (now set the coil to Direct load first, or expect the Air side default).
- R25.2 (Direct load coil not in Airside view replaces R20.2 dimmed box): `canvas/airsideNodes.test.tsx`, `model/views.test.ts`, `model/views.tester.test.ts`, `store.views.test.tsx`, `inspector/airside.test.tsx`, `inspector/t11.round1.tester.test.tsx`.
- R25.3 (Airside palette Coil): `canvas/viewSwitch.test.tsx`; and `views.test.ts` (a coil added in the Airside view is now added, 70.1.5).
