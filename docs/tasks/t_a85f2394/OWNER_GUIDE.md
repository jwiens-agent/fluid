# T11 owner guide: save and load in the browser

## What changed
The app now remembers your drawing. Every change is saved to the browser (key `fluid.drawing.v1`) half a second after you stop editing, and loaded when the page opens. Saved data is checked against the shared JSON schema; if it is broken, the app starts empty, shows a dismissible notice, and leaves the saved data alone until you edit. A "New drawing" button (with confirmation) clears everything and saves the empty drawing.

## Run it
```
cd ui && npm ci && npm run dev
```
Open the printed URL. You will see a "New drawing" button in the top bar.

## Manual checks
1. Fresh browser profile: top bar shows "New drawing", no notice.
2. Console: `localStorage.setItem('fluid.drawing.v1','{bad')`, reload. Expect a notice; value unchanged; Dismiss hides it.
3. Click New drawing, press Cancel: nothing changes. Press OK: `localStorage.getItem('fluid.drawing.v1')` is the empty document.
4. With the canvas (T9) merged: draw, wait 1 s, reload; the drawing is still there.

## Files to read, in order
1. `ui/src/storage/persistence.ts`: load, validation, debounced autosave, notice state.
2. `ui/src/storage/DrawingMenu.tsx`: New drawing button and notice.
3. `ui/src/storage/persistence.test.tsx`: 14 tests.

## Known limits
- ajv is listed under devDependencies already; it is now also bundled in the app (no dependency added, but it may belong in `dependencies`; package.json is outside this task's files).
- The schema is imported from `schema/` outside `ui/`; works in dev, test and build.
- A pending save is flushed on `pagehide`; a hard crash within 500 ms loses that edit.
- Schema validation does not check cross-references (a pipe pointing to a missing node); the engine reports those.
- Real-browser reload (AC8) was not run by the developer (localhost blocked in the browser tool); covered by a remount test only.
- Tests: 185 total in `ui/` (170 developer, 15 tester-added in `persistence.fixtures.tester.test.tsx`); 14 of the developer tests are new in this card.
