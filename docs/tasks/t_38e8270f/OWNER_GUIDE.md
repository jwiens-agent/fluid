# T13 owner guide: owner guide and final docs

Kanban card: t_38e8270f

## What changed and why

v1 is feature-complete, so this task writes the documentation you use to run it. There is now one document, `docs/OWNER_GUIDE.md`, that takes you from a fresh clone to a calculated drawing of the reference example (a 180 F boiler with three parallel coils). It also explains how to read results and errors, where your drawing is stored and how to reset it, how to run the tests, what to do when something breaks, and what v1 cannot do. `README.md` is now the short final quickstart. The guide ends with a table that maps every acceptance criterion in SPEC.md (AC1 to AC9) to the test files and manual steps that cover it.

One non-doc change, as agreed on the card: `ajv` moved from `devDependencies` to `dependencies` in `ui/package.json` (same version), because the app bundles it since the save/load task. The lock file was regenerated. Because `ui/` changed, CI runs on this pull request.

## How to try it on the Mac

Follow the guide itself. In short, from the repo root:

```bash
cd ui && npm ci && cd ..
cargo run -p fluid-api        # terminal 1
cd ui && npm run dev          # terminal 2, from the repo root
```

Open http://localhost:5173.

## Manual checks

1. Open `docs/OWNER_GUIDE.md` and follow section 4 to draw the example. Expect, after Calculate: C1 about 2,996 lb/hr and 6.17 GPM, boiler about 8,154 lb/hr, 16.78 GPM, return 164.7 F to 180.0 F.
2. Check junctions show only flow and temperature, no GPM (section 5).
3. Break the drawing (delete a pipe), Calculate: red outline on the offending coil, message in the Issues tab (section 6).
4. Read section 10 (limitations), including the v1.1 note about seed-based checks.
5. Read the table in section 11 and spot-check that the named test files exist.

## Files worth reading in the diff, in order

1. `docs/OWNER_GUIDE.md`: the guide (new).
2. `README.md`: final quickstart.
3. `ui/package.json`: the one-line `ajv` move.
4. `ui/package-lock.json`: the matching lock change (ajv and four sub-packages lose their `dev` flag).
5. `docs/tasks/t_38e8270f/TEST_HANDOFF.md`: how the tester checks it.

## Known limits and not tested

- The commands were run by the developer in a worktree, not in a brand-new clone; the tester does the fresh-clone check.
- Hand-drawing the example by dragging in a real browser was not done by the developer. The backend steps (health through the UI proxy, AC5 calculation through the engine, port-in-use message) were run.
- The clone URL in the guide is the repository's GitHub address; until this PR is merged, a clone must switch to the PR branch to see the new guide.
- Test counts in the guide (196 Rust, 296 UI) are the v1 numbers and will go stale as tests are added.
