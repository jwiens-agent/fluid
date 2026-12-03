# TEST_HANDOFF: P2-T16 Files and v1 drawing migration (card t_ccada8fd)

Branch `wt/t_ccada8fd`. Files changed: `ui/src/storage/**` only (plus these docs).

## Setup
```
cd ui
npm ci
npm run lint && npx tsc -b && npm test && npm run build
```
Expected: lint and tsc clean; **41 test files, 985 tests pass** (950 before + 19 developer + 16 tester); build succeeds.
New tests: `src/storage/fileio.test.tsx` and `src/storage/persistence.v1.test.tsx`; together **19 tests in 2 files**.
`persistence.test.tsx` has one renamed test (v1 key is now a read-only fallback).

Browser checks: install Playwright + headless Chromium in /tmp (not in the repo, no new dependency). Start the app with `cd ui && npm run dev` (or `npm run build && npm run preview`).

## Test cases (real browser)
1. **P2-8c file part.** Open a drawing (Open file… of `schema/examples/v2/valid/ac5-bent.json`, confirm). Click **Save to file**.
   Expected: a download named `fluid-drawing.json` equal to `JSON.stringify(doc, null, 2) + "\n"`; every `x`/`y` is an integer.
   Click **New drawing** (confirm), then **Open file…** with the saved file; expect a confirm "Replace the current drawing with fluid-drawing.json?". Accept: the drawing returns; `localStorage['fluid.drawing.v2']` after the 500 ms autosave is byte-identical to the original's `JSON.stringify`. Press Ctrl/Cmd+Z once: the drawing before opening (empty) is back — one step.
2. **Cancel.** Open a valid file, click Cancel in the confirm. Nothing changes, no undo entry.
3. **Invalid file.** Open (a) a text file with `not json`, (b) `{"version":2,"components":"x"}`, (c) any file from `schema/examples/v2/invalid/`.
   Expected each: NO confirm dialog; a red/alert notice with a readable message naming the file (e.g. "x.json is not a drawing file: it is not valid JSON."); the drawing unchanged. Dismiss clears it.
4. **P2-10 localStorage.** In a fresh profile set only `fluid.drawing.v1` to the contents of `schema/examples/valid/ac5-parallel-coils.json` and reload.
   Expected: no prompt, no notice; drawing appears converted (components on the v2 grid as in `schema/examples/v2/valid/ac5-parallel-coils.json`); Calculate gives the v1 AC5 numbers; `fluid.drawing.v1` byte-identical afterwards (also after an edit; the edit writes `fluid.drawing.v2`).
5. **v1 file.** Open `schema/examples/valid/ac5-parallel-coils.json` (v1) via Open file…, confirm. Expected: loaded converted to v2.
6. **Precedence / corruption.** v2 and v1 both set: v2 wins. v2 set to `{broken` with a valid v1: empty drawing + corrupted notice, both keys untouched (no fallback).

## Edge cases
- Opening the same file twice in a row works (input value is reset).
- A v1 key that is not JSON or has a pipe pointing at a missing id: empty drawing, corrupted notice, v1 key untouched.
- Open-end file (`schema/examples/v2/engine-invalid/open-end.json`) loads (engine problems are not refusals).

## Full suite
`cd ui && npm test` → 41 files, 985 tests passed (incl. 16 tester tests in `files.tester.test.tsx`). CI: `ci` and `portability (windows)` must be green on the final head; `portability (macos)` is ignored (owner decision).
