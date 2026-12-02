# TEST_HANDOFF — P2-T4 Responsive layout and theme system (card t_56664d23)

Branch `wt/t_56664d23`. Scope: UI CSS/theme only (`ui/src/theme/**`, the five CSS files, `App.tsx`, `App.test.tsx`). Nothing under `ui/src/model/**` is touched. React Flow `colorMode` is NOT wired here (P2-T9).

## Setup
```
cd ui
npm ci
npm run lint && npx tsc -b && npm test && npm run build
```
Expected: lint clean, typecheck clean, **23 test files, 327 tests passed** (296 before this task + 31 new: theme.test.ts 9, colors.test.ts 21, App.test.tsx +1), build succeeds.

Run the app: `npm run dev` (http://localhost:5173). Install Playwright + headless Chromium in /tmp only, never in the repo.

## Unit-level cases (automated, already in the suite)
| Case | Input | Expected | Criterion |
|---|---|---|---|
| Default from OS | mocked `matchMedia` dark / light, no stored value | `data-theme` = dark / light, preference `system` | P2-11 default |
| Live OS change | flip mocked OS while on `system` | `data-theme` follows | P2-11 live |
| Override | `setPreference('dark'/'light')` then flip OS | stays on override | P2-11 switch |
| Persistence | set `dark`, re-init | `localStorage['fluid.theme']`=`dark`, restored | P2-11 reload |
| Invalid stored value | `fluid.theme='purple'` | falls back to `system` | edge |
| Swatch contrast | 8 swatches × light `#ffffff`, dark `#16171d` | each ≥ 3:1 | E16 |
| `--pipe-default` | read `index.css` | `#1f1f1f` light, `#ffffff` dark | criterion |
| No hard-coded colours | the four other CSS files | no hex / rgb() | build item |
| Toolbar switch | render App | group "Theme" with System, Light, Dark | App smoke |

Note: orange was darkened from the plan's example `#f76b15` to `#ed5f00` because the original gave 2.97:1 on white (plan allows adjusting shades).

## Real-browser checks (tester)
Use a v1 drawing on screen (e.g. load a drawing with a boiler, pipes, a junction, and press Calculate so overlays show).

1. **P2-1 layout.** Viewport 1024×640, 1366×768 and full screen: `document.documentElement.scrollWidth <= innerWidth` and `scrollHeight <= innerHeight` (no page scrollbars); toolbar ≤ 48 px; palette ≈ 112 px wide; side panel width = clamp(260px, 24vw, 360px) and scrolls internally (try the JSON tab with a big drawing).
2. **Live resize.** Resize from 1366×768 to 1024×640 and back with `page.setViewportSize`: canvas and panels follow, no scrollbars appear, and the drawing keeps its on-screen position (node screen coordinates unchanged since the viewport is top-left anchored).
3. **Default follows OS.** Fresh context with `colorScheme: 'dark'` → `html[data-theme=dark]`, switch shows System pressed; `page.emulateMedia({colorScheme:'light'})` switches live to light without reload.
4. **Switch overrides and persists.** Click Dark while OS is light → dark; reload → still dark; `localStorage['fluid.theme']==='dark'`. Click System → follows OS again.
5. **Readability.** In both modes, screenshots with a drawing, a selected node, an error banner/issues (e.g. an open-ended pipe), the Issues, JSON and Inspector tabs. Everything (panels, buttons, tabs, nodes, labels, overlays) must be readable. Pipes are white on dark and near-black on light. Commit screenshots under `docs/tasks/t_56664d23/`.

## Edge cases
- localStorage unavailable: app still loads (falls back to system).
- Both `prefers-color-scheme` values with explicit Light/Dark override.

## Full suite
`cd ui && npm test` → 23 files, 327 tests pass.
