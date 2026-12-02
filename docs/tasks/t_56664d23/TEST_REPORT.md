# TEST_REPORT — P2-T4 Responsive layout and theme system (card t_56664d23, PR #19)

Tested head: a84b198 (dev) + tester files. Verdict: **CHANGES REQUESTED** (one dark-mode readability defect).

## Commands
- `cd ui && npm ci && npm run lint && npx tsc -b && npm test && npm run build` → lint clean, tsc clean, **23 files / 327 tests passed**, build ok. (Matches the handoff; no new vitest files added by tester, so counts unchanged.)
- `cd ui && npm run preview -- --port 4174`, then `cd /tmp/pw && BASE=http://localhost:4174 CHROMIUM=/opt/playwright/chromium-1255/chrome-linux-arm64/chrome node docs/tasks/t_56664d23/tester/browser-check.mjs` (Playwright in /tmp/pw, nothing installed in the repo). Result **39/41 checks pass**; the 2 fails are the same defect (below).
- Drawing: `schema/examples/valid/ac5-parallel-coils.json` (v1) seeded into `fluid.drawing.v1`. The macOS engine binary cannot run in the Linux sandbox, so `/api/v1/calculate` is answered by Playwright routing with the repo's real engine fixtures (`schema/examples/results/{ac5,invalid,ok-with-warnings}.result.json`).

## Cases
| Case | Result |
|---|---|
| P2-1 at 1024×640, 1366×768, 1920×1080: no page scrollbars (html+body scroll = viewport), toolbar 48px, palette 112px, side panel = clamp(260px,24vw,360px) (260 / 327.8 / 360), canvas fills remaining height | PASS (15 checks) |
| P2-1 JSON tab at 1024×640: page has no scroll; scrolling happens inside the panel | PASS |
| P2-1 live resize 1366×768 → 1024×640 → 1366×768 → 1100×700 → back: no scrollbars, canvas follows, node screen positions identical (no jump) | PASS (8 checks) |
| P2-11 default follows emulated `prefers-color-scheme: dark`; System pressed | PASS |
| P2-11 live switch dark→light→dark without reload | PASS |
| P2-11 Light overrides dark OS; survives reload; `fluid.theme` persisted | PASS |
| P2-11 Dark overrides light OS; survives reload; ignores later OS change | PASS |
| P2-11 System follows OS again | PASS |
| Readability, both modes: automated contrast audit of all visible text (25 elements each, 4.5:1) except the React Flow attribution | PASS (light and dark) |
| Pipe stroke: near-black `rgb(31,31,31)` light, white dark | PASS |
| Screenshots of both modes (calculated overlays, Inspector, JSON, Issues, error result, warning result), visually reviewed | PASS except the item below |
| **Readability: React Flow attribution badge (bottom-right of canvas)** | **FAIL** — dark: grey `#999` text on a light-grey box over the dark canvas, contrast **1.19:1**, unreadable patch (`dark-*.png` bottom right); light: 2.85:1 |
| Full suite | PASS 327/327 |

Screenshots: `docs/tasks/t_56664d23/{light,dark}-{calculate,inspector,json,issues,invalid,ok-with-warnings}.png` and `layout-*.png`.

## Defect
`.react-flow__attribution` is not themed (library default: `rgba(255,255,255,.5)` background, `#999` text), so in dark mode it renders as an unreadable grey rectangle; in light it is 2.85:1. The task requires "everything readable in both modes". Minimal fix: style `.react-flow__attribution` (background `var(--panel-bg)`-like, link colour `var(--text-muted)`) in `canvas.css`; keep the attribution visible. Re-run `browser-check.mjs`; the attribution check should pass in both modes.

## Observations (not blocking)
- Pipe labels overlap each other on the dense ac5 drawing (v1 overlay behaviour, not caused by this task).
- Handoff was accurate; branch name differs from the card body (`wt/t_56664d23` vs `feat/p2-t4-layout-theme`) as the developer noted.

## Acceptance criteria coverage
P2-1 (three sizes, no scrollbars, live resize, no jump): covered. P2-11 theme (default follows OS incl. live, switch overrides, persists, readable in both modes): covered; the readable part fails on the attribution badge. All criteria are covered by at least one case.

## CI
PR #19 at the time of this report (a84b198): `ci` pass, `portability (windows)` pass, `portability (macos)` pending. Final CI on the tester head is recorded in the verdict.

## Re-test at dev head 2526c35 (attribution fix)
- `cd ui && npm run lint`, `tsc --noEmit`, `npm run build`: clean. `vitest run`: 23 files, 327 passed.
- `browser-check.mjs` against `vite preview --port 4174`: **41/41 pass**. Attribution contrast is 6.90:1 (light) and 7.50:1 (dark), badge still visible. Earlier defect fixed.
- Screenshots in this folder were regenerated in both modes.
- No uncovered criteria; no new handoff issues.
