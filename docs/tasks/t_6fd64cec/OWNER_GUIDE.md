# Owner guide: P3.2-T9 Owner guide and traceability

Kanban card: t_6fd64cec

## What changed and why

`docs/OWNER_GUIDE.md` now covers Phase 3.1 and 3.2 (result text and Preferences). Two new sections: **17** (what the Preferences are, every range and default, where they are stored, how units work, and a numbered walk-through) and **18** (each SPEC criterion traced to the real test files and `docs/tasks/<card>/` folders). Sections 5, 7.2, 7.3, 8, 9.1, 10 and 12 were updated. Section 17 starts with how to start both the engine API and the UI, which the per-task guides had left out. Docs only: no code changed.

## How to read it on the Mac

Open `docs/OWNER_GUIDE.md` and go to section 17. To follow it, start two terminals in the repo folder: `cargo run -p fluid-api`, and `cd ui`, `npm ci`, `npm run dev`. Open http://localhost:5173.

## Manual checks

1. Section 17.6 step 1 to 14: each has an expected result.
2. Section 17.7 steps 1 to 5: SI display and input; for example B1 shows `82.2222` °C, typing `80` and pressing Enter stores `176`.
3. Section 10: `npm test` in `ui` should show 1858 passed (92 test files).
4. Section 18: any path can be checked with `ls`.

## Files worth reading, in order

1. `docs/OWNER_GUIDE.md`, sections 17 and 18 (the bulk of the diff).
2. Section 5, 7.2, 7.3, 8, 9.1, 12: small additions.

## Known limits

- Not tried in a real browser by me; the tester follows sections 17 and 18 and records it.
- Test counts are for main at eba6d50 and will grow.
