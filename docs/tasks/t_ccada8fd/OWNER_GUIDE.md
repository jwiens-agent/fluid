# Owner guide: P2-T16 Files and v1 drawing migration

## What changed and why
The drawing menu now has **Save to file** and **Open file…**, and the app can start from an old v1 drawing. Saving downloads `fluid-drawing.json` (pretty JSON). Opening checks the file first, and only asks "Replace the current drawing with …?" if the file is acceptable; a bad file shows a readable message and nothing changes. A good file loads as one undo step. If there is no v2 saved drawing but there is a v1 one (`fluid.drawing.v1`), it is converted to the new grid format at start, with no prompt. The v1 entry is only read, never written or deleted, so `release/v1` still opens it.

## Run it
```
cd ui
npm ci
npm run dev
```
Open the URL shown.

## Manual checks
1. Click **Open file…**, pick `schema/examples/v2/valid/ac5-bent.json`, confirm. The drawing appears.
2. Click **Save to file**. A file `fluid-drawing.json` downloads.
3. **New drawing** (confirm), then **Open file…** with the downloaded file and confirm: same drawing back. Press undo once: it is empty again.
4. **Open file…** and choose a text file that is not JSON: a message appears, no confirmation, drawing unchanged.
5. Choose Cancel in the confirm for a valid file: nothing changes.
6. In browser dev tools, clear `fluid.drawing.v2`, set `fluid.drawing.v1` to the contents of `schema/examples/valid/ac5-parallel-coils.json`, reload: the AC5 drawing appears converted. The v1 value is unchanged.
7. Open `schema/examples/valid/ac5-parallel-coils.json` (a v1 file) with Open file…: converts too.

## Files worth reading (in order)
1. `ui/src/storage/fileio.ts`: save download and open flow (parse → validate → confirm → load).
2. `ui/src/storage/persistence.ts`: the small v1-key fallback in `readStoredDrawing`.
3. `ui/src/storage/DrawingMenu.tsx`: the two new buttons and the file error notice.
4. `ui/src/storage/fileio.test.tsx`, `ui/src/storage/persistence.v1.test.tsx`: 19 new tests. `persistence.test.tsx` has one renamed test and reformatting.

## Tests
`cd ui && npm test`: 41 files, 985 tests (19 developer + 16 tester).

## Known limits
- Only `ui/src/storage/**` changed; `store.ts` and `ui/src/model/**` untouched.
- "Calculate gives the v1 AC5 numbers" and the real download are for the tester's browser run; the unit tests check the converted drawing equals the v2 fixture.
- A corrupted v2 value does not fall back to v1 (the v2 key wins, even when broken).
