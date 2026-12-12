# Test report: V2.1.1-T1 Coils default to Air side; Airside Coil button

Card t_00d4bb21, PR #99, branch feat/v2-1-1-t1, developer head 8c92cbd.

## Commands
```
cd ui && npm run lint && npm run typecheck && npm test
npx vitest run src/model/coilDefault.tester.test.ts src/canvas/place/airsideCoil.tester.test.tsx
```
Lint and typecheck clean. Full suite: 123 files, 2482 tests passed (developer's 2437 plus my 45).

## New tests
`ui/src/model/coilDefault.tester.test.ts` (R25.1, AC1, AC4):
- placed coil is Air side with the cooling set at the given grid point: pass
- boiler/chiller defaults unchanged: pass
- Direct load type-switch defaults keep 10000/20 and the given mode: pass
- every v3 fixture (17 files): Airside view lists exactly the Air side coils: pass
- every v3 fixture: an unedited Airside and Water view applies back to an equal document: pass

`ui/src/canvas/place/airsideCoil.tester.test.tsx` (AC2, AC3, AC5):
- Airside palette order Room, Coil, Duct junction, Duct; Water palette keeps Coil: pass
- two Airside placements snap to the nearest grid point, undo twice, redo: pass
- an Airside placement leaves an existing Direct load coil unchanged and hidden: pass
- Water-palette coil appears in the Airside view; one undo removes it: pass

## Acceptance criteria coverage
1. Water coil Air side, connectors, duct snaps: developer's coilDefault.test.ts plus mine. Covered.
2. Airside palette coil, snapping, same point in Water: developer's airsideCoil.test.tsx plus mine. Covered.
3. Direct load hidden, return at saved position, open duct ends: developer's airsideCoil.test.tsx; mine cover hiding. Covered.
4. v1/v2 Direct load, v3 unchanged: developer's coilDefault.test.ts; mine add the lens round trip. Covered.
5. One undo per placement and switch: both files. Covered.
Uncovered: none. Not tested in a browser (jsdom only); the manual steps in TEST_HANDOFF.md were not run by hand.

## Handoff notes
Handoff was clear and correct (2437 tests, 121 files reproduced). Q-V2.1.1-2 (new coil defaults) is still open; defaults are in `defaultParameters('coil')` only.
