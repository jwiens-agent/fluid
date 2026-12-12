# Owner guide: V2.1.1-T1 Coils default to Air side; Airside Coil button

## What changed and why
A new coil is now Air side (cooling set from L86) instead of Direct load, from either palette. The Airside palette has a Coil button. The Airside view shows Air side coils only: a Direct load coil is not drawn there at all, instead of a dimmed box. The drawing format is still v3; old files open unchanged.

## Run it
```
cd ui && npm ci && npm run dev
```
Checks:
1. Water view: place a Coil. Inspector shows Air side. Expect: Air side, 55 F leaving air.
2. Airside view: palette shows Room, Coil, Duct junction, Duct. Place a Coil: it snaps to the grid; in the Water view it sits at the same point.
3. Set a coil to Direct load: it vanishes from the Airside view and its ducts get open ends. Set Air side: it returns.
4. Open an older example file: its coils stay Direct load.

## Files to read, in order
1. `ui/src/model/defaults.ts` - new coil default is Air side (one place to change, Q-V2.1.1-2).
2. `ui/src/model/views.ts` - the lens hides Direct load coils; a coil added in Airside is added to the drawing with its water position copied.
3. `ui/src/canvas/Palette.tsx` - Coil button in the Airside palette.
4. `ui/src/model/coilDefault.test.ts`, `ui/src/canvas/place/airsideCoil.test.tsx` - new tests.
5. Edited existing tests: listed in TEST_HANDOFF.md under "L87 test edits".

## Known limits
- Q-V2.1.1-2 (the defaults) is still open; the cooling set is used for now.
- The water/airside position copy is temporary until T8.
- Placement code in `placeTool.ts` needed no change (it already handled the Airside coil kind).
- Not tested by hand in a browser; covered by jsdom tests only.
