# OWNER GUIDE: P2-T17 Owner guide, README, traceability (docs only)

Kanban card: t_0cab62d7

## What changed and why

Phase 2 is finished in code, so the written guide had to catch up. `docs/OWNER_GUIDE.md` is rewritten for Phase 2 and `README.md` is updated. There is no code change. The guide now:

- walks you through drawing AC5 with the **Pipe** tool (exact click lists, in grid squares), calculating and saving it;
- offers **Open file…** with `schema/examples/v2/valid/ac5-parallel-coils.json` instead of the old developer-console shortcut;
- explains selection, shortcuts, undo and redo, copy and paste, nudging, segment dragging, themes and colours, Save to file and Open file, and how v1 drawings are converted (and that `release/v1` still opens them);
- lists the new error codes (`pipe_open_end`, `junction_dead_end`, `direction_conflict`) and the open-end cue before Calculate;
- lists the Phase 2 limits, including the accepted known issue from PR #34: a neighbouring pipe's result label can sit over another pipe's crossing gap (the break itself is always drawn);
- has a P2-1 to P2-12 traceability table (criterion → tests → manual step) next to the v1 AC1–AC9 table.

The test counts in README and guide were re-measured on main: 298 Rust tests, 1159 UI tests (54 files).

## How to check it on the Mac

1. Follow `docs/OWNER_GUIDE.md` sections 2 and 3 (clone, `npm ci`, engine in one terminal, UI in another). Expect the health check to print `{"status":"ok","engine_version":"0.1.0","schema_version":2}`.
2. Section 4: place the six objects, set the coil values, click **Pipe**, draw the eight pipes. Expect no "refused" notices, then **Calculate** gives `Calculated` and about 8,154 lb/hr at the boiler, with an arrow on every pipe.
3. **Save to file**: a `fluid-drawing.json` downloads.
4. Section 4.5: **New drawing**, then **Open file…** with `schema/examples/v2/valid/ac5-parallel-coils.json`. Expect the same AC5 drawing.
5. Skim section 12 (limitations) and 14 (traceability).

## Files worth reading, in order

1. `docs/OWNER_GUIDE.md` sections 4 (drawing AC5), 7 to 9 (editing, themes, files), 12 (limits) and 14 (P2 traceability).
2. `README.md`: the quickstart, the Open file hint, the new test counts and status.
3. `docs/tasks/t_0cab62d7/TEST_HANDOFF.md`: what the tester follows.

## Known limits and what was not tested

- I could not drive a real browser in my sandbox (no Playwright, and the browser tool refuses localhost). The Pipe-tool click lists in section 4.3 were checked by replaying them through the store's `pipeClick` in a throwaway test (all eight pipes were created with no refusals, and the engine returned `ok` for that document). The pixel-level steps (ghost placement, clicking exactly on a connector at 100% zoom, the download) are for the tester's browser run.
- The grid-square offsets assume the starting zoom (one square = 20 px).
- This PR is Markdown only, so CI skips it by design.
