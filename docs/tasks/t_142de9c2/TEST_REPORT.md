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
See "Round 1 (tester, card t_47bb49e7)" below for the exact-head CI result. (The round-0 run above was on b5810dd; its count 2110/105 files is superseded by 2124/106 files at the round-1 head 24dfb88.)

## Round 1 (tester, card t_47bb49e7): architect's required changes
Developer head tested: **24dfb88** (PR #81; the card text says 425726f, which is the previous head: the developer pushed one commit on top). Tester adds evidence only (probe script, screenshots, this report). No application or test code changed.

### Commands (in `ui/`) and results
- `npm ci`, `npm run lint`, `npm run typecheck`, `npm run build`: clean (build prints only the usual chunk-size warning).
- `npm test`: **2124 passed (2124), 106 files**. This matches the handoff.
- Developer's tests for this round: `src/canvas/ductRendering.test.tsx` (14 tests), included in the full run above.
- Probe script: `screenshots/round1-probes.mjs` (Playwright, headless Chromium, Vite dev server on this head at :5191, `airside-demo.json` loaded through `parseDrawing` and `resetDocument`; box-select is a real mouse drag with the Select tool; zoom set through the viewport store with the view re-mounted). Page errors: none.

### Browser probes (both themes, zoom 0.5, 1, 2; 30 crops `screenshots/r1-*.png`)
| # | Probe | Result |
|---|-------|--------|
| a | X1/X2 crossing, no junction, unselected: `r1-a-crossing-{light,dark}-z{0.5,1,2}.png` | pass. A clear gap in X2 either side of X1 at all six combinations (checked by eye at light 0.5, light 2, dark 1; the others captured with the same script). X1 stays unbroken; the two ducts do not look joined. |
| b | Real mouse box-select of X2 only: `r1-b-boxselect-*.png` | pass. Selection is `["X2"]` in all 6 runs. Computed styles: `duct-halo-outer` 14px, `duct-halo` 12px, both `stroke-linecap: butt`. Visually the halo shows on both sides outside the 8 px casing and keeps the crossing gap (light 2, dark 1, dark 2 checked by eye). Halo is not hidden by the casing. |
| c | Straight approach to C1 `out`, R1 `in`, R2 `in`: `r1-c-ports-coilout-*`, `r1-c-ports-roomin-R1-*`, `r1-c-ports-roomin-R2-*` | pass. The triangle marker is fully visible and the duct stops a short, visible distance before it (light 2 coil out, dark 2 R1 in checked by eye). At 0.5 the crops are only about 80x60 px; the marker is present but small. |
| AC6 refresh | `ac6-walk.mjs` re-run on this head: refreshed `airside-*.png`, `zoom-*-duct-*.png`, `direct-load-refused.png`, `air-side-control-draft.png` | pass. Direct-load click: draft stays null, doc unchanged, notice "A Direct load coil has no air connectors". Air side coil port starts a draft. Page errors: none. |

### AC1–AC6 on this head
All still hold. AC1–AC3, AC5: full suite 2124 pass, the T10 tests unchanged. AC4: preference tests pass (unit only). AC6: refreshed browser evidence above. Round-1 items: (1) crossing gap, (2) selection halos incl. box select, (3) port triangles visible: each covered by a ductRendering test and a browser probe. Uncovered criteria: none.

### Notes
- The card text names 425726f as the current head; the actual head is 24dfb88. `git diff 425726f..24dfb88 --stat` touches only PipeLayer.tsx, canvas.css, ductRendering.test.tsx and docs/tasks/t_142de9c2/**, as the handoff states.
- The handoff's TEST_HANDOFF "Full suite" paragraph still says 2110 / 105 files; the round-1 line in Setup (2124 / 106) is the correct one. Cosmetic.
- The red circles in crops are the open-end markers of X1/X2 (not attached to anything); that is expected.
