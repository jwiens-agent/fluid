# V2.1.1-T14 test report (round 1)

Commit tested: `65df6c5`. The walk and its results are in `WALK_REPORT.md`.
**Verdict: changes requested** (two guide sentences, 21.4 step 6 and 21.5 last
paragraph).

## Acceptance criteria of the card

| AC | Result |
|---|---|
| 1. Every guide step reproducible on main | **fail**: 21.4 step 6 (`Top` moves nothing); also the junction-edge note in 21.5 |
| 2. Walk report, screenshot per criterion, V2.1.1-3 comparison | pass |
| 3. No Mode field, no "Direct load by default" in the guide | pass |
| 4. Card and Duty at zoom 0.5, 1, 2 | pass |

No unit tests were added: the card allows only documents, and names the walk
report as the required test.

## Commands

| Command | Result |
|---|---|
| `cargo test --workspace -q` | 673 passed, 0 failed |
| `cd ui && npm test --silent` | exit 0 (174 files) |
| `bash tests/portability/check_docs_vs_workflow.sh` | pass |
| `git diff --stat e8344b2 -- . ':!docs'` | empty (documents only) |
| `walk1` to `walk5` | all checks pass |
| `walk6` | 34 pass, 1 fail (guide error 1) |
| `zoom-check.mjs` | exit 0 |
| `compare-pinned.mjs` | 87 numbers, difference 0 |

## Handoff

The handoff could be followed and was correct. The walk used ports 15324/18324.

## CI

Recorded on the card after the push (the commit has no skip marker).

## Round 2 (commit `10b1c74`): PASS

Only `docs/OWNER_GUIDE.md` and `TEST_HANDOFF.md` changed since round 1. No
application code differs from main (`git diff --stat e8344b2 -- . ':!docs'` is
empty), so the rest of the walk and the round 1 suite runs stand. The Rust and UI
suites were not rerun.

| Case (handoff section 0) | Result | Evidence |
|---|---|---|
| 21.4 step 6, word for word: 7 clicks move the triangles, `Top` already selected, duct routes unchanged | pass | `walk/r2-21-4-6-same-side.png` |
| Practice `J1`: top edge selects the junction | pass | `walk/r2-21-5-top-edge.png` |
| Practice `J1`: centre, left, right, bottom select a pipe | pass | walk7 |
| Water, pipe at top: top selects the pipe, bottom the junction | pass | walk7 |
| Airside, duct at top: the same | pass | walk7 |
| Water, four sides: centre and each side select a pipe; solid box selects only the junction | pass | `walk/r2-four-sides-water.png` |
| Airside, four sides: the same with ducts | pass | `walk/r2-four-sides-air.png` |
| Docs check | pass | `tests/portability/check_docs_vs_workflow.sh` |

Command: `node walk7.mjs` (copy of `browser/`, UI dev server on port 15324, no API):
all checks pass.

All four acceptance criteria are now covered and pass.

Notes:

- In 21.4 step 6, `rc-r2.json` duct ends come off the moved connectors (open
  ends) while their routes stay in place. That is the position rule of 21.4.
- Observation, not a guide error: in Airside the Inspector title of a selected
  duct reads **Pipe** (`ui/src/inspector/Inspector.tsx`). The guide does not say
  otherwise. For the PM to decide whether to change it.
