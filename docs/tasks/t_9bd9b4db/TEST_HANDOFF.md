# TEST_HANDOFF: P3-T10 Owner guide and traceability (docs only)

Card t_9bd9b4db. Branch `docs/p3-t10-owner-guide` (worktree branch `wt/t_9bd9b4db`), based on main 79143ab. Docs only: `docs/OWNER_GUIDE.md` (new sections 15 and 16, title, contents line and two test counts in section 10) plus the files in this folder. README.md is unchanged because no command changed. Criterion: P3-8 ("the owner guide is updated"), and the PLAN acceptance for P3-T10.

## Setup (fresh clone, as typed)
```
git clone https://github.com/jwiens-agent/fluid.git fluid-t10
cd fluid-t10
git fetch origin docs/p3-t10-owner-guide
git checkout -b main-check origin/main
git checkout docs/p3-t10-owner-guide
git branch -f main origin/main
cd ui
npm ci
cd ..
cargo build -p fluid-api
```
Start the real engine in one terminal (`cargo run -p fluid-api`) and the UI in another (`cd ui`, then `npm run dev`). Open http://localhost:5173/ in headless Chromium (scripts go under `docs/tasks/t_9bd9b4db/tester/` only).

## Test cases
Follow `docs/OWNER_GUIDE.md` literally and compare with the expected text in the guide.

| # | What | Input | Expected | Criterion |
|---|---|---|---|---|
| 1 | Section 15.1 steps 1 to 7 | `schema/examples/v2/valid/ac5-bent.json` via Open file… | each Expect line holds (halos, `3 objects selected`, whole selection drags, one undo step, click narrows, arrows across only, Esc cancels) | P3-1, P3-2 |
| 2 | Section 15.2 steps 1 to 6 | `schema/examples/v2/connectors/valid/all-layouts.json`; then a placed boiler | 12 layouts with triangles in both themes; ghost shows two right-pointing triangles; Opposite/Horizontal default; Same side shows 4 pictures, Left selected | P3-3, P3-4 |
| 3 | The 12-spot table in 15.2 | compare with the canvas (or `ui/src/model/connectors.ts`, `docs/PLAN.md` 24.2) | each offset matches | P3-4 |
| 4 | Section 15.3 steps 1 to 4 | boiler + coil joined by a pipe | notice exactly `Connector layout changed: 1 pipe section removed.`; undo restores both; Switch keeps the pipe, no notice; Ends row names the other port | P3-5 |
| 5 | Section 15.4 steps 1 to 5 | three coils | `3 coils selected`, Load empty with `mixed`; one edit changes all, one undo; `0` is refused and Calculate is disabled; Switch applies to all; mixed types or a pipe give the count-only view | P3-7 |
| 6 | Section 15.5 | `all-layouts.json`, then `schema/examples/v2/connectors/valid/ac5-layouts.json` | reload and save/open give an identical JSON tab; copies keep layouts; Calculate on `ac5-layouts.json` equals the AC5 table in section 5 | P3-6 |
| 7 | Section 15.6 | read | contains Q-P3-1 to Q-P3-5, the Phase 2 build limit, the bottom-connector result-card limit and the same-side corner limit | PLAN P3-T10 |
| 8 | Section 16 table | `python3` or by hand: for each row open the cited file and search the quoted titles and the Rust function names | rows P3-1 to P3-8 all present; every cited file, test title, test function, `docs/tasks/<card>/` folder and `tester/` script exists | PLAN P3-T10 |
| 9 | Docs check | `bash tests/portability/check_docs_vs_workflow.sh` | no `FAIL` line, exit 0 | owner gate |
| 10 | Scope | `git diff --name-only main` | only `docs/OWNER_GUIDE.md` and files under `docs/tasks/t_9bd9b4db/` (plus your own tester files under `docs/tasks/t_9bd9b4db/tester/`) | scope |

## Edge cases and failure paths
- Section 15.3 step 1 depends on the pipe being attached to the boiler; if the notice says another count, report the layout you used.
- Section 15.1 step 6: Right on one horizontal segment is a no-op (no undo entry, no notice).
- The guide says `Ctrl/Cmd`; use Ctrl in headless Chromium on Linux.
- Section 10 now says 1501 UI tests in 72 files and 306 engine tests: confirm with `cd ui` then `npm test`, and `cargo test --workspace`.

## Full suite
`cd ui`, `npm test`: **72 files, 1501 passed**. `cargo test --workspace`: **306 passed, 0 failed**. No code changed, so both are the same as main. No CI run is expected (Markdown-only PR). Before reporting PASS, confirm `gh pr view --json headRefOid` equals your local HEAD after `git push origin HEAD:docs/p3-t10-owner-guide`.
