# V2.1.1-T14: owner guide for Phase 1.1

**Read section 21 of `docs/OWNER_GUIDE.md`.** It says what Phase 1.1 changed and
has short numbered steps to try everything. This card changes documents only.

## What changed and why

- New **section 21**: what changed, steps to check it, and known limits.
- New **section 22**: which tests and steps cover each Phase 1.1 criterion.
- The older sections were corrected where they described the old behaviour: the
  Mode field, Direct load as the default, Direct load coils dimmed in Airside,
  pipes that follow a moved component, and file version 3.
- Two older card guides (`t_08891cd5`, `t_ba1e2d6e`) had unclear steps, now fixed.

## How to run it

1. Follow section 21.1: start the engine with `cargo run -p fluid-api`, then the
   app with `npm.cmd run dev` in the `ui` folder (`npm run dev` on the Mac).
2. Do sections 21.2 to 21.8 in order. Each step says what you should see.

## Your decision

Section **21.6** shows where pasted objects land. Please confirm the three rules
or say what you want instead:

- one coil copied from the **Coils (n)** tab lands on the pointer
- several such coils land 3 squares below each other
- together with canvas objects, they land 6 squares to the right of the group

## Files worth reading, in order

1. `docs/OWNER_GUIDE.md` section 21: the new steps
2. `docs/OWNER_GUIDE.md` section 19: the Airside view, corrected
3. `docs/tasks/t_3b8cd5d3/TEST_HANDOFF.md`: the tester's acceptance walk
4. `docs/OWNER_GUIDE.md` section 22: the list of criteria and tests

## Known limits, and what was not tested

- The known limits of the app are in section 21.9.
- The steps were run in Chromium on Linux, not on Windows or in another browser.
- The tester's walk report is added to this folder after the tester's walk.
