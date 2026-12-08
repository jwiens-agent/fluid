# Owner guide: V2.1-T13 Owner guide and traceability (docs only)

Kanban card: t_9f5782e7. Branch `feat/v2-1-t13-owner-guide`. Docs only: no code, no tests.

## What changed and why

`docs/OWNER_GUIDE.md` now describes the finished v2 Phase 1 in plain words:
two new sections, **19 "v2 Phase 1: the Airside view"** and **20 "v2 Phase 1
traceability"**. Section 19 covers the two views, rooms, ducts, coils in both
views, every Air side input with its default and meaning, how the calculation
runs (air first, then water), the maximum water flow limit, rooms in series and
the three airflow modes, **how directions are decided** (your R19.4 general
principle and the R19.5 reverse-flow rule, with the planned Phase 2
allow/disallow setting), units, every new error and what to do, attribution,
your answers, a 24-step walk-through and the limitations (including the RC-V19
transient reversal). Section 20 maps R19 to R24 and V2.1-1 to V2.1-10 to the
real test files, test names and `docs/tasks/` folders. A few stale lines of the
old guide were also corrected (the health check says `schema_version` 3 now, the
test counts, the title).

## How to run it on the Mac

Follow section 3 of the guide (`cargo run -p fluid-api`, then in `ui`
`npm run dev`), open http://localhost:5173, and read section 19.16 in the
guide. Open files with **Open file…** from `schema/examples/v3/`.

## Manual checks

1. Read the guide's section 19.10 ("How directions are decided"). *You should
   see* your general-network principle, the rule that reverse flow is always
   an error in Phase 1 and the planned Phase 2 setting.
2. Read 19.17. *You should see* the RC-V19 example with its numbers
   (1,249 lb/hr forward when settled, `reverse_flow` on the first guess) and
   that a redesign (V2.1-T18) is planned.
3. Walk 19.16 steps 1 to 4 in the browser. *Expected:* the `rc-s.json` numbers
   quoted there.
4. Open section 20 and check one row: for example R19.5 names
   `engine/tests/series_rooms.rs` and the RC-V16/RC-V17 test names; the file
   exists and `cargo test -p fluid-engine --test series_rooms rc_v17` passes.

## Files worth reading in the diff, in order

1. `docs/OWNER_GUIDE.md`, section 19.1 to 19.9: what the Airside view is.
2. `docs/OWNER_GUIDE.md`, section 19.10 and 19.13: directions and errors.
3. `docs/OWNER_GUIDE.md`, section 19.16: the walk-through.
4. `docs/OWNER_GUIDE.md`, section 19.17 and 20: limitations and traceability.
5. `docs/tasks/t_9f5782e7/TEST_HANDOFF.md`: what the tester follows.

## Known limits, and what was not tested

- **No step was clicked through in a browser by me.** The developer sandbox
  blocks `localhost` in the browser tool. The numbers in the steps are real:
  they come from the engine on this branch (curl against the fixtures, and a
  drawing built from `water-only.json` for steps 17 to 21). The labels and
  click positions come from the earlier task guides and the UI source. The
  tester follows every step (the card's AC2).
- RC-V19 is described, not shipped as a fixture (no test pins it, by plan).
  I rebuilt it by hand against the engine to confirm the message.
- **Other files that may need a fix** (not touched, by the card's scope):
  `docs/OWNER_GUIDE.md` sections 12 and 17 keep their Phase 3.2 wording
  (their limits are still true for the Water view); `README.md` is not
  updated by this card.
- No CI runs on this change (docs only). The portability docs check
  (`tests/portability/check_docs_vs_workflow.sh`) passes with 0 FAIL.
