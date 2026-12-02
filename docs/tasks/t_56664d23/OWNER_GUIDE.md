# OWNER GUIDE — P2-T4 Responsive layout and theme system

Kanban card: t_56664d23

## What changed and why
The app now fills the browser window with no page scrollbars (down to 1024×640), and has a Light/Dark theme. By default it follows your Mac's appearance setting, live. A System / Light / Dark switch in the toolbar overrides it and remembers your choice (browser storage key `fluid.theme`). Every colour in the CSS now comes from variables in `index.css`, defined for both themes. There are 8 fixed colour swatches (for later colouring of components), each tested for readable contrast on both canvas backgrounds. Pipes default to white in dark mode and near-black in light mode. The canvas theme wiring inside React Flow comes later (P2-T9); this task only exports `useTheme`.

## Run it
```
cd ui
npm ci
npm run dev
```
Open http://localhost:5173.

## Manual checks
1. Resize the window small and large: the canvas and panels follow, no page scrollbars, the drawing stays put on screen. Expect the toolbar to stay one slim row (≤ 48 px).
2. Toolbar right side shows System / Light / Dark. Default "System" highlighted.
3. macOS System Settings → Appearance: flip Light/Dark while the page is open. Expect the page to switch immediately.
4. Click Dark, then Light: the page obeys regardless of the Mac setting. Reload: the choice is kept.
5. In both modes check the side panel tabs, Calculate banner/Issues, node overlays and pipe labels are readable.

Automated: `cd ui && npm run lint && npx tsc -b && npm test && npm run build` → 327 tests pass (31 new).
6. Corrupt saved drawing: in the browser console run `localStorage.setItem('fluid.drawing.v1','{invalid-json')` and reload. Expect a themed notice floating just under the toolbar; the toolbar stays 48 px, the canvas does not move, and New drawing and Dismiss are clickable in both themes. Dismiss removes the notice.

## Fix round 1
The corrupt-storage notice used to grow inside the 48 px toolbar and clip its buttons. `.storage-notice` in `ui/src/App.css` is now a fixed overlay at `top: 48px` (CSS only; storage code untouched). Test counts unchanged: 327 pass.

## Files worth reading, in order
1. `ui/src/theme/theme.ts` — the theme store, OS tracking, persistence.
2. `ui/src/theme/ThemeSwitch.tsx` — the three-way toolbar control.
3. `ui/src/theme/colors.ts` — the swatches and the contrast maths.
4. `ui/src/index.css` — all colour variables for both themes, and the full-window layout base.
5. `ui/src/App.css`, `canvas/canvas.css`, `results/results.css`, `inspector/inspector.css` — hard-coded colours replaced by variables; layout widths.
6. `ui/src/App.tsx` — mounts the switch and starts the theme store.
7. `ui/src/theme/*.test.ts`, `ui/src/App.test.tsx` — the tests.

## Known limits
- Real-browser checks (scrollbars, live resize, screenshots of both modes) are the tester's job; jsdom cannot verify layout.
- Orange swatch is `#ed5f00` (not the plan's example `#f76b15`) because the original failed 3:1 on white.
- React Flow's own controls/background use the theme through CSS variables only; `colorMode` is P2-T9.
- I also removed a duplicated overlay block in `canvas.css` (identical copy).
- Attribution badge (`.react-flow__attribution`) is themed in canvas.css: --bg background, --text-muted text (≥4.5:1 in both modes), still visible.
