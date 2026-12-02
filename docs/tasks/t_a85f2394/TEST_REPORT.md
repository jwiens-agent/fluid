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
- **SPEC AC8 (persists across a full reload in a real browser): NOT VERIFIED.** The tester browser tool refuses `http://localhost:5199` and `http://127.0.0.1:5199` ("Blocked: URL targets a private or internal address"), and the sandbox has no local browser. The dev server did start (`npm run dev`, HTTP 200). Only the jsdom unmount/remount test covers persistence. A human needs to do the manual steps in TEST_HANDOFF.md.

## Handoff notes
- The canvas is a placeholder on this branch (T9 not on main), so a drawing cannot be made in the UI. The handoff's console-seeding alternative is the only way to test reload here.
- ajv is a devDependency but is now bundled into the app (developer flagged this for the architect).
