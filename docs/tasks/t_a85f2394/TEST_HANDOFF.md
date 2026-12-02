# T11 test handoff (localStorage save and load)

Branch `wt/t_a85f2394`. Files: `ui/src/storage/persistence.ts`, `DrawingMenu.tsx`, `persistence.test.tsx`.

## Setup
```
cd ui
npm ci
```

## Full suite (expected: 12 files, 185 tests pass; 14 developer tests in `src/storage/persistence.test.tsx` plus 15 tester tests in `persistence.fixtures.tester.test.tsx`)
```
npm run lint && npm run typecheck && npm test && npm run build
```
Storage tests only: `npx vitest run src/storage` (expected 29 passed).

## Automated cases (all in persistence.test.tsx)
| Case | Expected | Criterion |
|---|---|---|
| valid stored drawing | store holds those nodes/edges; `serialize()` equals stored doc; no notice; storage not rewritten | load on start |
| empty storage | empty drawing, no notice, nothing written | load on start |
| unparseable JSON / schema-invalid / `version: 2` | empty store, `role=alert` notice, storage unchanged after 5 s | corrupted data |
| dismiss notice, then edit | notice gone; stored `{bad` still there; after edit + 500 ms replaced by the new drawing | stored value untouched until first edit |
| edit, 499 ms | nothing saved; a second edit restarts the 500 ms window; saved at 500 ms | debounce 500 ms |
| selection-only change | no write | autosave on document change only |
| `pagehide` with pending save | saved immediately | reload safety |
| unmount + remount | same drawing restored | persistence |
| `setItem` throws | no exception | robustness |
| New drawing, confirm declined | nothing changes | New drawing |
| New drawing, confirmed | store empty, empty doc `{version:1,components:[],nodes:[],pipes:[]}` saved at once | New drawing |
| New drawing on corrupted data | notice cleared, empty doc saved | New drawing |

## Manual: SPEC AC8 in a real browser (required)
The canvas is still a placeholder until T9 lands on main, so on this branch alone you cannot draw. Two ways:
1. If T9 is on main, merge it locally, run `cd ui && npm run dev`, open the printed URL, add a boiler and a coil, wait 1 s, press F5. Expected: both are still there.
2. Otherwise, in the browser console on the dev URL:
   `localStorage.setItem('fluid.drawing.v1', JSON.stringify({version:1,components:[{id:'boiler1',type:'boiler',position:{x:40,y:60},parameters:{supply_temp_f:180}}],nodes:[],pipes:[]}))` then reload. Expected: no notice.
Corrupted data in the browser: `localStorage.setItem('fluid.drawing.v1','{bad')`, reload. Expected: an alert notice "The saved drawing could not be read..." with Dismiss; `localStorage.getItem('fluid.drawing.v1')` still `{bad`. Dismiss hides it. "New drawing" asks to confirm; OK then the key holds the empty document. Repeat with a `version: 2` document.

## Notes
- The developer could not open the browser tool on localhost (blocked), so the real-browser AC8 check was not done by the developer. The dev server was checked with curl to serve the schema JSON import (HTTP 200).
- No shared shell tests needed changing.
