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
