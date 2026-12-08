# TEST_REPORT: V2.1-T10 Airside canvas (tester, card t_c06a6e51)

Developer head tested: b5810dd (PR #81). Tester adds evidence files only (no application or test code changed).

## Commands (in `ui/`)
`npm ci`, `npm run lint`, `npm run typecheck`, `npm run build`: clean.
`npm test`: **2110 passed (105 files)**. `npx vitest run src/canvas/airsideNodes.test.tsx src/canvas/ductStyle.test.tsx`: 16 passed (12 + 4).

## Acceptance criteria
| AC | Evidence | Result |
|----|----------|--------|
| AC1 rooms, Air side coil ports, Direct load coil, Water unchanged | airsideNodes.test.tsx (room, Air side coil, Direct load, Water view cases); browser: Room nodes with 2 markers, C1 two markers, C2 faded "Direct load" with no markers; Water view C2 shows both markers | pass |
| AC2 ducts look different from pipes | ductStyle.test.tsx; browser computed styles: duct casing stroke 8px + core 4px, pipe 2px; square duct junction | pass |
| AC3 port rule | airsideNodes.test.tsx "Pipe tool port rule"; browser refusal (below) | pass |
| AC4 preferences | airsideNodes.test.tsx "Preferences apply" | pass (unit only) |
| AC5 no regression, fixture-only edits | full suite 2110 pass; `git diff origin/main` on the two existing test files shows only the fixture lines: `AIR_SIDE`/`DIRECT_LOAD` constants, `coilType` argument (default `direct_load`) on `base()`/`withDuct()`, three `'air_side'` call sites, one coil line in viewSwitch.test.tsx. No `it(`/`expect(` line changed. "renames, recolours…" test untouched, Direct load coil | pass |
| AC6 real browser | below | pass |

## AC6: real browser (headless Chromium via Playwright, Vite dev server on this branch, port 5191; the API was not started, as nothing here needs Calculate)
Script: `screenshots/ac6-walk.mjs`. The document is seeded through the store: boiler B1, Air side coil C1, Direct load coil C2, rooms R1 and R2, duct junction J1, ducts D1 (C1 out to J1) and D2 (J1 to R1 in), pipe P1 (B1 to C1). Page errors: none.
- Screenshots, both themes: `screenshots/airside-light.png`, `airside-dark.png` (rooms labelled "Room", C1 with markers, C2 dimmed with "Direct load" and no markers, ducts with a square junction). Readable in both themes.
- Duct vs pipe at zoom 0.5, 1, 2, both themes: `zoom-<z>-duct-<theme>.png` and `zoom-<z>-pipe-<theme>.png`. A duct is a wide outlined band with a lighter core; the pipe is one thin dark line. Distinguishable at all three zooms (checked by eye at 0.5 and 2 in the light theme, 2 in dark; 1 and the other dark zooms were captured and measured by style only).
- Direct load refusal: `direct-load-refused.png`. With the Duct tool, clicking C2's port point: draft stays null, document byte-identical, notice "A Direct load coil has no air connectors". Control: clicking the free Air side C1 in-port starts a draft (`air-side-control-draft.png`).

## Notes
- The Airside view shows no water pipes, so the pipe/duct comparison uses the Water and Airside views at the same zoom.
- Setting zoom needs a view remount (Canvas reads `defaultViewport` at mount); the script switches views to apply it. Not a defect.
- The handoff matched reality; nothing unclear. Uncovered criteria: none. AC4 has no browser check (not required).

## CI
See the final section appended after the run on the pushed head.
