# Owner guide: P3.2-T1 Preferences store

## What changed and why
Phase 3.2 adds user preferences. This first task adds only the store behind them: `ui/src/prefs/prefs.ts`. It holds the eleven settings (result text size, show results, card values, decimals, label size, grid, default connector layout, nudge step, delete confirmation, units) with their defaults, saves them in the browser under `fluid.preferences.v1`, and checks each one on load. A bad or missing value falls back to that field's default; the others survive. There is no screen yet; the dialog comes in later tasks. Nothing touches the drawing, undo history or saved files.

## Run it
```
cd ui
npm ci
npm test -- src/prefs
npm run lint && npm run typecheck && npm run build
```
Expected: 67 prefs tests pass; whole suite 1568 pass.

## Manual checks
There is nothing visible in the app yet. In the browser console of a dev build you can't reach the module directly, so rely on the tests. To see behaviour: run `npm test -- src/prefs` and read the test names, which list each case (defaults, corrupt/partial/out-of-range, persistence across reload, reset, CSS variables, isolation).

## Files to read
1. `ui/src/prefs/prefs.ts`: the store, validation, reset, CSS binding.
2. `ui/src/prefs/prefs.test.ts`: the tests.

## Known limits
- No UI, and nothing reads the preferences yet; later tasks wire them in.
- Tabs are not synced; the last write wins.
- Not tested in a real browser (no UI to test).
