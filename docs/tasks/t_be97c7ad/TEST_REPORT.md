# Test report: V2.1.1-T12 (head 8b2ecc1 + fix round 1)

Commands (in `ui/`): `npx vitest run` (full), `npx vitest run src/canvas/select`, `npx tsc --noEmit -p .`, `npx eslint src/canvas/select`.

## Results
- Full suite before my file: 146 files, 2702 tests pass (matches handoff). tsc and eslint clean.
- Developer cases in boxKinds.test.tsx (14) and pipeClick.test.tsx (7): pass.
- My `boxKinds.tester.test.tsx` (6 cases): pass. Crossing box touching only the middle of a leg of a U pipe selects it whole; window over the same area selects nothing; window selects fully-inside pipe only; a missing crossing selects nothing; boxSelect follows drag direction and Ctrl adds in order; overlay is solid/`window` and dashed/`crossing`.

## Criteria coverage
1. Click, drag a segment, Ctrl/Shift: pipeClick.test.tsx. 2. Window/crossing and overlay: boxKinds tests plus mine. 3. Ctrl+drag, current view only: boxKinds tests. 4. Delete and colour: pipeClick tests. All covered; none uncovered.

## Handoff notes
Handoff was clear and matched. Manual browser checks were not run. CI result is recorded in the card verdict.

## Fix round 1 additions
- Exact count collected: 147 files, 2714 tests, all pass (was 2707 at 8b2ecc1; the 7 new are 6 in pipeClick.test.tsx and 1 in Inspector.test.tsx).
- Different-leg Shift coverage (pipeClick.test.tsx, Water and Airside each): click leg 0, Ctrl-click B, Shift-click leg 1 of A leaves only B in `selection` and `segments`; same-leg Shift as control; plain click and drag on B still moves B's segment after the removal.
- `canvas.test.tsx` "a pipe segment click..." updated: Shift on leg 1 now also drops leg 0's ref.
- Inspector test (two ducts, Airside, red swatch): fails on main's Inspector.tsx, passes now. Without the selection.ts fix, 4 of the Shift cases fail (checked).
