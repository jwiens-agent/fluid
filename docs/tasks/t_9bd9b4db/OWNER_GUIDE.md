# P3-T10 owner guide: Phase 3 guide and traceability (docs only)

Kanban card: t_9bd9b4db

## What changed and why
`docs/OWNER_GUIDE.md` now covers Phase 3. Section 15 explains, with step-by-step checks you can do in the browser: selecting, nudging and dragging segments together with components; the Connectors group and the 12 layouts (with a table of the spots); what happens to pipes on Switch and on a side change; multi-edit and "mixed"; and the Phase 3 limits (the Q-P3-1 to Q-P3-5 defaults, a Phase 2 build cannot open a drawing that uses layouts, a pipe leaving a bottom connector runs through the result card, and the left/right same-side connectors sit on the box corners). Section 16 is a P3-1 to P3-8 traceability table that points at real tests and at the per-task guides under `docs/tasks/`. Section 10's test counts were updated to what main runs now (1501 UI tests, 306 engine tests). No code and no commands changed, so README.md is untouched.

## How to look at it
Read `docs/OWNER_GUIDE.md` from section 15 on. To follow it, start the engine (`cargo run -p fluid-api`) and the UI (`cd ui`, then `npm run dev`), open http://localhost:5173/, and use the files named in the guide (`ac5-bent.json`, `all-layouts.json`, `ac5-layouts.json`).

## Manual checks
1. Follow 15.1: Ctrl/Cmd+click two segments and a coil, drag one, undo once. Expect everything to move together and come back in one step.
2. Follow 15.2: open `all-layouts.json`. Expect 12 layouts with triangles.
3. Follow 15.3: change a boiler to Same side with a pipe attached. Expect the notice `Connector layout changed: 1 pipe section removed.` and one undo to restore it.
4. Follow 15.4: box-select three coils. Expect `mixed` on differing fields.
5. Check section 16 has a row for each of P3-1 to P3-8.
6. Run `bash tests/portability/check_docs_vs_workflow.sh`. Expect no FAIL line.

## Files worth reading, in order
1. `docs/OWNER_GUIDE.md` (sections 15 and 16): the new content.
2. `docs/tasks/t_9bd9b4db/TEST_HANDOFF.md`: how the tester walks it.

## Known limits
- I checked that every file, test title and Rust function named in section 16 exists (a script search). I did not redo the browser walk myself; that is the tester's job.
- The table cites test titles by their opening words, so a later rename of a test would need the table updated.
- The two bottom-connector and corner items are recorded as owner follow-ups, not fixed.
