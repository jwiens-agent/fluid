# T11 test report (tester)

Head tested: dev 12e9da1 + tester tests. Commands run in `ui/`:
`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npx vitest run src/storage`.

## Results
- lint, typecheck, build: clean.
- Storage tests: 29 passed (14 developer + 15 tester).
- Full suite: 12 files, 185 tests passed (170 developer + 15 tester).

## Cases
| Case | Result |
|---|---|
| Developer cases in `persistence.test.tsx` (load, empty, 3 corrupted variants, dismiss-then-edit, 500 ms debounce, selection-only, pagehide, remount, setItem throws, New drawing x3) | pass (14) |
| Tester: each of the 6 `schema/examples/valid/*.json` loads, no notice, storage not rewritten, `serialize()` equals the stored doc | pass (6) |
| Tester: each of the 9 `schema/examples/invalid/*.json` gives an empty drawing, an alert notice and untouched storage | pass (9) |

## Acceptance criteria
- Debounce 500 ms: covered (developer test).
- Corrupted JSON / schema-invalid / version 2: covered (developer tests, plus tester fixtures including `bad-version.json`).
- New drawing clears after confirmation and saves the empty drawing: covered.
- Load-on-start, save-after-change with fake timers: covered.
- **SPEC AC8 (persists across a full reload in a real browser): PASS**, see below.

## Real-browser AC8 run (headless Chromium via Playwright, `page.reload()`)
Playwright is installed in /tmp/pw (not in the repo); the script is not committed. Served by `npx vite --port 5311 --host 127.0.0.1` from this branch. The canvas is a placeholder, so edits were made by calling the real store action `addComponent` from `page.evaluate` via `import('/src/store.ts')` (same module instance as the app).
1. Fresh profile: key empty, no notice. PASS
2. `addComponent('boiler')` and `addComponent('coil')`: key still null immediately; after 800 ms it holds both components (B1 boiler, C1 coil). PASS (debounce)
3. `page.reload()`: store holds B1 boiler and C1 coil again, key unchanged, no notice. PASS (AC8)
4. Seeded valid doc (boiler1) via localStorage, reload: boiler1 loaded, no notice. PASS
5. Corrupted values (`{bad`, a `version: 2` doc, a schema-invalid doc): each reload shows the alert notice with an empty drawing, and the key is byte-identical after 1.2 s. PASS
6. Dismiss the notice: it disappears, key still `{bad`. Then an edit: key replaced by a valid document after 500 ms. PASS
7. "New drawing" (confirm dialog accepted): key holds `{"version":1,"components":[],"nodes":[],"pipes":[]}`, store empty; after reload still empty, no notice. PASS
No page errors. Caveat: port 5199 was held by another worktree's dev server (T10), so the first attempt served the wrong code; I re-ran on a free port and confirmed the served source was this branch.

## Handoff notes
- The canvas is a placeholder on this branch (T9 not on main), so a drawing cannot be made in the UI. The handoff's console-seeding alternative is the only way to test reload here.
- ajv is a devDependency but is now bundled into the app (developer flagged this for the architect).
